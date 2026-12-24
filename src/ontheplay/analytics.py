"""Metagame analytics exported as static JSON presets.

Rules (see README):
  * Only tournaments with has_pairings = 1 feed win rates, matchups, EV and flex
    win rates. List-only events (including MTGO 5-0 leagues) count toward meta
    share, deck counts and flex-slot adoption only.
  * Win rate = wins / (wins + losses); draws are reported and counted in `n`
    but are not in the win-rate denominator. Confidence intervals are Wilson 95%.
  * Mirror matches are excluded from every win rate and from the matrix; they
    are reported per archetype as `mirror_matches`.
  * Matches against decks the classifier left Unclassified count toward the
    archetype's overall record but never appear in the matrix.
  * `sideboard_against` ranks opponent registered sideboard cards in paired
    matches against the archetype by the with-versus-without win-rate gap
    inside each opponent deck. Thin samples stay in the export; the UI hides
    rows unless both sides have n >= 15.
  * `card_census` counts how often each nonbasic card appears in stored 75s,
    with the same rate in the prior window of equal length.
  * `league_share` compares classified MTGO 5-0 lists with classified MTGO
    challenge lists. League dumps stay out of win rate. Event-size floors do
    not drop league dumps. Paper exports leave `league_share` empty.
"""

from __future__ import annotations

import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

import yaml

from .classifier import unit_vector, write_json
from .names import normalize_name
from .decks import BASIC_LAND_KEYS, Deck, load_decks
from .rules import RuleSet, slugify
from .stats import cosine_similarity, population_stdev, wilson_interval

TOP_EV = 12
TOP_BAD = 10
BAD_THRESHOLDS = (0.45, 0.40)
MIN_MATCHUP_N = 10
MIN_ARCHETYPE_DECKS = 3
CORE_SHARE = 0.9
MAX_FLEX_SLOTS = 15
MAX_COPIES = 4
DEFAULT_PRESETS_PATH = "analytics/presets.yaml"
DEFAULT_OUT_DIR = "analytics/out"

# Functional reprints counted as one card in flex-slot analysis only.
# Representative 75s, classification, and deck construction keep the printed names.
FLEX_CARD_GROUPS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("Pyroblast / Red Elemental Blast", ("Pyroblast", "Red Elemental Blast")),
    ("Hydroblast / Blue Elemental Blast", ("Hydroblast", "Blue Elemental Blast")),
)
_FLEX_ALIAS_TO_GROUP: dict[str, str] = {}
_FLEX_GROUP_MEMBERS: dict[str, tuple[str, ...]] = {}
_FLEX_GROUP_DISPLAY: dict[str, str] = {}
for _display, _names in FLEX_CARD_GROUPS:
    _member_keys = tuple(normalize_name(n) for n in _names)
    _group_key = _member_keys[0]
    _FLEX_GROUP_DISPLAY[_group_key] = _display
    _FLEX_GROUP_MEMBERS[_group_key] = _member_keys
    for _member in _member_keys:
        _FLEX_ALIAS_TO_GROUP[_member] = _group_key

# UI source filter. Paper is Melee + TopDeck + CardsRealm. `all` keeps every ingested source.
SOURCE_FILTERS: dict[str, tuple[str, ...] | None] = {
    "all": None,
    "mtgo": ("MTGO",),
    "paper": ("MELEE", "TOPDECK", "CARDSREALM"),
}
SOURCE_FILE_SUFFIX = {"all": "", "mtgo": "_mtgo", "paper": "_paper"}


@dataclass(frozen=True)
class Record:
    wins: int = 0
    losses: int = 0
    draws: int = 0

    @property
    def n(self) -> int:
        return self.wins + self.losses + self.draws

    @property
    def decided(self) -> int:
        return self.wins + self.losses

    def __add__(self, other: "Record") -> "Record":
        return Record(self.wins + other.wins, self.losses + other.losses, self.draws + other.draws)

    @property
    def win_rate(self) -> float | None:
        return self.wins / self.decided if self.decided else None


@dataclass(frozen=True)
class ArchetypeInfo:
    id: str
    name: str
    color_identity: str


@dataclass(frozen=True)
class MatchRow:
    deck_a: int
    deck_b: int
    winner: int | None
    is_draw: bool


@dataclass(frozen=True)
class Preset:
    name: str
    days: int | None = None
    since: str | None = None
    min_players: int | None = None
    large_event_min_players: int | None = None
    min_players_thresholds: tuple[int, ...] = ()

    def window(self, as_of: date) -> tuple[str | None, str]:
        if self.since:
            return self.since, as_of.isoformat()
        if self.days:
            return (as_of - timedelta(days=self.days - 1)).isoformat(), as_of.isoformat()
        return None, as_of.isoformat()


def load_presets(path: str | Path = DEFAULT_PRESETS_PATH) -> dict[str, Preset]:
    with open(path, encoding="utf-8") as fh:
        doc = yaml.safe_load(fh)
    large = doc.get("large_event_min_players")
    thresholds = tuple(sorted({int(t) for t in doc.get("min_players_thresholds") or []}))
    out = {}
    for name, cfg in doc["presets"].items():
        cfg = cfg or {}
        out[name] = Preset(
            name=name,
            days=cfg.get("days"),
            since=str(cfg["since"]) if cfg.get("since") else None,
            min_players=cfg.get("min_players"),
            large_event_min_players=large,
            min_players_thresholds=thresholds,
        )
    return out


def _round(value: float | None, digits: int = 4) -> float | None:
    return None if value is None else round(value, digits)


def stat_block(record: Record) -> dict[str, Any]:
    ci = wilson_interval(record.wins, record.decided)
    return {
        "wins": record.wins,
        "losses": record.losses,
        "draws": record.draws,
        "n": record.n,
        "win_rate": _round(ci.point),
        "ci_low": _round(ci.low),
        "ci_high": _round(ci.high),
    }


def deck_records(
    matches: Iterable[MatchRow], deck_arch: dict[int, str | None]
) -> tuple[dict[int, Record], dict[tuple[str, str], Record], Counter]:
    """Per-deck records, archetype-vs-archetype cells, and mirror counts.

    Mirrors (same archetype on both sides) are skipped from every record and
    tallied once per archetype in the returned Counter. Matches involving a deck
    with no archetype still update the classified side's per-deck record.
    """
    per_deck: dict[int, Record] = defaultdict(Record)
    cells: dict[tuple[str, str], Record] = defaultdict(Record)
    mirrors: Counter = Counter()
    for m in matches:
        arch_a, arch_b = deck_arch.get(m.deck_a), deck_arch.get(m.deck_b)
        if arch_a is not None and arch_a == arch_b:
            mirrors[arch_a] += 1
            continue
        if m.is_draw or m.winner is None:
            res_a = res_b = Record(draws=1)
        elif m.winner == m.deck_a:
            res_a, res_b = Record(wins=1), Record(losses=1)
        else:
            res_a, res_b = Record(losses=1), Record(wins=1)
        per_deck[m.deck_a] += res_a
        per_deck[m.deck_b] += res_b
        if arch_a is not None and arch_b is not None:
            cells[(arch_a, arch_b)] += res_a
            cells[(arch_b, arch_a)] += res_b
    return per_deck, cells, mirrors


def field_weighted_ev(
    arch: str,
    shares: dict[str, float],
    top: list[str],
    cells: dict[tuple[str, str], Record],
) -> float | None:
    """EV(A) = sum_B share(B) * WR(A vs B) over B != A in `top`, weights renormalized.

    Opponents with no decided games against A are dropped before renormalizing.
    """
    num = den = 0.0
    for other in top:
        if other == arch:
            continue
        wr = cells.get((arch, other), Record()).win_rate
        if wr is None:
            continue
        num += shares.get(other, 0.0) * wr
        den += shares.get(other, 0.0)
    return num / den if den else None


def bad_matchups(
    arch: str,
    top: list[str],
    cells: dict[tuple[str, str], Record],
    min_n: int = MIN_MATCHUP_N,
) -> tuple[int, int, float | None]:
    """(# win rates < 45%, # < 40%, stdev of win rates) vs `top`, n >= min_n decided games."""
    rates = []
    for other in top:
        if other == arch:
            continue
        rec = cells.get((arch, other), Record())
        if rec.decided >= min_n:
            rates.append(rec.win_rate)
    lt45 = sum(1 for r in rates if r < BAD_THRESHOLDS[0])
    lt40 = sum(1 for r in rates if r < BAD_THRESHOLDS[1])
    return lt45, lt40, population_stdev(rates)


def _flex_analysis_key(card_key: str) -> str:
    """Map a printed card name to its flex-slot analysis identity."""
    return _FLEX_ALIAS_TO_GROUP.get(card_key, card_key)


def _flex_copy_count(board: dict[str, int], analysis_key: str) -> int:
    members = _FLEX_GROUP_MEMBERS.get(analysis_key)
    if members is None:
        return board.get(analysis_key, 0)
    return sum(board.get(member, 0) for member in members)


def _flex_bucket_count(board: dict[str, int], analysis_key: str) -> int:
    """Copy bucket for one deck. Ordinary cards share a 4-copy ceiling.

    Combined blast pairs keep the actual total, including counts above 8.
    """
    count = _flex_copy_count(board, analysis_key)
    if analysis_key in _FLEX_GROUP_MEMBERS:
        return count
    return min(count, MAX_COPIES)


def flex_slots(
    decks: list[Deck],
    records: dict[int, Record],
    max_slots: int = MAX_FLEX_SLOTS,
    core_share: float = CORE_SHARE,
) -> list[dict[str, Any]]:
    """Cards whose copy count varies within an archetype, bucketed by copies.

    Pyroblast is counted with Red Elemental Blast, and Hydroblast with Blue
    Elemental Blast. Copy totals are per board. Ordinary cards bucket at 0-4;
    a count above 4 shares the 4-copy bucket. Combined blast pairs keep every
    observed total, including counts above 8. Each board keeps up to `max_slots`
    rows so the mainboard and sideboard tables can be shown apart.
    """
    n = len(decks)
    if n == 0:
        return []
    display: dict[str, str] = {}
    slots: list[dict[str, Any]] = []
    for board_name in ("main", "side"):
        keys: set[str] = set()
        for d in decks:
            board = d.main if board_name == "main" else d.side
            keys.update(_flex_analysis_key(k) for k in board if k not in BASIC_LAND_KEYS)
            display.update(d.display)
        board_slots: list[dict[str, Any]] = []
        for key in keys:
            buckets: dict[int, list[Deck]] = defaultdict(list)
            for d in decks:
                board = d.main if board_name == "main" else d.side
                buckets[_flex_bucket_count(board, key)].append(d)
            modal = max(len(v) for v in buckets.values())
            if modal / n >= core_share:
                continue
            copies = {}
            for count in sorted(buckets):
                rec = Record()
                for d in buckets[count]:
                    rec += records.get(d.id, Record())
                block = stat_block(rec)
                block["decks"] = len(buckets[count])
                copies[str(count)] = {
                    "n": block["n"], "decks": block["decks"], "win_rate": block["win_rate"],
                    "ci_low": block["ci_low"], "ci_high": block["ci_high"],
                }
            card_name = _FLEX_GROUP_DISPLAY.get(key, display.get(key, key))
            board_slots.append(
                {"card": card_name, "board": board_name, "copies": copies,
                 "_modal": modal / n, "_decks": n - len(buckets.get(0, []))}
            )
        board_slots.sort(key=lambda s: (s["_modal"], -s["_decks"], s["card"]))
        for s in board_slots:
            s.pop("_modal"), s.pop("_decks")
        slots.extend(board_slots[:max_slots])
    return slots


SIDEBOARD_SIZE = 15
MIN_MAINBOARD = 60


def representative_deck(decks: list[Deck]) -> Deck | None:
    """The deck whose card-count vector is closest to the archetype centroid.

    The centroid is the mean of the archetype's L2-normalized mainboard+sideboard
    vectors (basic lands excluded) over the decks given, i.e. the same archetype
    and window. The result is always one real decklist. A complete 75 (>= 60 main
    and a 15-card sideboard) is preferred; an incomplete list is chosen only when
    the group has no complete one. Ties go to the lowest decklist id.

    Price estimates still use this centroid list. The drill-down Representative 75
    section uses `best_finish_decks` instead.
    """
    if not decks:
        return None
    total: dict[str, float] = defaultdict(float)
    for d in decks:
        for k, v in unit_vector(d.vector()).items():
            total[k] += v
    centroid = unit_vector(total)
    complete = [
        d for d in decks
        if sum(d.main.values()) >= MIN_MAINBOARD and sum(d.side.values()) == SIDEBOARD_SIZE
    ]
    pool = complete or decks
    return max(pool, key=lambda d: (cosine_similarity(d.vector(), centroid), -d.id))


BEST_FINISH_COUNT = 3


def best_finish_decks(decks: list[Deck], limit: int = BEST_FINISH_COUNT) -> list[Deck]:
    """The stored finishes with the best published standings.

    Only decks with a stored standing count; finishes are never inferred from a
    record. A better (lower) standing ranks first. Ties go to the larger published
    player count, then the more recent event date, then the lowest decklist id.
    Incomplete lists stay in the ranking: a missing sideboard or a short mainboard
    does not drop a finish the way the centroid representative prefers a complete 75.
    """
    ranked = [d for d in decks if d.standing is not None]
    ranked.sort(key=lambda d: d.id)
    ranked.sort(key=lambda d: d.event_date or "", reverse=True)
    ranked.sort(key=lambda d: d.player_count or 0, reverse=True)
    ranked.sort(key=lambda d: d.standing if d.standing is not None else 10**9)
    return ranked[:limit]


def list_is_published(deck: Deck) -> bool:
    """True when the stored list has any mainboard or sideboard cards."""
    return bool(deck.main) or bool(deck.side)


def top8_conversion(decks: list[Deck]) -> dict[str, Any]:
    """Share of an archetype's decks that finished in the event top 8.

    Only decks with a stored standing count. Events that published no standings
    are left out of the denominator; `conversion_n` is that remaining sample.
    """
    ranked = [d for d in decks if d.standing is not None]
    top8 = sum(1 for d in ranked if d.standing <= 8)
    n = len(ranked)
    return {
        "conversion_top8": top8,
        "conversion_n": n,
        "conversion_rate": _round(top8 / n) if n else None,
    }


def estimated_price(rep: dict[str, Any], prices: dict[str, float]) -> float | None:
    """Sum of Scryfall unit prices for the representative 75.

    Returns None (blank in the UI) when the list is empty or any card has no price.
    """
    cards = list(rep.get("mainboard") or []) + list(rep.get("sideboard") or [])
    if not cards:
        return None
    total = 0.0
    for card in cards:
        unit = prices.get(normalize_name(card["name"]))
        if unit is None:
            return None
        total += unit * int(card["quantity"])
    return round(total, 2)


def serialize_deck_list(deck: Deck, image_uris: dict[str, str]) -> dict[str, Any]:
    """Mainboard + sideboard of one real decklist, with who played it and where."""

    def board(cards: dict[str, int]) -> list[dict[str, Any]]:
        rows = [
            {"name": deck.display.get(k, k), "quantity": q, "image_uri": image_uris.get(k, "")}
            for k, q in cards.items()
        ]
        return sorted(rows, key=lambda r: (-r["quantity"], r["name"]))

    published = list_is_published(deck)
    return {
        "mainboard": board(deck.main) if published else [],
        "sideboard": board(deck.side) if published else [],
        "decklist_id": deck.id,
        "player": deck.player_name,
        "standing": deck.standing,
        "player_count": deck.player_count,
        "published": published,
        "event": {
            "id": deck.tournament_id,
            "name": deck.event_name,
            "date": deck.event_date,
            "source": deck.event_source,
            "uri": deck.event_uri,
        },
        "mainboard_count": sum(deck.main.values()),
        "sideboard_count": sum(deck.side.values()),
    }


def representative_list(
    decks: list[Deck], image_uris: dict[str, str]
) -> dict[str, Any]:
    """Mainboard + sideboard of one real decklist, with who played it and where."""
    best = representative_deck(decks)
    if best is None:
        return {"mainboard": [], "sideboard": []}
    payload = serialize_deck_list(best, image_uris)
    # Price and older consumers only need the original representative-list fields.
    for extra in ("standing", "player_count", "published"):
        payload.pop(extra, None)
    return payload


def representative_finish_lists(
    decks: list[Deck], image_uris: dict[str, str]
) -> list[dict[str, Any]]:
    """The 75s of the three best stored finishes, including unpublished lists."""
    return [serialize_deck_list(deck, image_uris) for deck in best_finish_decks(decks)]


def compute_preset(
    *,
    preset: str,
    format_key: str,
    decks: list[Deck],
    deck_arch: dict[int, str | None],
    infos: dict[str, ArchetypeInfo],
    matches: list[MatchRow],
    image_uris: dict[str, str],
    generated_at: str,
    min_matchup_n: int = MIN_MATCHUP_N,
    min_archetype_decks: int = MIN_ARCHETYPE_DECKS,
    extra: dict[str, Any] | None = None,
    prior_shares: dict[str, float] | None = None,
    prices_usd: dict[str, float] | None = None,
    prices_tix: dict[str, float] | None = None,
    card_colors: dict[str, str] | None = None,
) -> dict[str, Any]:
    total_decks = len(decks)
    by_arch: dict[str, list[Deck]] = defaultdict(list)
    for d in decks:
        arch = deck_arch.get(d.id)
        if arch is not None:
            by_arch[arch].append(d)
    shares = {a: len(ds) / total_decks for a, ds in by_arch.items()} if total_decks else {}
    ranked = sorted(by_arch, key=lambda a: (-len(by_arch[a]), a))
    top12, top10 = ranked[:TOP_EV], ranked[:TOP_BAD]

    from .sideboard_against import sideboard_against

    per_deck, cells, mirrors = deck_records(matches, deck_arch)
    decks_by_id = {d.id: d for d in decks}
    colors = card_colors or {}

    out_arches = []
    for arch in ranked:
        if len(by_arch[arch]) < min_archetype_decks:
            continue
        info = infos.get(arch) or ArchetypeInfo(arch, arch, "")
        members = by_arch[arch]
        overall = Record()
        for d in members:
            overall += per_deck.get(d.id, Record())
        matchups = {
            other: stat_block(rec)
            for (a, other), rec in sorted(cells.items())
            if a == arch and rec.n > 0
        }
        lt45, lt40, stdev = bad_matchups(arch, top10, cells, min_matchup_n)
        block = stat_block(overall)
        against = sideboard_against(
            arch, decks_by_id, matches, deck_arch, colors, block["win_rate"]
        )
        shown_against = sideboard_against(
            arch, decks_by_id, matches, deck_arch, colors, block["win_rate"], min_n=15
        )
        rep = representative_list(members, image_uris)
        finishes = representative_finish_lists(members, image_uris)
        prior = None if prior_shares is None else prior_shares.get(arch, 0.0)
        share = shares[arch]
        out_arches.append(
            {
                "id": info.id,
                "name": info.name,
                "color_identity": info.color_identity,
                "meta_share": _round(share),
                "meta_share_prior": _round(prior) if prior is not None else None,
                "meta_share_delta": _round(share - prior) if prior is not None else None,
                "deck_count": len(members),
                **block,
                **top8_conversion(members),
                "price_usd": estimated_price(rep, prices_usd or {}),
                "price_tix": estimated_price(rep, prices_tix or {}),
                "ev": _round(field_weighted_ev(arch, shares, top12, cells)),
                "bad_matchups_45": lt45,
                "bad_matchups_40": lt40,
                "matchup_stdev": _round(stdev),
                "mirror_matches": mirrors.get(arch, 0),
                "matchups": matchups,
                "flex_slots": flex_slots(members, per_deck),
                "sideboard_against": shown_against,
                "sideboard_against_hidden": len(against) - len(shown_against),
                "representative_list": rep,
                "representative_lists": finishes,
            }
        )

    classified = sum(len(v) for v in by_arch.values())
    payload = {
        "format": format_key,
        "preset": preset,
        "generated_at": generated_at,
        "total_decks": total_decks,
        "unclassified_share": _round((total_decks - classified) / total_decks) if total_decks else 0.0,
        "archetypes": out_arches,
    }
    payload.update(extra or {})
    return payload


def _archetype_infos(
    conn: sqlite3.Connection, rules: RuleSet
) -> tuple[dict[int, str], dict[str, ArchetypeInfo]]:
    by_name = {r.name: r for r in rules.archetypes}
    row_to_slug: dict[int, str] = {}
    infos: dict[str, ArchetypeInfo] = {}
    for row in conn.execute(
        "SELECT id, name, color_identity FROM archetypes WHERE format = ?", (rules.format,)
    ):
        rule = by_name.get(row["name"])
        slug = rule.id if rule else slugify(row["name"])
        row_to_slug[row["id"]] = slug
        infos[slug] = ArchetypeInfo(slug, row["name"], row["color_identity"] or "")
    return row_to_slug, infos


def _is_mtgo_league(deck: Deck) -> bool:
    return deck.event_source == "MTGO" and "league" in (deck.event_name or "").casefold()


def league_share_block(
    decks: list[Deck],
    deck_arch: dict[int, str | None],
    infos: dict[str, ArchetypeInfo],
    *,
    min_players: int | None = None,
) -> dict[str, Any]:
    """5-0 share versus MTGO challenge share.

    League dumps ignore `min_players`: that field is the day's 5-0 count, not a
    field size. Challenge lists still honor the player floor. Unclassified lists
    stay out of both shares. Paper lists never enter.
    """
    five: dict[str, int] = defaultdict(int)
    challenge: dict[str, int] = defaultdict(int)
    unclassified_five = 0
    unclassified_challenge = 0
    for deck in decks:
        if deck.event_source != "MTGO":
            continue
        slug = deck_arch.get(deck.id)
        if _is_mtgo_league(deck):
            if slug is None:
                unclassified_five += 1
            else:
                five[slug] += 1
            continue
        if min_players and (deck.player_count or 0) < min_players:
            continue
        if slug is None:
            unclassified_challenge += 1
        else:
            challenge[slug] += 1

    five_total = sum(five.values())
    challenge_total = sum(challenge.values())
    rows = []
    no_challenge = []
    for slug in sorted(set(five) | set(challenge), key=lambda s: (-five[s], -challenge[s], s)):
        info = infos.get(slug) or ArchetypeInfo(slug, slug, "")
        n5, nc = five[slug], challenge[slug]
        row = {
            "id": slug,
            "name": info.name,
            "five_oh": n5,
            "challenge": nc,
            "five_oh_share": _round(n5 / five_total) if five_total else None,
            "challenge_share": _round(nc / challenge_total) if challenge_total else None,
        }
        if nc <= 0:
            no_challenge.append(row)
        else:
            rows.append(row)
    return {
        "five_oh_lists": five_total,
        "challenge_lists": challenge_total,
        "unclassified_five_oh": unclassified_five,
        "unclassified_challenge": unclassified_challenge,
        "rows": rows,
        "no_challenge": no_challenge,
    }


def latest_tournament_date(conn: sqlite3.Connection, format_key: str) -> date | None:
    row = conn.execute("SELECT MAX(date) FROM tournaments WHERE format = ?", (format_key,)).fetchone()
    return date.fromisoformat(row[0]) if row and row[0] else None


def build_preset(
    conn: sqlite3.Connection,
    rules: RuleSet,
    preset: Preset,
    *,
    as_of: date,
    generated_at: str | None = None,
    min_matchup_n: int = MIN_MATCHUP_N,
    min_archetype_decks: int = MIN_ARCHETYPE_DECKS,
    sources: tuple[str, ...] | None = None,
    source_key: str = "all",
) -> dict[str, Any]:
    """One time-window payload plus event-size slices of the same window.

    The top-level `archetypes` cover all events in the window.
    `min_players_blocks` is keyed by each configured threshold (for example "16" to
    "256"); each block repeats the top-level fields for only the events with at least
    that many players. `large_events` is an alias of the `large_event_min_players`
    block (64) kept for existing consumers.

    `sources` restricts the slice to those tournament sources (MTGO, or MELEE+TOPDECK
    for Paper). Time window, player floor and source all apply together.
    """
    kwargs = dict(
        as_of=as_of, generated_at=generated_at,
        min_matchup_n=min_matchup_n, min_archetype_decks=min_archetype_decks,
        sources=sources, source_key=source_key,
    )
    payload = _build_payload(conn, rules, preset, **kwargs)
    if preset.min_players:
        return payload

    def size_block(threshold: int) -> dict[str, Any]:
        block = _build_payload(conn, rules, replace(preset, min_players=threshold), **kwargs)
        for key in ("format", "preset", "generated_at"):
            block.pop(key)
        return block

    blocks = {t: size_block(t) for t in preset.min_players_thresholds}
    if preset.min_players_thresholds:
        payload["min_players_blocks"] = {str(t): blocks[t] for t in sorted(blocks)}
    alias = preset.large_event_min_players
    if alias:
        payload["large_events"] = blocks[alias] if alias in blocks else size_block(alias)
    return payload


def _build_payload(
    conn: sqlite3.Connection,
    rules: RuleSet,
    preset: Preset,
    *,
    as_of: date,
    generated_at: str | None = None,
    min_matchup_n: int = MIN_MATCHUP_N,
    min_archetype_decks: int = MIN_ARCHETYPE_DECKS,
    sources: tuple[str, ...] | None = None,
    source_key: str = "all",
) -> dict[str, Any]:
    format_key = rules.format
    since, until = preset.window(as_of)
    decks = list(
        load_decks(
            conn, format_key, since=since, until=until,
            min_players=preset.min_players, sources=sources,
        )
    )
    row_to_slug, infos = _archetype_infos(conn, rules)
    deck_arch = {
        r["id"]: row_to_slug.get(r["archetype_id"])
        for r in conn.execute(
            "SELECT d.id, d.archetype_id FROM decklists d JOIN tournaments t ON t.id = d.tournament_id "
            "WHERE t.format = ?", (format_key,)
        )
    }

    sql = (
        "SELECT m.player_a_deck_id, m.player_b_deck_id, m.winner_deck_id, m.is_draw "
        "FROM matches m JOIN tournaments t ON t.id = m.tournament_id "
        "WHERE t.format = ? AND t.has_pairings = 1 AND t.date <= ?"
    )
    params: list[Any] = [format_key, until]
    if since:
        sql += " AND t.date >= ?"
        params.append(since)
    if preset.min_players:
        sql += " AND t.player_count >= ?"
        params.append(preset.min_players)
    if sources:
        sql += f" AND t.source IN ({','.join('?' * len(sources))})"
        params.extend(sources)
    matches = [
        MatchRow(r[0], r[1], r[2], bool(r[3])) for r in conn.execute(sql, params)
    ]

    t_sql = "SELECT COUNT(*), COALESCE(SUM(has_pairings), 0) FROM tournaments WHERE format = ? AND date <= ?"
    t_params: list[Any] = [format_key, until]
    if since:
        t_sql += " AND date >= ?"
        t_params.append(since)
    if preset.min_players:
        t_sql += " AND player_count >= ?"
        t_params.append(preset.min_players)
    if sources:
        t_sql += f" AND source IN ({','.join('?' * len(sources))})"
        t_params.extend(sources)
    n_tournaments, n_pairings = conn.execute(t_sql, t_params).fetchone()

    image_uris = {
        normalize_name(r["name"]): r["image_uri"] or ""
        for r in conn.execute("SELECT name, image_uri FROM cards")
    }
    card_colors = {
        normalize_name(r["name"]): r["colors"] or ""
        for r in conn.execute("SELECT name, colors FROM cards")
    }
    prices_usd, prices_tix = {}, {}
    for r in conn.execute("SELECT name, price_usd, price_tix FROM cards"):
        key = normalize_name(r["name"])
        if r["price_usd"] is not None:
            prices_usd[key] = float(r["price_usd"])
        if r["price_tix"] is not None:
            prices_tix[key] = float(r["price_tix"])

    prior_shares = None
    prior_window = None
    prior_decks: list[Deck] = []
    if preset.days and since:
        prior_until = (date.fromisoformat(since) - timedelta(days=1)).isoformat()
        prior_since = (date.fromisoformat(prior_until) - timedelta(days=preset.days - 1)).isoformat()
        prior_window = {"since": prior_since, "until": prior_until}
        prior_decks = list(
            load_decks(
                conn, format_key, since=prior_since, until=prior_until,
                min_players=preset.min_players, sources=sources,
            )
        )
        if prior_decks:
            counts: dict[str, int] = defaultdict(int)
            for d in prior_decks:
                slug = deck_arch.get(d.id)
                if slug is not None:
                    counts[slug] += 1
            prior_shares = {a: n / len(prior_decks) for a, n in counts.items()}
        else:
            prior_shares = None

    from .card_census import card_census

    payload = compute_preset(
        preset=preset.name,
        format_key=format_key,
        decks=decks,
        deck_arch=deck_arch,
        infos=infos,
        matches=matches,
        image_uris=image_uris,
        generated_at=generated_at or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        min_matchup_n=min_matchup_n,
        min_archetype_decks=min_archetype_decks,
        prior_shares=prior_shares,
        prices_usd=prices_usd,
        prices_tix=prices_tix,
        card_colors=card_colors,
        extra={
            "window": {
                "since": since, "until": until, "min_players": preset.min_players,
                "source": source_key,
            },
            "prior_window": prior_window,
            "tournaments": n_tournaments,
            "tournaments_with_pairings": n_pairings,
            "tournaments_list_only": n_tournaments - n_pairings,
        },
    )
    payload["card_census"] = card_census(decks, deck_arch, prior_decks or None, deck_arch)
    from .high_impact import high_impact_rows

    type_lines = {
        normalize_name(r["name"]): r["type_line"] or ""
        for r in conn.execute("SELECT name, type_line FROM cards")
    }
    payload["high_impact"] = high_impact_rows(decks, deck_arch, matches, type_lines)
    if source_key == "paper":
        payload["league_share"] = None
    else:
        mtgo_decks = list(
            load_decks(conn, format_key, since=since, until=until, sources=("MTGO",))
        )
        payload["league_share"] = league_share_block(
            mtgo_decks, deck_arch, infos, min_players=preset.min_players
        )
    return payload


def export_presets(
    conn: sqlite3.Connection,
    rules: RuleSet,
    presets: dict[str, Preset],
    out_dir: str | Path = DEFAULT_OUT_DIR,
    *,
    as_of: date | None = None,
    only: Iterable[str] | None = None,
    generated_at: str | None = None,
    min_matchup_n: int = MIN_MATCHUP_N,
    min_archetype_decks: int = MIN_ARCHETYPE_DECKS,
) -> list[Path]:
    as_of = as_of or latest_tournament_date(conn, rules.format) or date.today()
    generated_at = generated_at or datetime.now(timezone.utc).isoformat(timespec="seconds")
    wanted = list(only) if only else list(presets)
    written = []
    for name in wanted:
        for source_key, sources in SOURCE_FILTERS.items():
            payload = build_preset(
                conn, rules, presets[name], as_of=as_of, generated_at=generated_at,
                min_matchup_n=min_matchup_n, min_archetype_decks=min_archetype_decks,
                sources=sources, source_key=source_key,
            )
            suffix = SOURCE_FILE_SUFFIX[source_key]
            written.append(
                write_json(Path(out_dir) / f"{name}{suffix}.json", payload, compact=True)
            )
    return written

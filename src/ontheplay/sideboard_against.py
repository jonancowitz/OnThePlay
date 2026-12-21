"""Opponent sideboard cards observed in paired matches against one archetype.

A card is scored inside each opponent archetype: the opponent's match win rate
when that registered sideboard contained the card, minus the same archetype's
win rate when the card was absent. Slices where either side has fewer than
`min_n` matches are left out. The row lift is the with-sample-weighted average
of those within-archetype gaps. Draws count in `n` and stay out of the
win-rate denominator, matching the rest of the site. Mirrors are excluded.
List-only events never contribute, because they have no pairings. The stored
lists are the registered 75s, not the cards actually brought in after
sideboarding.
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable

from .analytics import (
    FLEX_CARD_GROUPS,
    SOURCE_FILE_SUFFIX,
    SOURCE_FILTERS,
    MatchRow,
    Record,
    _flex_analysis_key,
    _round,
    stat_block,
)
from .decks import BASIC_LAND_KEYS, Deck
from .names import normalize_name

COLOR_GROUPS = ("W", "U", "B", "R", "G", "M", "C")
MIN_SHOW_N = 15

_FLEX_GROUP_DISPLAY: dict[str, str] = {}
_FLEX_GROUP_MEMBERS: dict[str, tuple[str, ...]] = {}
for _display, _names in FLEX_CARD_GROUPS:
    _member_keys = tuple(normalize_name(n) for n in _names)
    _group_key = _member_keys[0]
    _FLEX_GROUP_DISPLAY[_group_key] = _display
    _FLEX_GROUP_MEMBERS[_group_key] = _member_keys


def color_group(colors: str | None) -> str:
    text = "".join(c for c in (colors or "").upper() if c in "WUBRG")
    if len(text) >= 2:
        return "M"
    if len(text) == 1:
        return text
    return "C"


def _card_colors(analysis_key: str, card_colors: dict[str, str]) -> str:
    members = _FLEX_GROUP_MEMBERS.get(analysis_key, (analysis_key,))
    found = [card_colors.get(member, "") for member in members]
    nonempty = [c for c in found if c]
    if not nonempty:
        return ""
    if len(set(nonempty)) == 1:
        return nonempty[0]
    merged = "".join(c for c in "WUBRG" if any(c in colors for colors in nonempty))
    return merged


def _side_keys(deck: Deck) -> dict[str, str]:
    """Analysis key -> display name for cards in this deck's sideboard."""
    keys: dict[str, str] = {}
    for raw_key, qty in deck.side.items():
        if qty <= 0 or raw_key in BASIC_LAND_KEYS:
            continue
        analysis = _flex_analysis_key(raw_key)
        display = _FLEX_GROUP_DISPLAY.get(analysis, deck.display.get(raw_key, raw_key))
        keys[analysis] = display
    return keys


def _opp_record(match: MatchRow, opp_id: int) -> Record:
    if match.is_draw or match.winner is None:
        return Record(draws=1)
    if match.winner == opp_id:
        return Record(wins=1)
    return Record(losses=1)


def _opp_arch_key(deck_arch: dict[int, str | None], opp_id: int) -> str:
    return deck_arch.get(opp_id) or "unclassified"


def sideboard_against(
    arch: str,
    decks_by_id: dict[int, Deck],
    matches: Iterable[MatchRow],
    deck_arch: dict[int, str | None],
    card_colors: dict[str, str],
    usual_win_rate: float | None = None,
    min_n: int = 0,
) -> list[dict[str, Any]]:
    """Rank opponent sideboard cards by with-versus-without lift inside each opponent deck."""
    del usual_win_rate  # Kept so older callers can still pass the archetype win rate.
    by_opp_arch: dict[str, list[tuple[Record, dict[str, str]]]] = defaultdict(list)
    display: dict[str, str] = {}
    seen_cards: dict[str, Record] = defaultdict(Record)

    for match in matches:
        arch_a, arch_b = deck_arch.get(match.deck_a), deck_arch.get(match.deck_b)
        if arch_a is not None and arch_a == arch_b:
            continue
        for self_id, opp_id in ((match.deck_a, match.deck_b), (match.deck_b, match.deck_a)):
            if deck_arch.get(self_id) != arch:
                continue
            opp = decks_by_id.get(opp_id)
            if opp is None:
                continue
            rec = _opp_record(match, opp_id)
            keys = _side_keys(opp)
            by_opp_arch[_opp_arch_key(deck_arch, opp_id)].append((rec, keys))
            for key, name in keys.items():
                seen_cards[key] += rec
                display.setdefault(key, name)

    rows: list[dict[str, Any]] = []
    for key, seen in seen_cards.items():
        with_total = Record()
        without_total = Record()
        weighted = 0.0
        weight = 0
        for opp_matches in by_opp_arch.values():
            with_rec = Record()
            without_rec = Record()
            for rec, keys in opp_matches:
                if key in keys:
                    with_rec += rec
                else:
                    without_rec += rec
            if with_rec.n == 0:
                continue
            if min_n and (with_rec.n < min_n or without_rec.n < min_n):
                continue
            with_wr = with_rec.win_rate
            without_wr = without_rec.win_rate
            if with_wr is None or without_wr is None:
                continue
            with_total += with_rec
            without_total += without_rec
            weighted += (with_wr - without_wr) * with_rec.n
            weight += with_rec.n

        block = stat_block(with_total if weight else seen)
        without_block = stat_block(without_total)
        lift = None if weight == 0 else _round(weighted / weight)
        colors = _card_colors(key, card_colors)
        rows.append(
            {
                "card": display[key],
                "colors": colors,
                "color_group": color_group(colors),
                **block,
                "without_wins": without_block["wins"],
                "without_losses": without_block["losses"],
                "without_draws": without_block["draws"],
                "without_n": without_block["n"],
                "without_win_rate": without_block["win_rate"],
                "without_ci_low": without_block["ci_low"],
                "without_ci_high": without_block["ci_high"],
                "lift": lift,
            }
        )
    rows.sort(
        key=lambda row: (
            row["lift"] is None,
            -(row["lift"] or 0.0),
            -(row["win_rate"] or 0.0),
            -row["n"],
            row["card"],
        )
    )
    if min_n:
        rows = [row for row in rows if row["n"] >= min_n and row["without_n"] >= min_n and row["lift"] is not None]
    return rows


def _source_ok(source: str | None, sources: tuple[str, ...] | None) -> bool:
    if sources is None:
        return True
    return bool(source) and source in sources


def _event_in_slice(
    event: dict[str, Any],
    *,
    since: str | None,
    until: str | None,
    min_players: int | None,
    sources: tuple[str, ...] | None,
) -> bool:
    date = event.get("date")
    if not date:
        return False
    if since and date < since:
        return False
    if until and date > until:
        return False
    if min_players is not None and (event.get("player_count") or 0) < min_players:
        return False
    return _source_ok(event.get("source"), sources)


def _deck_from_player(player: dict[str, Any], event: dict[str, Any], deck_id: int) -> Deck:
    display: dict[str, str] = {}
    side: dict[str, int] = defaultdict(int)
    for card in player.get("sideboard") or []:
        name = card.get("name")
        qty = int(card.get("quantity") or 0)
        if not name or qty <= 0:
            continue
        key = normalize_name(name)
        side[key] += qty
        display.setdefault(key, name)
    return Deck(
        id=deck_id,
        tournament_id=int(event.get("id") or 0),
        player_name=player.get("player") or "",
        main={},
        side=dict(side),
        display=display,
        event_name=event.get("name"),
        event_date=event.get("date"),
        event_source=event.get("source"),
        player_count=event.get("player_count"),
    )


def load_published_slice(
    events_dir: str | Path,
    *,
    since: str | None,
    until: str | None,
    min_players: int | None,
    sources: tuple[str, ...] | None,
) -> tuple[dict[int, Deck], list[MatchRow], dict[int, str | None]]:
    """Build decks, pairings, and archetypes from published event JSON."""
    root = Path(events_dir)
    index = json.loads((root / "events.json").read_text(encoding="utf-8"))
    decks_by_id: dict[int, Deck] = {}
    matches: list[MatchRow] = []
    deck_arch: dict[int, str | None] = {}
    next_id = 1

    for row in index.get("events") or []:
        if not _event_in_slice(row, since=since, until=until, min_players=min_players, sources=sources):
            continue
        if not row.get("has_pairings"):
            continue
        path = root / "events" / f"{row['id']}.json"
        if not path.exists():
            continue
        event = json.loads(path.read_text(encoding="utf-8"))
        if not event.get("has_pairings"):
            continue
        by_name: dict[str, list[int]] = defaultdict(list)
        for player in event.get("players") or []:
            name = player.get("player")
            if not name:
                continue
            deck_id = next_id
            next_id += 1
            decks_by_id[deck_id] = _deck_from_player(player, event, deck_id)
            deck_arch[deck_id] = player.get("archetype_id")
            by_name[name].append(deck_id)
        for pairing in event.get("pairings") or []:
            a_ids = by_name.get(pairing.get("player_a") or "", [])
            b_ids = by_name.get(pairing.get("player_b") or "", [])
            if len(a_ids) != 1 or len(b_ids) != 1:
                continue
            a_id, b_id = a_ids[0], b_ids[0]
            winner_name = pairing.get("winner")
            winner = None
            if winner_name == pairing.get("player_a"):
                winner = a_id
            elif winner_name == pairing.get("player_b"):
                winner = b_id
            matches.append(MatchRow(a_id, b_id, winner, bool(pairing.get("is_draw"))))
    return decks_by_id, matches, deck_arch


def attach_sideboard_against(
    block: dict[str, Any],
    decks_by_id: dict[int, Deck],
    matches: list[MatchRow],
    deck_arch: dict[int, str | None],
    card_colors: dict[str, str],
) -> None:
    for archetype in block.get("archetypes") or []:
        all_rows = sideboard_against(
            archetype["id"],
            decks_by_id,
            matches,
            deck_arch,
            card_colors,
            archetype.get("win_rate"),
        )
        shown = sideboard_against(
            archetype["id"],
            decks_by_id,
            matches,
            deck_arch,
            card_colors,
            archetype.get("win_rate"),
            min_n=MIN_SHOW_N,
        )
        archetype["sideboard_against"] = shown
        archetype["sideboard_against_hidden"] = len(all_rows) - len(shown)


def _slice_params(payload: dict[str, Any], source_key: str) -> tuple[str | None, str | None, int | None, tuple[str, ...] | None]:
    window = payload.get("window") or {}
    return (
        window.get("since"),
        window.get("until"),
        window.get("min_players"),
        SOURCE_FILTERS[source_key],
    )


def attach_published_file(
    path: str | Path,
    events_dir: str | Path,
    card_colors: dict[str, str],
    source_key: str,
) -> None:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    since, until, min_players, sources = _slice_params(payload, source_key)
    decks, matches, deck_arch = load_published_slice(
        events_dir, since=since, until=until, min_players=min_players, sources=sources
    )
    attach_sideboard_against(payload, decks, matches, deck_arch, card_colors)

    blocks = payload.get("min_players_blocks") or {}
    for key, block in blocks.items():
        threshold = int(key)
        slice_decks, slice_matches, slice_arch = load_published_slice(
            events_dir, since=since, until=until, min_players=threshold, sources=sources
        )
        attach_sideboard_against(block, slice_decks, slice_matches, slice_arch, card_colors)
    large = payload.get("large_events")
    if isinstance(large, dict) and "64" in blocks:
        payload["large_events"] = blocks["64"]
    elif isinstance(large, dict):
        slice_decks, slice_matches, slice_arch = load_published_slice(
            events_dir, since=since, until=until, min_players=64, sources=sources
        )
        attach_sideboard_against(large, slice_decks, slice_matches, slice_arch, card_colors)

    Path(path).write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def source_key_for_file(name: str) -> str:
    for key, suffix in SOURCE_FILE_SUFFIX.items():
        if suffix and name.endswith(f"{suffix}.json"):
            return key
    return "all"


def shown_rows(rows: list[dict[str, Any]], min_n: int = MIN_SHOW_N) -> list[dict[str, Any]]:
    return [
        row
        for row in rows
        if row.get("n", 0) >= min_n and row.get("without_n", 0) >= min_n and row.get("lift") is not None
    ]

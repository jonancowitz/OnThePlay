"""Overview high-impact cards, with a package check.

A card counts only when lists that are otherwise the same still win more with
it than without it. Cards that travel together form a package and are scored
once. Dual lands and ordinary cantrips are never credited on their own.
Win rates use paired matches only. Mirrors are excluded. List-only events
count toward which lists play a card, and stay out of win rates.
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from .analytics import (
    FLEX_CARD_GROUPS,
    SOURCE_FILTERS,
    MatchRow,
    Record,
    _FLEX_GROUP_MEMBERS,
    _flex_analysis_key,
    _round,
    deck_records,
)
from .card_census import load_published_lists
from .decks import BASIC_LAND_KEYS, Deck
from .names import normalize_name
from .sideboard_against import _event_in_slice

MIN_ARCHETYPE_N = 100
MIN_GAMES = 40
MIN_DECKS = 20
MIN_GAP = 0.05
PACKAGE_JACCARD = 0.85
CORE_SHARE = 0.9

ORDINARY_CANTRIPS = frozenset(
    normalize_name(n)
    for n in (
        "Preordain",
        "Ponder",
        "Brainstorm",
        "Consider",
        "Opt",
        "Serum Visions",
        "Sleight of Hand",
        "Mental Note",
        "Thought Scour",
        "Augur of Bolas",
    )
)

_FLEX_GROUP_DISPLAY: dict[str, str] = {}
for _display, _names in FLEX_CARD_GROUPS:
    _member_keys = tuple(normalize_name(n) for n in _names)
    _FLEX_GROUP_DISPLAY[_member_keys[0]] = _display

_LAND_HINTS = (
    "landscape",
    "floodplain",
    "bridge",
    "fjord",
    "island",
    "plains",
    "swamp",
    "mountain",
    "forest",
    "bog",
    "gate",
    "barrens",
    "wilds",
    "tower",
    "foundry",
    "grove",
    "sanctum",
    "citadel",
    "campus",
    "harbor",
    "harbour",
    "grotto",
    "tributary",
    "ridgeline",
    "islet",
    "beachfront",
    "confluence",
)


def is_land(card: str, type_line: str | None = None) -> bool:
    if type_line:
        return "Land" in type_line.split("//")[0]
    key = normalize_name(card)
    if key in BASIC_LAND_KEYS:
        return True
    return any(hint in key for hint in _LAND_HINTS)


def is_ordinary_cantrip(card: str) -> bool:
    return normalize_name(card) in ORDINARY_CANTRIPS


def _display_name(deck: Deck, analysis_key: str) -> str:
    if analysis_key in _FLEX_GROUP_DISPLAY:
        return _FLEX_GROUP_DISPLAY[analysis_key]
    return deck.display.get(analysis_key, analysis_key)


def _card_keys(deck: Deck) -> dict[str, str]:
    keys: dict[str, str] = {}
    for board in (deck.main, deck.side):
        for raw, qty in board.items():
            if qty <= 0 or raw in BASIC_LAND_KEYS:
                continue
            analysis = _flex_analysis_key(raw)
            keys[analysis] = _display_name(deck, analysis)
    return keys


def _board_for(deck: Deck, analysis_key: str) -> str:
    members = _FLEX_GROUP_MEMBERS.get(analysis_key)
    keys = members or (analysis_key,)
    in_main = any(deck.main.get(k, 0) > 0 for k in keys)
    in_side = any(deck.side.get(k, 0) > 0 for k in keys)
    if in_main and in_side:
        return "main"
    if in_side:
        return "side"
    return "main"


class _Union:
    def __init__(self, items: list[str]):
        self.parent = {x: x for x in items}

    def find(self, x: str) -> str:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def _packages(presence: dict[str, set[int]]) -> dict[str, list[str]]:
    keys = list(presence)
    uf = _Union(keys)
    for i, a in enumerate(keys):
        for b in keys[i + 1 :]:
            both = len(presence[a] & presence[b])
            union = len(presence[a] | presence[b])
            if union and both / union >= PACKAGE_JACCARD:
                uf.union(a, b)
    groups: dict[str, list[str]] = defaultdict(list)
    for key in keys:
        groups[uf.find(key)].append(key)
    return {key: groups[uf.find(key)] for key in keys}


def _record_for(deck_ids: set[int], records: dict[int, Record]) -> Record:
    rec = Record()
    for deck_id in deck_ids:
        rec += records.get(deck_id, Record())
    return rec


def _gap_row(
    *,
    card: str,
    board: str,
    archetype_id: str,
    with_ids: set[int],
    without_ids: set[int],
    records: dict[int, Record],
    package: list[str] | None,
) -> dict[str, Any] | None:
    if len(with_ids) < MIN_DECKS or len(without_ids) < MIN_DECKS:
        return None
    with_rec = _record_for(with_ids, records)
    without_rec = _record_for(without_ids, records)
    if with_rec.n < MIN_GAMES or without_rec.n < MIN_GAMES:
        return None
    if with_rec.win_rate is None or without_rec.win_rate is None:
        return None
    gap = with_rec.win_rate - without_rec.win_rate
    if gap < MIN_GAP:
        return None
    return {
        "card": card,
        "board": board,
        "archetype_id": archetype_id,
        "without_rate": _round(without_rec.win_rate),
        "without_n": without_rec.n,
        "without_decks": len(without_ids),
        "with_rate": _round(with_rec.win_rate),
        "with_n": with_rec.n,
        "with_decks": len(with_ids),
        "gap": _round(gap),
        "package": package,
    }


def _controlled_ids(
    card: str,
    mates: list[str],
    presence: dict[str, set[int]],
    members: set[int],
) -> tuple[set[int], set[int]]:
    """Lists that share the same presence of the other package cards."""
    others = [m for m in mates if m != card]
    if not others:
        with_ids = presence[card] & members
        return with_ids, members - with_ids

    buckets: dict[tuple[bool, ...], set[int]] = defaultdict(set)
    for deck_id in members:
        key = tuple(deck_id in presence[m] for m in others)
        buckets[key].add(deck_id)

    with_ids: set[int] = set()
    without_ids: set[int] = set()
    for group in buckets.values():
        group_with = group & presence[card]
        group_without = group - presence[card]
        if len(group_with) >= MIN_DECKS and len(group_without) >= MIN_DECKS:
            with_ids |= group_with
            without_ids |= group_without
    return with_ids, without_ids


def high_impact_rows(
    decks: list[Deck],
    deck_arch: dict[int, str | None],
    matches: list[MatchRow],
    type_lines: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    type_lines = type_lines or {}
    records, _, _ = deck_records(matches, deck_arch)
    by_arch: dict[str, list[Deck]] = defaultdict(list)
    for deck in decks:
        slug = deck_arch.get(deck.id)
        if slug:
            by_arch[slug].append(deck)

    rows: list[dict[str, Any]] = []
    for slug, members in by_arch.items():
        arch_rec = _record_for({d.id for d in members}, records)
        if arch_rec.n < MIN_ARCHETYPE_N:
            continue
        member_ids = {d.id for d in members}
        presence: dict[str, set[int]] = defaultdict(set)
        names: dict[str, str] = {}
        boards: dict[str, str] = {}
        for deck in members:
            for key, display in _card_keys(deck).items():
                presence[key].add(deck.id)
                names[key] = display
                boards.setdefault(key, _board_for(deck, key))

        varying = [
            key
            for key, ids in presence.items()
            if MIN_DECKS <= len(ids) <= len(members) - MIN_DECKS
            and len(ids) / len(members) < CORE_SHARE
        ]
        packages = _packages({key: presence[key] for key in varying})
        scored_packages: set[tuple[str, ...]] = set()

        for key in varying:
            display = names[key]
            type_line = type_lines.get(normalize_name(display)) or type_lines.get(key)
            if is_land(display, type_line) or is_ordinary_cantrip(display):
                continue
            mates = packages.get(key) or [key]
            package_id = tuple(sorted(mates))
            with_ids, without_ids = _controlled_ids(key, mates, presence, member_ids)
            package_label = None
            if len(mates) > 1:
                if package_id in scored_packages:
                    continue
                signature = [
                    names[m]
                    for m in sorted(mates, key=lambda m: names[m])
                    if not is_land(names[m], type_lines.get(normalize_name(names[m])) or type_lines.get(m))
                    and not is_ordinary_cantrip(names[m])
                ]
                package_label = signature or None
                card_label = " + ".join(signature) if signature else display
            else:
                card_label = display
            row = _gap_row(
                card=card_label,
                board=boards[key],
                archetype_id=slug,
                with_ids=with_ids,
                without_ids=without_ids,
                records=records,
                package=package_label,
            )
            if row is None:
                continue
            if len(mates) > 1:
                scored_packages.add(package_id)
            rows.append(row)

    rows.sort(key=lambda r: (-(r["gap"] or 0), r["card"], r["archetype_id"]))
    return rows


def _published_matches(
    events_dir: str | Path,
    decks: list[Deck],
    *,
    since: str | None,
    until: str | None,
    min_players: int | None,
    sources: tuple[str, ...] | None,
) -> list[MatchRow]:
    """Pair published lists back to stored pairings by event and player name."""
    root = Path(events_dir)
    index = json.loads((root / "events.json").read_text(encoding="utf-8"))
    by_event_player: dict[tuple[int, str], list[int]] = defaultdict(list)
    for deck in decks:
        by_event_player[(deck.tournament_id, deck.player_name)].append(deck.id)

    matches: list[MatchRow] = []
    for row in index.get("events") or []:
        if not _event_in_slice(row, since=since, until=until, min_players=min_players, sources=sources):
            continue
        if not row.get("has_pairings"):
            continue
        path = root / "events" / f"{row['id']}.json"
        if not path.exists():
            continue
        event = json.loads(path.read_text(encoding="utf-8"))
        for pairing in event.get("pairings") or []:
            a_ids = by_event_player.get((int(event.get("id") or 0), pairing.get("player_a") or ""), [])
            b_ids = by_event_player.get((int(event.get("id") or 0), pairing.get("player_b") or ""), [])
            if len(a_ids) != 1 or len(b_ids) != 1:
                continue
            winner_name = pairing.get("winner")
            winner = None
            if winner_name == pairing.get("player_a"):
                winner = a_ids[0]
            elif winner_name == pairing.get("player_b"):
                winner = b_ids[0]
            matches.append(MatchRow(a_ids[0], b_ids[0], winner, bool(pairing.get("is_draw"))))
    return matches


def attach_published_high_impact(path: str | Path, events_dir: str | Path, source_key: str) -> None:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    window = payload.get("window") or {}
    sources = SOURCE_FILTERS[source_key]
    since, until = window.get("since"), window.get("until")

    def slice_rows(threshold: int | None) -> list[dict[str, Any]]:
        decks, deck_arch = load_published_lists(
            events_dir, since=since, until=until, min_players=threshold, sources=sources
        )
        matches = _published_matches(
            events_dir, decks, since=since, until=until, min_players=threshold, sources=sources
        )
        return high_impact_rows(decks, deck_arch, matches)

    payload["high_impact"] = slice_rows(window.get("min_players"))
    blocks = payload.get("min_players_blocks") or {}
    for key, block in blocks.items():
        block["high_impact"] = slice_rows(int(key))
    large = payload.get("large_events")
    if isinstance(large, dict) and "64" in blocks:
        payload["large_events"] = blocks["64"]
    elif isinstance(large, dict):
        large["high_impact"] = slice_rows(64)

    Path(path).write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

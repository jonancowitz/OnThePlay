"""Format-wide card play rates for the overview staples table.

A card counts once per list if it appears in the mainboard, the sideboard, or
both. Basic lands are left out. Pyroblast counts with Red Elemental Blast, and
Hydroblast with Blue Elemental Blast, matching flex-slot analysis. Prior-window
rates use the same source and player-floor filters as the current window.
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from .analytics import (
    FLEX_CARD_GROUPS,
    SOURCE_FILE_SUFFIX,
    SOURCE_FILTERS,
    _flex_analysis_key,
    _round,
)
from .decks import BASIC_LAND_KEYS, Deck
from .names import normalize_name
from .sideboard_against import _event_in_slice

# Keep the export to cards that show up in a meaningful share of lists.
MIN_PLAY_RATE = 0.05

_FLEX_GROUP_DISPLAY: dict[str, str] = {}
for _display, _names in FLEX_CARD_GROUPS:
    _member_keys = tuple(normalize_name(n) for n in _names)
    _FLEX_GROUP_DISPLAY[_member_keys[0]] = _display


def _board_counts(board: dict[str, int]) -> dict[str, int]:
    counts: dict[str, int] = defaultdict(int)
    for key, qty in board.items():
        if qty <= 0 or key in BASIC_LAND_KEYS:
            continue
        counts[_flex_analysis_key(key)] += qty
    return dict(counts)


def _display_name(deck: Deck, analysis_key: str) -> str:
    if analysis_key in _FLEX_GROUP_DISPLAY:
        return _FLEX_GROUP_DISPLAY[analysis_key]
    return deck.display.get(analysis_key, analysis_key)


def _accumulate(
    decks: list[Deck],
    deck_arch: dict[int, str | None],
) -> tuple[int, dict[str, dict[str, Any]]]:
    n = len(decks)
    cards: dict[str, dict[str, Any]] = {}
    arch_decks: dict[str, int] = defaultdict(int)
    for deck in decks:
        slug = deck_arch.get(deck.id)
        if slug:
            arch_decks[slug] += 1
        main = _board_counts(deck.main)
        side = _board_counts(deck.side)
        keys = set(main) | set(side)
        for key in keys:
            row = cards.get(key)
            if row is None:
                row = {
                    "card": _display_name(deck, key),
                    "decks": 0,
                    "copies": 0,
                    "main_decks": 0,
                    "side_decks": 0,
                    "archetypes": defaultdict(int),
                }
                cards[key] = row
            copies = main.get(key, 0) + side.get(key, 0)
            row["decks"] += 1
            row["copies"] += copies
            if key in main:
                row["main_decks"] += 1
            if key in side:
                row["side_decks"] += 1
            if slug:
                row["archetypes"][slug] += 1
    for row in cards.values():
        row["_arch_decks"] = arch_decks
    return n, cards


def card_census(
    decks: list[Deck],
    deck_arch: dict[int, str | None],
    prior_decks: list[Deck] | None = None,
    prior_deck_arch: dict[int, str | None] | None = None,
) -> dict[str, Any]:
    lists = len(decks)
    _, current = _accumulate(decks, deck_arch)
    prior_lists = len(prior_decks) if prior_decks else 0
    prior_cards: dict[str, dict[str, Any]] = {}
    if prior_decks:
        _, prior_cards = _accumulate(prior_decks, prior_deck_arch or {})

    rows = []
    for key, row in current.items():
        play_rate = row["decks"] / lists if lists else 0.0
        if play_rate < MIN_PLAY_RATE:
            continue
        prior = prior_cards.get(key)
        prior_decks_n = prior["decks"] if prior else 0
        prior_rate = (prior_decks_n / prior_lists) if prior_lists else None
        arch_decks = row["_arch_decks"]
        archetypes = []
        for slug, played in sorted(row["archetypes"].items(), key=lambda item: (-item[1], item[0])):
            total = arch_decks.get(slug) or 0
            archetypes.append(
                {
                    "id": slug,
                    "decks": played,
                    "play_rate": _round(played / total) if total else None,
                }
            )
        rows.append(
            {
                "card": row["card"],
                "decks": row["decks"],
                "play_rate": _round(play_rate),
                "prior_decks": prior_decks_n if prior_lists else None,
                "prior_play_rate": _round(prior_rate) if prior_rate is not None else None,
                "avg_copies": _round(row["copies"] / row["decks"], 2) if row["decks"] else None,
                "main_decks": row["main_decks"],
                "side_decks": row["side_decks"],
                "archetypes": archetypes,
            }
        )
    rows.sort(key=lambda r: (-(r["play_rate"] or 0), r["card"]))
    return {
        "lists": lists,
        "prior_lists": prior_lists or None,
        "cards": rows,
    }


def _full_deck_from_player(player: dict[str, Any], event: dict[str, Any], deck_id: int) -> Deck:
    display: dict[str, str] = {}

    def board(cards: list[dict[str, Any]] | None) -> dict[str, int]:
        counts: dict[str, int] = defaultdict(int)
        for card in cards or []:
            name = card.get("name")
            qty = int(card.get("quantity") or 0)
            if not name or qty <= 0:
                continue
            key = normalize_name(name)
            counts[key] += qty
            display.setdefault(key, name)
        return dict(counts)

    return Deck(
        id=deck_id,
        tournament_id=int(event.get("id") or 0),
        player_name=player.get("player") or "",
        main=board(player.get("mainboard")),
        side=board(player.get("sideboard")),
        display=display,
        event_name=event.get("name"),
        event_date=event.get("date"),
        event_source=event.get("source"),
        player_count=event.get("player_count"),
    )


def load_published_lists(
    events_dir: str | Path,
    *,
    since: str | None,
    until: str | None,
    min_players: int | None,
    sources: tuple[str, ...] | None,
) -> tuple[list[Deck], dict[int, str | None]]:
    """Load every stored 75 in the slice, including list-only events."""
    root = Path(events_dir)
    index = json.loads((root / "events.json").read_text(encoding="utf-8"))
    decks: list[Deck] = []
    deck_arch: dict[int, str | None] = {}
    next_id = 1
    for row in index.get("events") or []:
        if not _event_in_slice(row, since=since, until=until, min_players=min_players, sources=sources):
            continue
        path = root / "events" / f"{row['id']}.json"
        if not path.exists():
            continue
        event = json.loads(path.read_text(encoding="utf-8"))
        for player in event.get("players") or []:
            deck_id = next_id
            next_id += 1
            decks.append(_full_deck_from_player(player, event, deck_id))
            deck_arch[deck_id] = player.get("archetype_id")
    return decks, deck_arch


def attach_card_census(
    block: dict[str, Any],
    decks: list[Deck],
    deck_arch: dict[int, str | None],
    prior_decks: list[Deck] | None = None,
    prior_deck_arch: dict[int, str | None] | None = None,
) -> None:
    block["card_census"] = card_census(decks, deck_arch, prior_decks, prior_deck_arch)


def attach_published_census(
    path: str | Path,
    events_dir: str | Path,
    source_key: str,
) -> None:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    window = payload.get("window") or {}
    prior = payload.get("prior_window") or {}
    sources = SOURCE_FILTERS[source_key]
    since, until = window.get("since"), window.get("until")
    min_players = window.get("min_players")

    def slice_census(threshold: int | None) -> dict[str, Any]:
        decks, deck_arch = load_published_lists(
            events_dir, since=since, until=until, min_players=threshold, sources=sources
        )
        prior_decks = None
        prior_arch = None
        if prior.get("since") and prior.get("until"):
            prior_decks, prior_arch = load_published_lists(
                events_dir,
                since=prior.get("since"),
                until=prior.get("until"),
                min_players=threshold,
                sources=sources,
            )
            if not prior_decks:
                prior_decks, prior_arch = None, None
        return card_census(decks, deck_arch, prior_decks, prior_arch)

    payload["card_census"] = slice_census(min_players)
    blocks = payload.get("min_players_blocks") or {}
    for key, block in blocks.items():
        block["card_census"] = slice_census(int(key))
    large = payload.get("large_events")
    if isinstance(large, dict) and "64" in blocks:
        payload["large_events"] = blocks["64"]
    elif isinstance(large, dict):
        large["card_census"] = slice_census(64)

    Path(path).write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def source_key_for_file(name: str) -> str:
    for key, suffix in SOURCE_FILE_SUFFIX.items():
        if suffix and name.endswith(f"{suffix}.json"):
            return key
    return "all"

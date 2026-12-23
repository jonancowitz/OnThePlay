"""Load decks as card-name multisets for classification and analytics.

Cards come from each decklist's `raw_json` (the source of truth) rather than
`decklist_cards`, so cards that no longer resolve to a Pauper-legal row (for
example since-banned cards) still count toward rules and similarity.
"""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Iterator

from .names import CardIndex, canonical_card_name, normalize_name
from .parser import normalize_keys, _parse_cards

BASIC_LAND_KEYS = frozenset(
    normalize_name(n)
    for n in (
        "Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes",
        "Snow-Covered Plains", "Snow-Covered Island", "Snow-Covered Swamp",
        "Snow-Covered Mountain", "Snow-Covered Forest",
    )
)


@dataclass
class Deck:
    id: int
    tournament_id: int
    player_name: str
    main: dict[str, int]
    side: dict[str, int]
    display: dict[str, str] = field(default_factory=dict)
    archetype_id: int | None = None
    event_name: str | None = None
    event_date: str | None = None
    event_source: str | None = None
    event_uri: str | None = None
    standing: int | None = None
    player_count: int | None = None

    def vector(self) -> dict[str, float]:
        """Mainboard + sideboard copy counts, basic lands excluded."""
        vec: dict[str, float] = defaultdict(float)
        for board in (self.main, self.side):
            for key, qty in board.items():
                if key not in BASIC_LAND_KEYS:
                    vec[key] += qty
        return dict(vec)


def _board(entries, index: CardIndex, names_by_oracle: dict[str, str], display: dict[str, str]):
    board: dict[str, int] = defaultdict(int)
    for entry in entries:
        oracle_id = index.lookup(entry.name)
        if oracle_id:
            name = names_by_oracle.get(oracle_id) or canonical_card_name(entry.name)
        else:
            # Keep the oracle name even when the card row is missing, so
            # Omenpaths printed names still merge with their counterparts.
            name = canonical_card_name(entry.name)
        key = normalize_name(name)
        board[key] += entry.quantity
        display.setdefault(key, name)
    return dict(board)


def load_decks(
    conn: sqlite3.Connection,
    format_key: str,
    *,
    since: str | None = None,
    until: str | None = None,
    min_players: int | None = None,
    sources: tuple[str, ...] | None = None,
    tournament_id: int | None = None,
    only_ids: set[int] | None = None,
) -> Iterator[Deck]:
    """Yield decks of `format_key` filtered by tournament date / size / source."""
    index = CardIndex.from_connection(conn)
    names_by_oracle = {r[0]: r[1] for r in conn.execute("SELECT oracle_id, name FROM cards")}
    sql = (
        "SELECT d.id, d.tournament_id, d.player_name, d.archetype_id, d.raw_json, "
        "d.standing, t.player_count, "
        "t.name AS event_name, t.date AS event_date, t.source AS event_source, "
        "t.external_id AS event_uri "
        "FROM decklists d JOIN tournaments t ON t.id = d.tournament_id WHERE t.format = ?"
    )
    params: list = [format_key]
    if since:
        sql += " AND t.date >= ?"
        params.append(since)
    if until:
        sql += " AND t.date <= ?"
        params.append(until)
    if min_players:
        sql += " AND t.player_count >= ?"
        params.append(min_players)
    if sources:
        sql += f" AND t.source IN ({','.join('?' * len(sources))})"
        params.extend(sources)
    if tournament_id is not None:
        sql += " AND t.id = ?"
        params.append(tournament_id)
    sql += " ORDER BY d.id"
    for row in conn.execute(sql, params):
        if only_ids is not None and row["id"] not in only_ids:
            continue
        raw = normalize_keys(json.loads(row["raw_json"]))
        display: dict[str, str] = {}
        main = _board(_parse_cards(raw.get("mainboard")), index, names_by_oracle, display)
        side = _board(_parse_cards(raw.get("sideboard")), index, names_by_oracle, display)
        yield Deck(
            id=row["id"],
            tournament_id=row["tournament_id"],
            player_name=row["player_name"],
            main=main,
            side=side,
            display=display,
            archetype_id=row["archetype_id"],
            event_name=row["event_name"],
            event_date=row["event_date"],
            event_source=row["event_source"],
            event_uri=row["event_uri"],
            standing=row["standing"],
            player_count=row["player_count"],
        )

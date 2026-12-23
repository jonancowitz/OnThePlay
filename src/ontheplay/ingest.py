"""Load parsed tournaments into SQLite.

List-only data (decklists, standings) and round-by-round pairings are written
by separate functions: every tournament gets decklists, but matches are only
written for tournaments whose source actually published pairings.
"""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Iterator

from .formats import FormatConfig
from .models import ParsedDeck, ParsedTournament
from .names import CardIndex
from .parser import (
    UnparseableFile,
    UnsupportedSource,
    is_bye,
    parse_match_result,
    parse_placement,
    parse_record,
    parse_tournament_file,
)


@dataclass
class IngestStats:
    files_seen: int = 0
    files_unparseable: int = 0
    files_other_format: int = 0
    files_unsupported_source: int = 0
    files_outside_window: int = 0
    tournaments_already_present: int = 0
    tournaments_ingested: int = 0
    tournaments_with_pairings: int = 0
    tournaments_list_only: int = 0
    decklists: int = 0
    decks_dropped: int = 0
    decklist_card_rows: int = 0
    unresolved_card_names: int = 0
    matches: int = 0
    matches_skipped: int = 0
    errors: list[tuple[str, str]] = field(default_factory=list)
    unresolved_samples: set[str] = field(default_factory=set)

    def summary_lines(self) -> list[str]:
        lines = [
            f"files seen:                 {self.files_seen}",
            f"  outside date window:      {self.files_outside_window}",
            f"  other format:             {self.files_other_format}",
            f"  unsupported source:       {self.files_unsupported_source}",
            f"  unparseable (skipped):    {self.files_unparseable}",
            f"tournaments ingested:       {self.tournaments_ingested}",
            f"  already present (skipped): {self.tournaments_already_present}",
            f"  with pairings:            {self.tournaments_with_pairings}",
            f"  list-only (no pairings):  {self.tournaments_list_only}",
            f"decklists:                  {self.decklists}",
            f"  dropped (bad rows):       {self.decks_dropped}",
            f"decklist_cards rows:        {self.decklist_card_rows}",
            f"  unresolved card names:    {self.unresolved_card_names}",
            f"matches:                    {self.matches}",
            f"  skipped (no deck/bye):    {self.matches_skipped}",
        ]
        return lines


def _player_key(name: str) -> str:
    return " ".join(name.split()).casefold()


def _deck_record(deck: ParsedDeck, standing_by_player: dict[str, object]):
    """(wins, losses, draws, standing) from standings, falling back to the result string."""
    st = standing_by_player.get(_player_key(deck.player))
    wins = losses = draws = rank = None
    if st is not None:
        wins, losses, draws, rank = st.wins, st.losses, st.draws, st.rank
    if wins is None and losses is None:
        record = parse_record(deck.result)
        if record:
            wins, losses, draws = record
    if rank is None:
        rank = parse_placement(deck.result)
    return wins, losses, draws, rank


def _delete_existing(conn: sqlite3.Connection, source: str, external_id: str) -> None:
    row = conn.execute(
        "SELECT id FROM tournaments WHERE source = ? AND external_id = ?", (source, external_id)
    ).fetchone()
    if row:
        conn.execute("DELETE FROM tournaments WHERE id = ?", (row[0],))


def ingest_decklists(
    conn: sqlite3.Connection,
    tournament_id: int,
    parsed: ParsedTournament,
    index: CardIndex,
    stats: IngestStats,
) -> dict[str, int]:
    """Write decklists and their cards. Returns normalized player name -> decklist id."""
    standing_by_player = {_player_key(s.player): s for s in parsed.standings}
    deck_ids: dict[str, int] = {}
    for deck in parsed.decks:
        wins, losses, draws, standing = _deck_record(deck, standing_by_player)
        cur = conn.execute(
            """INSERT INTO decklists (tournament_id, player_name, archetype_id, wins,
                                      losses, draws, standing, raw_json)
               VALUES (?, ?, NULL, ?, ?, ?, ?, ?)""",
            (
                tournament_id,
                deck.player,
                wins,
                losses,
                draws,
                standing,
                json.dumps(deck.raw, ensure_ascii=False, sort_keys=True),
            ),
        )
        deck_id = cur.lastrowid
        deck_ids.setdefault(_player_key(deck.player), deck_id)
        stats.decklists += 1

        totals: dict[tuple[str, int], int] = defaultdict(int)
        for is_side, entries in ((0, deck.mainboard), (1, deck.sideboard)):
            for entry in entries:
                # CardIndex.lookup maps Through the Omenpaths printed names
                # (Wonderweave Aerialist) to the oracle card (Skyward Spider).
                oracle_id = index.lookup(entry.name)
                if oracle_id is None:
                    stats.unresolved_card_names += 1
                    stats.unresolved_samples.add(entry.name)
                    continue
                totals[(oracle_id, is_side)] += entry.quantity
        conn.executemany(
            "INSERT INTO decklist_cards (decklist_id, oracle_id, quantity, is_sideboard) "
            "VALUES (?, ?, ?, ?)",
            [(deck_id, oid, qty, side) for (oid, side), qty in totals.items()],
        )
        stats.decklist_card_rows += len(totals)
    return deck_ids


def ingest_pairings(
    conn: sqlite3.Connection,
    tournament_id: int,
    parsed: ParsedTournament,
    deck_ids: dict[str, int],
    stats: IngestStats,
) -> None:
    """Write round-by-round matches where both players have a stored decklist."""
    for round_number, rnd in enumerate(parsed.rounds, start=1):
        for match in rnd.matches:
            if is_bye(match.player1) or is_bye(match.player2):
                stats.matches_skipped += 1
                continue
            a = deck_ids.get(_player_key(match.player1))
            b = deck_ids.get(_player_key(match.player2))
            score = parse_match_result(match.result)
            if a is None or b is None or a == b or score is None:
                stats.matches_skipped += 1
                continue
            games_a, games_b, _ = score
            if games_a > games_b:
                winner, is_draw = a, 0
            elif games_b > games_a:
                winner, is_draw = b, 0
            else:
                winner, is_draw = None, 1
            conn.execute(
                """INSERT INTO matches (tournament_id, round_number, player_a_deck_id,
                                        player_b_deck_id, winner_deck_id, is_draw)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (tournament_id, round_number, a, b, winner, is_draw),
            )
            stats.matches += 1


def ingest_tournament(
    conn: sqlite3.Connection,
    parsed: ParsedTournament,
    fmt: FormatConfig,
    index: CardIndex,
    stats: IngestStats,
) -> int:
    """Insert (or replace) one tournament with its decklists and pairings."""
    stats.decks_dropped += parsed.decks_dropped
    has_pairings = parsed.has_pairings
    with conn:
        _delete_existing(conn, parsed.source, parsed.external_id)
        cur = conn.execute(
            """INSERT INTO tournaments (external_id, name, format, source, date,
                                        player_count, has_pairings)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                parsed.external_id,
                parsed.name,
                fmt.key,
                parsed.source,
                parsed.date,
                parsed.player_count,
                int(has_pairings),
            ),
        )
        tournament_id = cur.lastrowid
        deck_ids = ingest_decklists(conn, tournament_id, parsed, index, stats)
        if has_pairings:
            ingest_pairings(conn, tournament_id, parsed, deck_ids, stats)
    stats.tournaments_ingested += 1
    if has_pairings:
        stats.tournaments_with_pairings += 1
    else:
        stats.tournaments_list_only += 1
    return tournament_id


def iter_cache_files(root: str | Path) -> Iterator[Path]:
    root = Path(root)
    if root.is_file():
        yield root
        return
    yield from sorted(p for p in root.rglob("*.json") if p.is_file())


def path_date(path: Path) -> date | None:
    """Date encoded in `.../YYYY/MM/DD/file.json`, when present."""
    parts = path.parts
    for i in range(len(parts) - 3):
        y, m, d = parts[i : i + 3]
        if len(y) == 4 and y.isdigit() and m.isdigit() and d.isdigit():
            try:
                return date(int(y), int(m), int(d))
            except ValueError:
                continue
    return None


def ingest_directory(
    conn: sqlite3.Connection,
    root: str | Path,
    fmt: FormatConfig,
    *,
    since: date | None = None,
    until: date | None = None,
    stats: IngestStats | None = None,
    skip_existing: bool = False,
) -> IngestStats:
    """Ingest every cache JSON under `root` that is in `fmt` and the date window.

    Unparseable files are skipped and counted, never fatal. With `skip_existing`, an
    event the database already has (same source and URI, or same source, date and name)
    is left alone instead of being replaced.
    """
    stats = stats or IngestStats()
    index = CardIndex.from_connection(conn)
    for path in iter_cache_files(root):
        stats.files_seen += 1
        folder_date = path_date(path)
        if folder_date and ((since and folder_date < since) or (until and folder_date > until)):
            stats.files_outside_window += 1
            continue
        try:
            parsed = parse_tournament_file(path)
        except UnsupportedSource:
            stats.files_unsupported_source += 1
            continue
        except UnparseableFile as exc:
            stats.files_unparseable += 1
            stats.errors.append((str(path), str(exc)))
            continue
        if not any(fmt.matches_cache_format(f) for f in parsed.formats):
            stats.files_other_format += 1
            continue
        pdate = date.fromisoformat(parsed.date)
        if (since and pdate < since) or (until and pdate > until):
            stats.files_outside_window += 1
            continue
        if skip_existing and _already_present(conn, parsed):
            stats.tournaments_already_present += 1
            continue
        ingest_tournament(conn, parsed, fmt, index, stats)
    return stats


def _already_present(conn: sqlite3.Connection, parsed: ParsedTournament) -> bool:
    row = conn.execute(
        """SELECT 1 FROM tournaments WHERE source = ? AND
           (external_id = ? OR (date = ? AND lower(trim(name)) = ?)) LIMIT 1""",
        (parsed.source, parsed.external_id, parsed.date, " ".join(parsed.name.casefold().split())),
    ).fetchone()
    return row is not None

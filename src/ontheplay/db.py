"""SQLite connection and schema helpers."""

from __future__ import annotations

import os
import sqlite3
from importlib import resources
from pathlib import Path

DEFAULT_DB_PATH = "data/ontheplay.sqlite"

TABLES = (
    "cards",
    "tournaments",
    "archetypes",
    "decklists",
    "decklist_cards",
    "matches",
)


def default_db_path() -> str:
    return os.environ.get("ONTHEPLAY_DB", DEFAULT_DB_PATH)


def connect(path: str | os.PathLike[str] = ":memory:") -> sqlite3.Connection:
    """Open a connection with foreign keys enforced and the schema applied."""
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    init_schema(conn)
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    sql = resources.files("ontheplay").joinpath("schema.sql").read_text("utf-8")
    conn.executescript(sql)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(cards)")}
    for name, decl in (("price_usd", "REAL"), ("price_tix", "REAL")):
        if name not in cols:
            conn.execute(f"ALTER TABLE cards ADD COLUMN {name} {decl}")
    _ensure_cardsrealm_source(conn)
    conn.commit()


def _ensure_cardsrealm_source(conn: sqlite3.Connection) -> None:
    """Widen the tournaments.source CHECK so existing DBs accept CardsRealm."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tournaments'"
    ).fetchone()
    if not row or not row[0] or "CARDSREALM" in row[0]:
        return
    conn.execute("PRAGMA foreign_keys = OFF")
    conn.executescript(
        """
        CREATE TABLE tournaments_new (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            external_id  TEXT NOT NULL,
            name         TEXT NOT NULL,
            format       TEXT NOT NULL,
            source       TEXT NOT NULL CHECK (source IN ('MTGO', 'MELEE', 'TOPDECK', 'CARDSREALM')),
            date         TEXT NOT NULL,
            player_count INTEGER NOT NULL DEFAULT 0,
            has_pairings INTEGER NOT NULL DEFAULT 0 CHECK (has_pairings IN (0, 1)),
            UNIQUE (source, external_id)
        );
        INSERT INTO tournaments_new
            (id, external_id, name, format, source, date, player_count, has_pairings)
        SELECT id, external_id, name, format, source, date, player_count, has_pairings
        FROM tournaments;
        DROP TABLE tournaments;
        ALTER TABLE tournaments_new RENAME TO tournaments;
        CREATE INDEX IF NOT EXISTS idx_tournaments_format_date ON tournaments(format, date);
        """
    )
    conn.execute("PRAGMA foreign_keys = ON")


def table_counts(conn: sqlite3.Connection) -> dict[str, int]:
    return {t: conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in TABLES}

"""Run the direct scrapers and load their events into SQLite."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from pathlib import Path
from typing import Callable

from ..formats import FormatConfig
from ..ingest import IngestStats, ingest_directory
from . import melee, mtgo, topdeck
from .common import (
    DEFAULT_OUT_DIR,
    EventStats,
    KnownEvents,
    prune_directory,
    SourceBlocked,
    new_session,
    write_event,
)

ADAPTERS = {"mtgo": ("MTGO", mtgo.scrape), "melee": ("MELEE", melee.scrape),
            "topdeck": ("TOPDECK", topdeck.scrape)}
DEFAULT_OVERLAP_DAYS = 3
DEFAULT_LOOKBACK_DAYS = 14
KEEP_DAYS = 75  # scraped files older than this fall outside every analytics window


def default_since(conn: sqlite3.Connection, format_key: str, today: date | None = None) -> date:
    """A few days before the newest stored event, so late-published lists are seen.

    Events already in the database are skipped, so the overlap costs only a listing.
    """
    row = conn.execute("SELECT MAX(date) FROM tournaments WHERE format = ?", (format_key,)).fetchone()
    if row and row[0]:
        return date.fromisoformat(row[0]) - timedelta(days=DEFAULT_OVERLAP_DAYS)
    return (today or date.today()) - timedelta(days=DEFAULT_LOOKBACK_DAYS)


def run_scrapers(
    conn: sqlite3.Connection,
    fmt: FormatConfig,
    *,
    sources: list[str],
    since: date,
    out_dir: Path = DEFAULT_OUT_DIR,
    session=None,
    log: Callable[[str], None] = print,
) -> dict[str, EventStats]:
    """Scrape each source, writing new events as JSON files under `out_dir`."""
    known = KnownEvents.from_connection(conn, fmt.key)
    known.add_directory(out_dir)
    results: dict[str, EventStats] = {}
    for name in sources:
        source, scrape = ADAPTERS[name]
        stats = results[name] = EventStats(source)

        def emit(src: str, doc: dict, slug: str, stats=stats) -> None:
            write_event(Path(out_dir), src, doc, slug)
            known.add(src, doc["Tournament"]["Uri"], doc["Tournament"]["Date"], doc["Tournament"]["Name"])
            stats.add_written(doc)

        try:
            scrape(session or new_session(), since=since, known=known, emit=emit, stats=stats)
        except SourceBlocked as exc:
            stats.blocked = str(exc)
            log(f"  {name}: blocked ({exc}); skipped")
        except topdeck.NotConfigured as exc:
            stats.blocked = f"not configured: {exc}"
            log(f"  {name}: skipped ({exc})")
    prune_directory(out_dir, KEEP_DAYS)
    return results


def ingest_scraped(
    conn: sqlite3.Connection, fmt: FormatConfig, out_dir: Path, since: date
) -> IngestStats:
    """Load the scraped JSON through the normal ingest, never replacing existing events."""
    return ingest_directory(conn, out_dir, fmt, since=since, skip_existing=True)

"""Command-line entry points: `ontheplay <command>`."""

from __future__ import annotations

import argparse
import sys
from datetime import date
from pathlib import Path

from . import db
from .fetch import DEFAULT_CACHE_DIR, DEFAULT_WINDOW_DAYS, fetch_window, window_bounds
from .formats import available_formats, get_format
from .ingest import IngestStats, ingest_directory
from .scryfall import DEFAULT_BULK_DIR, seed_from_scryfall

FIXTURE_DIR = Path(__file__).resolve().parents[2] / "tests" / "fixtures"


def _print_stats(stats: IngestStats) -> None:
    for line in stats.summary_lines():
        print(line)
    for path, reason in stats.errors[:20]:
        print(f"  skipped unparseable: {path} ({reason})")
    if len(stats.errors) > 20:
        print(f"  ... and {len(stats.errors) - 20} more")
    if stats.unresolved_samples:
        sample = ", ".join(sorted(stats.unresolved_samples)[:10])
        print(f"  unresolved card examples: {sample}")


def cmd_init_db(args: argparse.Namespace) -> int:
    conn = db.connect(args.db)
    print(f"Schema ready at {args.db}")
    conn.close()
    return 0


def cmd_seed_cards(args: argparse.Namespace) -> int:
    fmt = get_format(args.format)
    conn = db.connect(args.db)
    stats = seed_from_scryfall(
        conn, fmt, bulk_file=args.bulk_file, bulk_dir=args.bulk_dir, refresh=args.refresh
    )
    print(
        f"Scryfall: {stats.cards_seen} cards read, {stats.cards_stored} {fmt.display_name}-legal "
        f"stored, {stats.cards_marked_illegal} marked no longer legal"
    )
    conn.close()
    return 0


def cmd_ingest_fixture(args: argparse.Namespace) -> int:
    fmt = get_format(args.format)
    if not (args.path or FIXTURE_DIR.exists()):
        print(f"Fixture directory {FIXTURE_DIR} not found; run from a repo checkout", file=sys.stderr)
        return 2
    conn = db.connect(args.db)
    if args.seed_cards:
        from .scryfall import load_bulk_file, seed_cards

        seed_cards(conn, load_bulk_file(args.seed_cards), fmt)
    elif conn.execute("SELECT COUNT(*) FROM cards").fetchone()[0] == 0:
        from .scryfall import load_bulk_file, seed_cards

        seed_cards(conn, load_bulk_file(FIXTURE_DIR / "scryfall" / "oracle_cards_mini.json"), fmt)
        print("cards table was empty: seeded the mini Scryfall fixture")
    stats = ingest_directory(conn, args.path or FIXTURE_DIR / "cache", fmt)
    _print_stats(stats)
    conn.close()
    return 0


def cmd_ingest_cache(args: argparse.Namespace) -> int:
    fmt = get_format(args.format)
    window_days = None if args.full_history else args.window_days
    since, until = window_bounds(window_days)
    if args.since:
        since = date.fromisoformat(args.since)
    if args.until:
        until = date.fromisoformat(args.until)

    cache_dir = Path(args.cache_dir)
    if not args.no_fetch:
        label = f"{since or 'beginning'} .. {until or 'latest'}"
        print(f"Fetching {fmt.display_name} cache files for {label} into {cache_dir} ...")
        fstats = fetch_window(cache_dir, fmt, since=since, until=until, workers=args.workers)
        print(
            f"  listed {fstats.listed} paths, {fstats.candidates} candidates, "
            f"{fstats.downloaded} downloaded, {fstats.reused} reused, {len(fstats.failed)} failed"
        )
    if not cache_dir.exists():
        print(f"Cache directory {cache_dir} does not exist", file=sys.stderr)
        return 2

    conn = db.connect(args.db)
    if conn.execute("SELECT COUNT(*) FROM cards").fetchone()[0] == 0:
        print("warning: cards table is empty; run `ontheplay seed-cards` first", file=sys.stderr)
    stats = ingest_directory(conn, cache_dir, fmt, since=since, until=until)
    _print_stats(stats)
    conn.close()
    return 0


def cmd_stats(args: argparse.Namespace) -> int:
    conn = db.connect(args.db)
    for table, count in db.table_counts(conn).items():
        print(f"{table:16} {count}")
    row = conn.execute(
        "SELECT SUM(has_pairings), SUM(1 - has_pairings) FROM tournaments"
    ).fetchone()
    print(f"tournaments with pairings: {row[0] or 0}, list-only: {row[1] or 0}")
    conn.close()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ontheplay", description=__doc__)
    parser.add_argument("--db", default=db.default_db_path(), help="SQLite path (env ONTHEPLAY_DB)")
    parser.add_argument(
        "--format", default="pauper", choices=available_formats(), help="format key (default: pauper)"
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("init-db", help="create the SQLite schema")
    p.set_defaults(func=cmd_init_db)

    p = sub.add_parser("seed-cards", help="seed `cards` from the Scryfall oracle-cards bulk dump")
    p.add_argument("--bulk-file", help="use a local Scryfall bulk JSON instead of downloading")
    p.add_argument("--bulk-dir", default=str(DEFAULT_BULK_DIR), help="download directory (git-ignored)")
    p.add_argument("--refresh", action="store_true", help="re-download even if a recent copy exists")
    p.set_defaults(func=cmd_seed_cards)

    p = sub.add_parser("ingest-fixture", help="ingest the committed mock cache (offline)")
    p.add_argument("path", nargs="?", help="directory or file to ingest (default: bundled fixture)")
    p.add_argument("--seed-cards", help="Scryfall-shaped JSON to seed cards from first")
    p.set_defaults(func=cmd_ingest_fixture)

    p = sub.add_parser("ingest-cache", help="fetch + ingest fbettega/MTG_decklistcache")
    p.add_argument("--cache-dir", default=str(DEFAULT_CACHE_DIR), help="local cache dir (git-ignored)")
    p.add_argument("--window-days", type=int, default=DEFAULT_WINDOW_DAYS,
                   help=f"trailing window in days (default {DEFAULT_WINDOW_DAYS})")
    p.add_argument("--full-history", action="store_true", help="ignore the window; pull everything")
    p.add_argument("--since", help="explicit start date YYYY-MM-DD")
    p.add_argument("--until", help="explicit end date YYYY-MM-DD")
    p.add_argument("--no-fetch", action="store_true",
                   help="do not download; ingest what is already in --cache-dir (e.g. a full clone)")
    p.add_argument("--workers", type=int, default=8)
    p.set_defaults(func=cmd_ingest_cache)

    p = sub.add_parser("stats", help="print table row counts")
    p.set_defaults(func=cmd_stats)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())

"""Command-line entry points: `ontheplay <command>`."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

from . import db
from .fetch import DEFAULT_CACHE_DIR, DEFAULT_WINDOW_DAYS, fetch_window, window_bounds
from .formats import available_formats, get_format
from .ingest import IngestStats, ingest_directory
from .scryfall import DEFAULT_BULK_DIR, seed_from_scryfall

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURE_DIR = REPO_ROOT / "tests" / "fixtures"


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


def _resolve(path: str) -> Path:
    """A path as given, else the same relative path inside the repo checkout."""
    candidate = Path(path)
    if candidate.exists() or candidate.is_absolute():
        return candidate
    repo_candidate = REPO_ROOT / path
    return repo_candidate if repo_candidate.exists() else candidate


def cmd_lint_rules(args: argparse.Namespace) -> int:
    from .names import CardIndex
    from .rules import RulesError, load_rules, unknown_card_names

    try:
        rules = load_rules(_resolve(args.rules))
    except (RulesError, OSError) as exc:
        print(f"invalid rules: {exc}", file=sys.stderr)
        return 1
    from .lexicon import rule_name_problems

    name_errors = 0
    for rule in rules.archetypes:
        cards = {r.card for r in rule.required_cards} | {c for g in rule.required_any for c in g.cards}
        for problem in rule_name_problems(rule.name, rule.id, rule.color_identity, cards):
            print(f"  {rule.id}: name '{rule.name}': {problem}", file=sys.stderr)
            name_errors += 1
    if name_errors:
        print(f"{name_errors} rule name problem(s)", file=sys.stderr)
        return 1
    print(f"{len(rules.archetypes)} archetype rules OK ({rules.format})")
    conn = db.connect(args.db)
    index = CardIndex.from_connection(conn)
    if not len(index):
        print("cards table is empty; skipping card-name check (run seed-cards)")
        return 0
    for rule_id, names in unknown_card_names(rules, index.known_keys()).items():
        legacy = next(r for r in rules.archetypes if r.id == rule_id)
        tag = " (legacy)" if not legacy.active else ""
        print(f"  {rule_id}{tag}: not a Pauper-legal card: {', '.join(names)}")
    return 0


def cmd_classify(args: argparse.Namespace) -> int:
    from .classifier import build_unclassified_report, classify_database, write_json
    from .rules import load_rules

    rules = load_rules(_resolve(args.rules))
    conn = db.connect(args.db)
    result = classify_database(conn, rules, threshold=args.threshold)
    counts = result.counts()
    total = len(result.assignments)
    print(f"decks classified: {total}")
    print(f"  by rule:        {counts.get('rule', 0)}")
    print(f"  by similarity:  {counts.get('similarity', 0)} (threshold {args.threshold})")
    print(f"  unclassified:   {counts.get('unclassified', 0)}")
    report = build_unclassified_report(conn, result, rules, threshold=args.threshold)
    path = write_json(args.report, report)
    print(f"wrote {path}")
    conn.close()
    return 0


def cmd_analyze(args: argparse.Namespace) -> int:
    from .analytics import export_presets, load_presets
    from .events import export_events
    from .rules import load_rules

    rules = load_rules(_resolve(args.rules))
    presets = load_presets(_resolve(args.presets))
    unknown = [p for p in args.preset or [] if p not in presets]
    if unknown:
        print(f"unknown preset(s): {', '.join(unknown)}; choose from {', '.join(presets)}", file=sys.stderr)
        return 2
    conn = db.connect(args.db)
    as_of = date.fromisoformat(args.as_of) if args.as_of else None
    paths = export_presets(
        conn, rules, presets, args.out, as_of=as_of, only=args.preset,
        min_matchup_n=args.min_matchup_n, min_archetype_decks=args.min_decks,
    )
    for path in paths:
        print(f"wrote {path}")
    event_paths = export_events(conn, rules, args.out, as_of=as_of)
    print(f"wrote {len(event_paths) - 4} event files, events.json, appearances.json, card_images.json and weekly.json")
    conn.close()
    return 0


def cmd_display_names(args: argparse.Namespace) -> int:
    import json

    from . import melee
    from .analytics import latest_tournament_date
    from .classifier import write_json
    from .display_names import build_display_names, melee_decks, window_bounds
    from .rules import load_rules

    rules = load_rules(_resolve(args.rules))
    conn = db.connect(args.db)
    as_of = date.fromisoformat(args.as_of) if args.as_of else latest_tournament_date(conn, rules.format)
    if as_of is None:
        print("no tournaments in the database; run ingest-cache first", file=sys.stderr)
        return 2
    since, until = window_bounds(as_of)
    decks = melee_decks(conn, rules, since, until)
    guids = list(dict.fromkeys(d.guid for d in decks))
    cache = melee.load_cache(args.titles_cache)
    failed: set[str] = set()
    if not args.no_fetch:
        todo = sum(1 for g in guids if g not in cache)
        print(f"{len(decks)} Melee decks in {since}..{until}; fetching {todo} new titles")
        cache, failed = melee.fetch_titles(guids, cache, workers=args.workers)
        print(f"  fetch failures: {len(failed)}")
    keep = set(guids)
    melee.save_cache(args.titles_cache, {g: t for g, t in cache.items() if g in keep})
    out_path = Path(args.out)
    previous = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else None
    payload = build_display_names(conn, rules, cache, failed, as_of=as_of, previous=previous)
    write_json(out_path, payload)
    stats = payload["stats"]
    print(f"wrote {out_path} (week {payload['week']})")
    for key in sorted(stats):
        print(f"  {key}: {stats[key]}")
    swapped = [(s, v["display_label"]) for s, v in payload["labels"].items() if v["label_source"] == "melee"]
    print(f"  labels from Melee: {len(swapped)}")
    conn.close()
    return 0


def cmd_scrape(args: argparse.Namespace) -> int:
    from .scrapers.runner import ADAPTERS, default_since, ingest_scraped, run_scrapers

    fmt = get_format(args.format)
    conn = db.connect(args.db)
    sources = [s.strip().lower() for s in args.sources.split(",") if s.strip()]
    unknown = [s for s in sources if s not in ADAPTERS]
    if unknown:
        print(f"unknown source(s): {', '.join(unknown)}; choose from {', '.join(ADAPTERS)}", file=sys.stderr)
        return 2
    since = date.fromisoformat(args.since) if args.since else default_since(conn, fmt.key)
    out_dir = Path(args.out_dir)
    print(f"Scraping {', '.join(sources)} for {fmt.display_name} events since {since} into {out_dir}")
    results = run_scrapers(conn, fmt, sources=sources, since=since, out_dir=out_dir)
    for name, st in results.items():
        status = f"blocked: {st.blocked}" if st.blocked else "ok"
        print(f"  {name}: {status}; seen {st.events_seen}, already stored {st.events_skipped_known}, "
              f"no lists {st.events_skipped_no_lists}, written {st.events_written} "
              f"({st.decks} lists, {st.matches} pairings), newest {st.newest_date or '-'}")
        for err in st.errors[:5]:
            print(f"    error: {err}")
    stats = ingest_scraped(conn, fmt, out_dir, since)
    _print_stats(stats)
    newest = conn.execute("SELECT MAX(date) FROM tournaments WHERE format = ?", (fmt.key,)).fetchone()[0]
    print(f"newest stored event: {newest}")
    conn.close()
    return 0


def cmd_restore_published(args: argparse.Namespace) -> int:
    from .published import restore_published_events

    fmt = get_format(args.format)
    since = date.fromisoformat(args.since) if args.since else None
    until = date.fromisoformat(args.until) if args.until else None
    written = restore_published_events(args.out, args.cache_dir, since=since, until=until)
    print(f"wrote {written} published event files into {args.cache_dir}")
    cache_dir = Path(args.cache_dir)
    if not cache_dir.exists():
        print(f"Restore directory {cache_dir} does not exist", file=sys.stderr)
        return 2
    conn = db.connect(args.db)
    stats = ingest_directory(conn, cache_dir, fmt, since=since, until=until, skip_existing=True)
    _print_stats(stats)
    index = json.loads((Path(args.out) / "events.json").read_text(encoding="utf-8"))
    updated = 0
    for meta in index.get("events") or []:
        uri = meta.get("uri")
        if not uri:
            continue
        cur = conn.execute(
            "UPDATE tournaments SET player_count = ? WHERE external_id = ? AND player_count < ?",
            (meta.get("player_count") or 0, uri, meta.get("player_count") or 0),
        )
        updated += cur.rowcount
    conn.commit()
    print(f"restored player_count on {updated} tournaments")
    conn.close()
    return 0


def cmd_check_freshness(args: argparse.Namespace) -> int:
    from .freshness import (
        newest_committed_event_date,
        newest_event_date_in_dir,
        rebuild_is_older,
    )

    rebuilt = newest_event_date_in_dir(args.out)
    committed = newest_committed_event_date(git_ref=args.git_ref, out_dir=args.out)
    print(f"committed newest event date: {committed or '-'}")
    print(f"rebuilt newest event date: {rebuilt or '-'}")
    if rebuild_is_older(committed, rebuilt):
        print(
            "Rebuilt analytics are older than the committed analytics. "
            "Analytics were not published.",
            file=sys.stderr,
        )
        return 1
    print("rebuilt analytics keep the committed newest event date")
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

    p = sub.add_parser("lint-rules", help="validate archetype_rules.yaml and flag unknown card names")
    p.add_argument("--rules", default="archetype_rules.yaml")
    p.set_defaults(func=cmd_lint_rules)

    p = sub.add_parser("classify", help="classify decklists (rules, then centroid similarity)")
    p.add_argument("--rules", default="archetype_rules.yaml")
    p.add_argument("--threshold", type=float, default=0.75, help="minimum cosine similarity (default 0.75)")
    p.add_argument("--report", default="analytics/out/unclassified_report.json")
    p.set_defaults(func=cmd_classify)

    p = sub.add_parser("analyze", help="export analytics JSON presets to analytics/out/")
    p.add_argument("--rules", default="archetype_rules.yaml")
    p.add_argument("--presets", default="analytics/presets.yaml")
    p.add_argument("--out", default="analytics/out")
    p.add_argument("--preset", action="append", help="preset name (repeatable; default: all)")
    p.add_argument("--as-of", help="anchor date YYYY-MM-DD (default: newest tournament in the DB)")
    p.add_argument("--min-decks", type=int, default=3,
                   help="omit archetypes with fewer decks in the preset (default 3)")
    p.add_argument("--min-matchup-n", type=int, default=10,
                   help="min decided games for a cell to count in bad-matchup/stdev stats")
    p.set_defaults(func=cmd_analyze)

    p = sub.add_parser("display-names", help="weekly display-label suggestions from Melee deck titles")
    p.add_argument("--rules", default="archetype_rules.yaml")
    p.add_argument("--titles-cache", default="analytics/names/melee_titles.json")
    p.add_argument("--out", default="analytics/names/display_names.json")
    p.add_argument("--as-of", help="anchor date YYYY-MM-DD (default: newest tournament in the DB)")
    p.add_argument("--no-fetch", action="store_true", help="use cached titles only")
    p.add_argument("--workers", type=int, default=4)
    p.set_defaults(func=cmd_display_names)

    p = sub.add_parser("scrape", help="scrape events newer than the cache (MTGO, Melee, TopDeck) and ingest them")
    p.add_argument("--sources", default="mtgo,melee,topdeck", help="comma list of mtgo, melee, topdeck")
    p.add_argument("--since", help="earliest event date YYYY-MM-DD (default: newest stored event minus 3 days)")
    p.add_argument("--out-dir", default="data/direct-cache", help="where scraped JSON is written (git-ignored)")
    p.set_defaults(func=cmd_scrape)

    p = sub.add_parser(
        "restore-published",
        help="reload published analytics events newer than the cache when the scrape cache is missing",
    )
    p.add_argument("--out", default="analytics/out", help="committed analytics directory")
    p.add_argument("--cache-dir", default="data/published-restore", help="where restored JSON is written")
    p.add_argument("--since", help="earliest event date YYYY-MM-DD")
    p.add_argument("--until", help="latest event date YYYY-MM-DD")
    p.set_defaults(func=cmd_restore_published)

    p = sub.add_parser(
        "check-freshness",
        help="fail if rebuilt analytics/out is older than the committed newest event",
    )
    p.add_argument("--out", default="analytics/out", help="rebuilt analytics directory")
    p.add_argument("--git-ref", default="HEAD", help="git ref holding the committed analytics")
    p.set_defaults(func=cmd_check_freshness)

    p = sub.add_parser("stats", help="print table row counts")
    p.set_defaults(func=cmd_stats)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())

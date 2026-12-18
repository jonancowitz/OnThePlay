# OnThePlay

A $0 Pauper Magic: The Gathering metagame analyzer. Everything runs locally on
SQLite and free public data.

**Status: Phase 1 (ETL) only.** Archetype classifier, analytics JSON and the
React UI are later phases and are not in this repo yet.

## What Phase 1 does

- Creates a SQLite schema: `cards`, `tournaments`, `archetypes`, `decklists`,
  `decklist_cards`, `matches` (see `src/ontheplay/schema.sql`).
- Seeds `cards` from the Scryfall oracle-cards bulk dump, storing only
  Pauper-legal rows.
- Ingests Pauper tournaments from
  [fbettega/MTG_decklistcache](https://github.com/fbettega/MTG_decklistcache)
  (GPL-3.0; fetched at runtime, never vendored or committed). MTGO, Melee and
  TopDeck rows already present in that cache are used; there are no custom
  scrapers.
- Parses both JSON casings (`Tournament/Decks/Mainboard/CardName` and
  `tournament/decks/mainboard/card_name`) into one typed shape
  (`src/ontheplay/models.py`).
- Keeps list-only data (decklists, standings) separate from round-by-round
  pairings. MTGO league dumps (5-0 lists) and any tournament with no rounds are
  stored with `has_pairings = 0` and get no `matches` rows.

The pipeline is format-configurable (`src/ontheplay/formats.yaml`), but only
Pauper is configured and ingested.

## Setup

Python 3.11+.

```bash
pip install -e ".[dev]"      # or: pip install -r requirements.txt && export PYTHONPATH=src
ontheplay --help             # or: python -m ontheplay.cli --help
```

The database defaults to `data/ontheplay.sqlite` (override with `--db` or
`ONTHEPLAY_DB`). `--db` and `--format` go before the subcommand.

## Usage

### 1. Seed cards from Scryfall

```bash
ontheplay seed-cards
```

Downloads the oracle-cards bulk file into `data/scryfall/` (git-ignored, reused
for 24 hours; `--refresh` forces a new download) and stores only cards Scryfall
marks `legal` in Pauper. Re-running upserts, and flips `pauper_legal` to 0 for
stored cards that are no longer legal (rows are never deleted, so decklist
foreign keys stay valid). Use `--bulk-file PATH` to seed from a local file.

### 2. Ingest the offline mock fixture

```bash
ontheplay ingest-fixture
```

Ingests the small hand-written cache under `tests/fixtures/cache/` (both JSON
casings, an MTGO league dump, tournaments with rounds, a bye, a draw, a
non-Pauper file, an unsupported source and two broken files). If `cards` is
empty it first seeds `tests/fixtures/scryfall/oracle_cards_mini.json`, so this
works with no network.

### 3. Ingest the real cache

```bash
ontheplay seed-cards
ontheplay ingest-cache                      # trailing 30 days (default)
ontheplay ingest-cache --window-days 90
ontheplay ingest-cache --since 2026-01-01 --until 2026-06-30
ontheplay ingest-cache --full-history       # everything, many thousand files
ontheplay ingest-cache --cache-dir ~/MTG_decklistcache --no-fetch   # your own clone
ontheplay stats
```

The cache repo is ~175 MB, so it is not cloned. `ingest-cache` makes one GitHub
trees API call, selects the `Tournaments/{MTGO,MTGmelee,Topdeck}/YYYY/MM/DD/*.json`
files whose names contain "pauper" inside the date window, downloads just those
into `data/decklist-cache/` (git-ignored), then ingests them. Each file's
declared format is still checked by the parser. The default window is the
trailing **30 days**, which is about 50 Pauper tournaments and ~1,100 decklists
(a few MB), enough to exercise every code path. `--full-history` removes the
bound. Set `GITHUB_TOKEN` to avoid unauthenticated API rate limits on repeated
runs. With a full local clone and `--no-fetch`, files are chosen by their
in-file format instead of by file name.

Every run prints counts: files seen, other-format, unsupported source,
**unparseable (skipped)**, tournaments with and without pairings, decklists,
unresolved card names and matches.

## Behavior notes

- **Sources**: derived from the tournament URI host (`mtgo.com`, `melee.gg`,
  `topdeck.gg`). Other sources in the cache (CardsRealm, Manatraders) are
  counted as "unsupported source" and skipped.
- **Card names** are matched through `normalize_name` (case, diacritics,
  apostrophes, whitespace, `Fire/Ice` vs `Fire // Ice`, and single faces of
  multi-face cards). Names that match no stored Pauper-legal card (for example
  since-banned cards) are counted as unresolved and left out of
  `decklist_cards`; the full original deck is always kept in
  `decklists.raw_json`.
- **Matches** are written only when both players have a stored decklist; byes
  and unknown players are counted as skipped. `round_number` is the position of
  the round in the file. Draws have `is_draw = 1` and no winner.
- **Re-ingesting** a tournament replaces it (keyed on source + URI).
- `archetypes` and `decklists.archetype_id` stay empty until the classifier phase.
- `cards.colors` is card color; `cards.color_identity` is Scryfall color
  identity. Both are stored in WUBRG order.

## Tests

```bash
pytest
```

Tests run fully offline against `tests/fixtures/` (schema, mock ingest, pairing
flag, name normalization, parsing of both casings, seeding, fetch selection and
CLI).

## Data and licensing

Tournament data comes from fbettega/MTG_decklistcache (GPL-3.0) and card data
from Scryfall. Neither is committed here; `.gitignore` excludes SQLite files,
bulk dumps and cache checkouts.

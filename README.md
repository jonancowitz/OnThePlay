# OnThePlay

A $0 Pauper Magic: The Gathering metagame analyzer. Everything runs locally on
SQLite and free public data.

**Status: Phases 1 (ETL) and 2 (classifier + analytics JSON).** The React UI is
a later phase and is not in this repo yet.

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
  `decklists.raw_json`. Some Melee rows glue the copy count into the name
  (`{"Count": 4, "CardName": "4 Lembas"}`); the parser strips that prefix when it
  equals `Count`. Foreign-language names (for example Portuguese) cannot be matched
  and stay unresolved.
- **Matches** are written only when both players have a stored decklist; byes
  and unknown players are counted as skipped. `round_number` is the position of
  the round in the file. Draws have `is_draw = 1` and no winner.
- **Re-ingesting** a tournament replaces it (keyed on source + URI).
- `archetypes` and `decklists.archetype_id` are filled by `ontheplay classify` (Phase 2).
- `cards.colors` is card color; `cards.color_identity` is Scryfall color
  identity. Both are stored in WUBRG order.

## Phase 2: classifier and analytics

```bash
ontheplay lint-rules        # validate archetype_rules.yaml, flag unknown card names
ontheplay classify          # rules, then centroid similarity; writes decklists.archetype_id
ontheplay analyze           # exports analytics/out/<preset>.json for every preset
ontheplay analyze --preset last_30d --as-of 2026-11-29
```

Run `seed-cards` and `ingest-cache` first. `analytics/out/` holds a small sample
produced from a 60-day ingest (`ingest-cache --window-days 60`; the cache currently
ends 2026-11-29); regenerate it with the commands
above. The dashboard will later read these files from `frontend/public/data`.

**Archetype rules** live in [`archetype_rules.yaml`](archetype_rules.yaml), which
documents its own format. Each rule has `required_cards` (a minimum or exact
count, on the main/side/any board), optional `required_any` groups and
`excluded_cards`. Rules run top to bottom and the first match wins, so list narrow
archetypes before broad ones. Rules were refreshed against the newest Pauper events
in the cache (through 2026-11-29): archetypes whose key cards are banned (Kuldotha
Red, Broodscale) or that no longer show up were removed, and rules were added for
decks that were landing in Unclassified (for example Dimir Flicker, Pest Aristocrats,
Green Ramp, Slivers). Re-run `classify` and read `unclassified_report.json` to
keep them current. The rules read cards from each decklist's `raw_json`.

**Hybrid classifier**: (1) the first matching rule names the deck; (2) otherwise the
deck's mainboard + sideboard card-count vector (basic lands excluded, L2-normalized)
is compared by cosine similarity to the centroid of each archetype's rule-matched
decks, and assigned at similarity >= 0.75; (3) anything else stays `Unclassified`
(`archetype_id` NULL). `analytics/out/unclassified_report.json` lists the most common
cards and nearest-archetype samples of unclassified decks, i.e. what to write
rules for next. Centroids need at least 3 rule-matched decks.

**Analytics** (`analytics/presets.yaml`: `last_7d`, `last_14d`, `last_30d`,
`last_60d`; windows are trailing days ending at the newest tournament date unless
`--as-of` is given). Time window and event size are separate filters. Each window
file holds all events at the top level and a `min_players_blocks` object keyed by
`"16"`, `"32"`, `"64"`, `"128"` and `"256"` (`min_players_thresholds` in the presets
file). Every block has the same fields as the top level (`window`, `tournaments`,
`total_decks`, `unclassified_share`, `archetypes`) for only the events in that window
with at least that many players. `large_events` stays as an alias of the `"64"` block
for existing consumers. A block with no qualifying events has empty `archetypes`.
The UI selects "all" or a minimum size within the chosen window file.

- Only events with `has_pairings = 1` feed win rates, matchups, EV and flex-slot
  win rates. List-only events, including MTGO 5-0 leagues, count toward meta share,
  deck counts and flex-slot adoption only.
- `win_rate = wins / (wins + losses)`; draws are reported and included in `n` but
  not in the win-rate denominator. Every win rate and matchup cell has a Wilson 95%
  interval (`ci_low`, `ci_high`).
- Mirrors are excluded from records and the matrix and reported as
  `mirror_matches`. Games against Unclassified decks count toward an archetype's
  overall record but not the matrix.
- `ev` = sum over B != A of meta_share(B) * win_rate(A vs B), with weights
  renormalized over the top 12 archetypes (opponents with no decided games dropped).
- `bad_matchups_45` / `_40` count top-10 opponents with a win rate below 45% / 40%,
  and `matchup_stdev` is the spread of those win rates; only cells with at least 10
  decided games count (`--min-matchup-n`).
- `flex_slots`: per archetype, main and side cards whose most common copy count
  (0-4) covers under 90% of decks, with `n`, win rate and Wilson CI per copy count.
- Archetypes with fewer than 3 decks in a window (or size block) are omitted
  (`--min-decks`).

Output shape (one file per window; extra fields such as `window`, `deck_count`,
`mirror_matches` and the `min_players_blocks` and `large_events` blocks are additive):

```json
{"format": "pauper", "preset": "last_30d", "generated_at": "...",
 "archetypes": [{"id": "kuldotha-red", "name": "Kuldotha Red", "color_identity": "R",
   "meta_share": 0.18, "wins": 120, "losses": 90, "draws": 4, "n": 214,
   "win_rate": 0.571, "ci_low": 0.51, "ci_high": 0.63, "ev": 0.548,
   "bad_matchups_45": 2, "bad_matchups_40": 1, "matchup_stdev": 0.06,
   "matchups": {"affinity": {"wins": 10, "losses": 8, "draws": 1, "n": 19,
                              "win_rate": 0.556, "ci_low": 0.34, "ci_high": 0.75}},
   "flex_slots": [{"card": "Lightning Bolt", "board": "main",
                   "copies": {"0": {"n": 4, "win_rate": 0.4, "ci_low": 0.1, "ci_high": 0.7}}}],
   "representative_list": {"mainboard": [{"name": "Lightning Bolt", "quantity": 4, "image_uri": ""}],
                           "sideboard": [], "decklist_id": 123, "player": "...",
                           "event": {"name": "...", "date": "2026-11-12", "source": "MTGO", "uri": "..."},
                           "mainboard_count": 60, "sideboard_count": 15}}]}
```

**Representative list**: one real decklist, never an average. Within an archetype
and window (and within each `min_players_blocks` block), the centroid is the mean of
the archetype's L2-normalized mainboard + sideboard card-count vectors (basic lands
excluded). The deck with the highest cosine similarity to that centroid is chosen,
preferring complete 75s (at least 60 main and exactly 15 sideboard cards); an
incomplete list is used only if the group has no complete one. Ties go to the lowest
decklist id. `name` / `quantity` / `image_uri` keep their shape; `player`, `event`,
`decklist_id` and the card counts say which list it is.

## Phase 4: daily meta update

`.github/workflows/update_meta.yml` runs daily (18:30 UTC, after the cache's ~17:00
UTC refresh) and on manual `workflow_dispatch`. It seeds cards, ingests the trailing
60-day window (the widest daily pull; never `--full-history`), runs `classify` and
`analyze`, and refreshes `last_7d.json`, `last_14d.json`, `last_30d.json` and
`last_60d.json` (each with its `min_players_blocks`) plus `unclassified_report.json`.
Only `analytics/out/` is committed to the default branch. The SQLite file, Scryfall
dump and cache JSON stay on the runner, and a check fails the job if anything outside
`analytics/out/` changed. Runs that change only `generated_at` are discarded, and the
commit is pushed with the default `GITHUB_TOKEN` and `[skip ci]`, so it does not
retrigger workflows. No secrets or paid services are used. If the default branch is
protected, allow `github-actions[bot]` to push to it.

## Tests

```bash
pytest
```

Tests run fully offline against `tests/fixtures/` (schema, mock ingest, pairing
flag, name normalization, parsing of both casings, seeding, fetch selection, CLI,
rule matching, classifier similarity, Wilson bounds, EV weights, league exclusion
and the JSON contract).

## Data and licensing

Tournament data comes from fbettega/MTG_decklistcache (GPL-3.0) and card data
from Scryfall. Neither is committed here; `.gitignore` excludes SQLite files,
bulk dumps and cache checkouts.

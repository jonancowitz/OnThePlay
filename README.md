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
  (GPL-3.0; fetched at runtime, never vendored or committed). MTGO, Melee,
  TopDeck and CardsRealm rows already present in that cache are used.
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
trees API call, selects the `Tournaments/{MTGO,MTGmelee,Topdeck,CardsRealm}/YYYY/MM/DD/*.json`
files inside the date window, downloads just those into `data/decklist-cache/`
(git-ignored), then ingests them. MTGO, Melee and TopDeck files are kept when
the slug contains "pauper". CardsRealm files are kept even when the slug omits
the format name, because some Pauper events use names such as
`ritual-de-ter-a-...`. Each file's declared format is still checked by the parser. The default window is the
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
  `topdeck.gg`, `cardsrealm.com`). Other sources in the cache (Manatraders) are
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

## Direct scrapers (events newer than the cache)

The fbettega cache can lag (at the time of writing it ends 2026-11-29), so
`ontheplay scrape` reads public pages directly and loads what the cache does not
have through the normal ingest:

```bash
ontheplay scrape                              # all sources, since newest stored event - 3 days
ontheplay scrape --sources melee --since 2026-12-01
TOPDECK_API_KEY=... ontheplay scrape --sources topdeck
```

- **Melee** (`src/ontheplay/scrapers/melee.py`): the site's own JSON endpoints (tournament
  search, round matches, round standings) plus each decklist page's plain-text deck, with a
  browser User-Agent. Gives full lists, anchor URIs (so display-name titles work) and every
  round's pairings. Only ended events whose organizer published lists are kept; the search
  reaches back about a month.
- **MTGO** (`mtgo.py`): the per-day decklist indexes (`/decklists/YYYY/MM/DD`) and the data
  embedded in each event page. Challenges give lists plus the top-cut bracket as pairings;
  leagues give 5-0 lists only, are stored with `has_pairings = 0`, and stay out of win rates
  and matchups. Today's league page is skipped until the next day. MTGO throttles by serving
  empty indexes; requests are spaced out, retried, and a fully empty run is reported as blocked.
- **TopDeck** (`topdeck.py`): TopDeck's event, bracket and deck pages sit behind a Cloudflare
  challenge and answer a plain client with 403, so there is no public page to read. The adapter
  uses TopDeck's free documented API when `TOPDECK_API_KEY` is set (key from its developer portal)
  and is skipped otherwise, so it can be run locally. The daily job reads the `TOPDECK_API_KEY`
  repository secret. If that secret is missing, TopDeck is skipped and the job still publishes.
  It is untested against live data. TopDeck data must be credited ("Data provided by TopDeck.gg").

Each event is written as cache-shaped JSON under `data/direct-cache/` (git-ignored; no HTML is
ever stored) and ingested with `skip_existing`: an event the database already has (same source
and URI, or same source, date and name) is never fetched again or replaced, so cache events win
once the cache catches up. Files are pruned after 75 days. The daily and weekly workflows run the
scrape (`continue-on-error`, with the scraped JSON kept in the Actions cache) after the cache
ingest, so a blocked site only means fewer new events.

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
Source is a third filter. `ontheplay analyze` writes the all-source file plus
`last_<N>d_mtgo.json` and `last_<N>d_paper.json`. Paper is Melee + TopDeck +
CardsRealm. Each
source file has the same `min_players_blocks`, so time window, player floor and
source apply together. Separate files keep the default All download the same size
as before instead of nesting every source × size slice in one JSON blob.
MTGO 5-0 leagues still count toward that source's meta share and stay out of win
rates and matchups.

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
  covers under 90% of decks, with `n`, win rate and Wilson CI per copy count.
  Ordinary cards use copy buckets 0-4; a count above 4 shares the 4-copy bucket.
  Each board keeps up to 15 rows. For this card analysis only, Pyroblast is counted
  with Red Elemental Blast and Hydroblast with Blue Elemental Blast; the combined
  row is named so both prints are clear. Those combined pairs keep every observed
  copy total, including counts above 8. The dashboard shows blast columns through
  8, or higher when a published list has more combined copies. Representative 75s
  and classification still use the printed names.
- `card_census`: how often each nonbasic card appears in stored 75s in the window, with play rate, average copies, mainboard and sideboard deck counts, and the same play rate in the prior window of equal length. Pyroblast counts with Red Elemental Blast, and Hydroblast with Blue Elemental Blast. Cards below 5% of lists are omitted. The overview treats a card as a staple when it is in at least 15% of lists now and, when the prior window is present, in the prior window too.
- `high_impact`: overview rows for cards whose otherwise-same lists win more with the card than without it. Cards that travel together are scored as one package. Dual lands and ordinary cantrips are not credited on their own. Win rates use paired matches; mirrors and list-only events stay out of the rates.
- `sideboard_against`: opponent registered sideboard cards in paired matches
  against the archetype. Each row compares the same opponent deck with the
  card versus without it. The row has the with-card match record, win rate,
  Wilson CI, sample size `n`, the without-card record and win rate, card
  colors, and `lift` (the with-sample-weighted average of those
  within-archetype gaps). Ranked by lift. Pyroblast counts with Red
  Elemental Blast, and Hydroblast with Blue Elemental Blast. Mirrors and
  list-only events are excluded. The dashboard groups rows by color and hides
  a row unless both sides have `n >= 15` inside the opponent decks that
  contribute to the row.
- Archetypes with fewer than 3 decks in a window (or size block) are omitted
  (`--min-decks`).
- `meta_share_delta` is current meta share minus the same archetype's share in the
  prior window of equal length (and the same source / player floor). Blank when
  that prior window has no decks.
- `conversion_rate` is the share of the archetype's decks that finished in the
  event top 8 (`standing <= 8`). Decks with no stored standing, including events
  that published no standings, are left out of `conversion_n`.
- `price_usd` / `price_tix` estimate the representative 75 from Scryfall bulk
  prices (oracle-cards, then the cheapest default-cards printing when the oracle
  row has no listing). The value is null when any card in that 75 still has no price.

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
`decklist_id` and the card counts say which list it is. Price estimates use this
centroid list.

**Representative finishes**: `representative_lists` holds up to three real 75s, the
best stored standings for that archetype in the same window and size block. Only
decks with a stored standing count; finishes are never inferred from a record. A
better (lower) standing ranks first. Ties go to the larger published player count,
then the more recent event date, then the lowest decklist id. Incomplete lists stay
in, even when the centroid rule would have dropped them for a complete 75. A finish
whose stored list has no cards is kept with `published: false` and empty boards.
The drill-down Representative 75 section shows these three finishes.

**Tournament pages**: `analyze` also writes `analytics/out/events.json` and
`analytics/out/events/<id>.json` for every event in the 60-day window. Each event
file has every player's real mainboard and sideboard, standing or record when
stored, and a matchup matrix built only from that event's pairings. List-only
events set `has_pairings` false, leave `archetypes` empty, and include a
`pairing_note`. Pairings are never invented. `analyze` also writes
`analytics/out/appearances.json`, a compact index of those stored results
grouped by archetype. Missing standings, records, and player counts stay null.

## Phase 4: daily meta update

`.github/workflows/update_meta.yml` runs daily (18:30 UTC, after the cache's ~17:00
UTC refresh) and on manual `workflow_dispatch`. It seeds cards, ingests the trailing
120-day window (so `last_60d` has a prior window for the trend; never `--full-history`),
scrapes events newer than the cache, runs `classify` and
`analyze`, and refreshes `last_7d.json`, `last_14d.json`, `last_30d.json` and
`last_60d.json` (each with its `min_players_blocks` and source splits) plus
`unclassified_report.json` and tournament pages.
Only `analytics/out/` is committed to the default branch. The SQLite file, Scryfall
dump and cache JSON stay on the runner, and a check fails the job if anything outside
`analytics/out/` changed. Runs that change only `generated_at` are discarded, and the
commit is pushed with the default `GITHUB_TOKEN` and `[skip ci]`, so it does not
retrigger workflows. After `analyze`, `ontheplay check-freshness` fails the job
when the rebuilt newest event date is older than the committed analytics, so a
missing scrape cache cannot publish a rebuild that drops later events. If the
stored newest event is older than the committed analytics, the job reloads those
later events from the committed tournament pages before classify. The scrape
step reads the `TOPDECK_API_KEY` repository secret; if it is missing, TopDeck is
skipped and the job still publishes. No paid services are used. If the default
branch is protected, allow `github-actions[bot]` to push to it.

## TopDeck-only refresh

`.github/workflows/update_topdeck.yml` is a manual run that scrapes only TopDeck
and then rebuilds analytics. It does not scrape MTGO or Melee. Use it when you
want newer TopDeck events without waiting on the MTGO scrape.

It still seeds cards, ingests the same 120-day cache window as the daily job,
restores previously scraped events from the Actions cache, classifies, analyzes,
and commits `analytics/out/` the same way. `ontheplay scrape --sources topdeck`
loads those restored files as well as any new TopDeck events. The scrape step
reads the `TOPDECK_API_KEY` repository secret. If that secret is missing, or the
TopDeck scrape is skipped or blocked, the job fails and does not publish. After
`analyze`, `ontheplay check-freshness` also fails the job when the rebuilt newest
event date is older than the committed analytics.

To start it from the Actions page:

1. Open [https://github.com/jonancowitz/OnThePlay](https://github.com/jonancowitz/OnThePlay).
2. Click **Actions**.
3. In the left sidebar, click **Update TopDeck**.
4. Click **Run workflow**.
5. Leave the branch set to `main`.
6. Click the green **Run workflow** button.

## Weekly display names (Melee deck titles)

`.github/workflows/update_display_names.yml` runs weekly (Sunday 20:00 UTC) and on
dispatch, separately from `update_meta.yml`; if it fails the daily job still
publishes win rates. It re-runs the same pipeline (seed, 60-day ingest, classify)
and then `ontheplay display-names`, which fetches `https://melee.gg/Decklist/View/{id}`
for every Melee deck in the 60-day, all-events set (browser User-Agent; only the text
of `.decklist-title` is kept, never the HTML), and commits `analytics/names/` only:

- `melee_titles.json`: decklist id to title, pruned to the window so each week only
  fetches new decks.
- `display_names.json`: one entry per archetype slug with `display_label`,
  `label_source` (`melee` or `rule`), the current leader, vote candidates, a
  per-week `history`, parse counts and warnings.

How a title becomes a label:

1. A title is kept only if it has a color word plus at least one other word
   (`src/ontheplay/lexicon.py`). Color words are the ten guilds, five shards, five
   wedges, five monos (`Mono-Blue`, `Mono Blue`) and `Ruby` (= red). The other word can
   be anything, so a registered title like "Golgari Gardens" counts. Color-only titles
   ("Golgari") and titles with no color word are dropped, and a title whose only extra
   word is a `non`-negated family is dropped. A known family word still has to fit the
   cluster's cards: Wildfire is Cleansing Wildfire, Affinity is a hardcoded list of
   Pauper cards with "affinity for artifacts", Storm is a small card set, and Weenie
   only confirms the `white-weenie` rule. A `non` before a family word rejects the
   title in any cluster that plays that family.
2. The title must fit the cluster the rules already put the deck in. Colors named in
   the title must be played by the cluster (a color on at least 25% of its decks'
   non-hybrid mana symbols or lands); a missing color rejects, an extra cluster color
   only warns. A known family word's cards must be in at least half the cluster's decks.
3. Votes are counted only inside rule-assigned clusters; Unclassified decks are never
   named. The modal parsed title needs at least 3 decks and a clear lead, and must
   lead two consecutive weeks (ISO weeks, so a same-week rerun does not advance it)
   before it replaces the rule name as `display_label`. The rule name is only the fallback.
4. A failed fetch keeps that archetype's previous entry. Labels use the fixed 60-day
   all-events set, so they do not change with the UI's window or player floor.
5. A small set of slugs have hardcoded `display_label` values in
   `HARDCODED_DISPLAY_LABELS` (`src/ontheplay/display_names.py`) and the matching
   frontend map. Those labels win over the weekly vote. `golgari-dread-return` is
   not in that set.

`archetype_rules.yaml` is never edited. `ontheplay lint-rules` uses the same
dictionary and fails when a hand-written rule name's color words disagree with its
`color_identity` or its family word has no anchor card among the rule's cards.

## GitHub Pages

`.github/workflows/pages.yml` builds the React dashboard and deploys it to
`https://jonancowitz.github.io/OnThePlay/`. The job copies committed analytics
into `frontend/public/data`, builds with Vite base `/OnThePlay/`, and publishes
the static `frontend/dist` output. It does not scrape MTGO, Melee, or TopDeck.

The workflow runs on pushes to `main`, on pull requests (build only), on manual
dispatch, and after the daily meta, TopDeck, and display-name jobs finish. Those
jobs commit with `[skip ci]`, so Pages listens for their completion instead of
waiting for a second push.

One-time repo setting, if Pages is not already on: open
**Settings → Pages**, set **Source** to **GitHub Actions**, then merge this
workflow to `main` (or run **Deploy GitHub Pages** from the Actions tab).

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

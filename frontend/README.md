# OnThePlay frontend

Vite + React + TypeScript + Tailwind (v4), Recharts, TanStack Table. Static only: no backend, no auth, no paid APIs.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
npm run sync-data # copy ../analytics/out/last_*.json into public/data/
```

GitHub project Pages is served at `https://jonancowitz.github.io/OnThePlay/`. The Pages workflow sets `VITE_BASE=/OnThePlay/` so hashed assets and `public/data` resolve under that path. Local builds keep the default relative base (`./`).

## Data contract

The app reads `public/data/<file>.json` at runtime. All-source windows are `last_7d`, `last_14d`, `last_30d`, `last_60d`. MTGO and Paper use `last_<N>d_mtgo` and `last_<N>d_paper`. Each file has `format`, `preset`, `generated_at`, and a block of `window`, `tournaments`, `total_decks`, `unclassified_share`, `archetypes[]` (all events, top level) plus a sibling `large_events` object with the same fields limited to events with at least 64 players, and a `min_players_blocks` object keyed by `"16"`, `"32"`, `"64"`, `"128"`, `"256"`, each with the same fields (shape in `src/types.ts`). `large_events` is an alias of the `"64"` block.

**`public/data/` is the analytics pipeline's output**, copied from `analytics/out/` (`npm run sync-data`). There are no placeholder or generated fixtures any more; the frontend never writes served data. Re-run `sync-data` (and commit) after the pipeline refreshes `analytics/out/`.

Conventions the UI relies on:

- `win_rate` excludes draws (`wins / (wins + losses)`); `n` includes draws. CIs are 95% Wilson.
- `matchups` is keyed by opponent archetype id. A self-keyed entry (mirror) is rendered as a marked, excluded cell and may be omitted.
- Matchup and flex-slot cells with `n < 15` are hatched/muted (`MIN_N` in `src/lib.ts`).
- Flex-slot cells are green when that copy count's win rate is above the deck win rate, and red when it is below. Color strength follows the size of the gap (`flexImpactColor` in `src/lib.ts`). Cells with no win-rate comparison stay uncolored.
- `card_census` on each window block lists nonbasic cards in at least 5% of stored lists, with play rate, prior-window play rate, average copies, and which archetypes play the card.
- `high_impact` on each window block lists package-checked cards whose otherwise-same lists win more with the card than without it.
- Rates can be `null` when a cell has no decisive games (`win_rate`, `ci_low`, `ci_high`, and `ev` / `matchup_stdev` on thin archetypes). The UI shows an en dash, treats the cell as low-sample, and leaves such archetypes off the scatter.
- `matchups` may reference archetype ids that are not in the current block; those columns are simply not drawn.
- `representative_list` is a real played 75 (`mainboard`, `sideboard`) with provenance: `player` and `event` (`name`, `date`, `source`, `uri`). Price estimates use this centroid list. `image_uri` is used as a plain `<img src>` for hover previews (`cards.scryfall.io`).
- The drill-down Representative 75 section shows the 75s of the three best stored finishes in the current window, source, and event-size filters. Ranking uses published standings only: a better standing first, then the larger event, then the more recent date. Incomplete lists stay in. A finish with no published list is labeled and never filled in. The page reads those finishes from `appearances.json` and the matching `events/<id>.json` files so the section follows the same stored results as Recent results.
- Extra pipeline fields (`deck_count`, `mirror_matches`, `decks` on flex copies, `tournaments_with_pairings`, ...) are accepted and ignored.

## Filters

- Time window (Last 7 / 14 / 30 / 60 Days) chooses the file. Event Size is its own control, a minimum-players threshold in powers of two: `All`, `16+`, `32+`, `64+`, `128+`, `256+`. `All` renders the file's top-level `archetypes`; `N+` renders the block for that threshold from the same file, so changing the window changes the N+ data too. Blocks are looked up in `min_players_blocks["<N>"]`; for 64, `large_events` is used as a fallback if `min_players_blocks["64"]` is absent. A missing block, or one with no archetypes, shows an empty state. Unknown values in the URL (for example the old `window=post_ban`) fall back to Last 30 Days; `size=64plus` still works.
- Source (All / MTGO / Paper) chooses the matching file (`dataFileFor()` in `src/lib.ts`). Paper is Melee + TopDeck + CardsRealm. Time window, event size and source combine.
- Filters live in the URL hash query (`#/?window=last_60d&size=all&source=all`), so views are shareable. Changing the page path scrolls back to the top.

## Routes (hash router, so it works on static hosting)

- `#/` overview: meta share vs win rate scatter (95% CI bars, quadrants; names labeled where they fit without covering the chart) and the sortable tier table. The y-axis defaults to just above the highest confidence-interval stem, and Y-axis zoom can change the low and high ends. The table shows meta share with trend versus the prior window, tier, win rate, field-weighted EV, top-8 conversion, bad matchups, matchup flatness, sample size, deck count, and estimated representative-75 price. Every column is visible by default. The Columns menu can hide the unlocked columns, and that choice is stored in the URL. Default sort is tier, T1 first. A small break under each group names that group in the active sort, with an upward cue: each tier; 5% win-rate and EV bands, with a labeled 50% line; 2% meta-share bands; 10% conversion bands; each bad-matchup count; 2% flatness bands, with a labeled 10% line; 500-game and 100-deck bands; $25 or 25 tix price bands; and archetype first letter. Archetypes with n < 100 are hidden by default (checkbox), which keeps thin samples out of the EV ranking. Below the table, Format staples lists cards in at least 15% of stored lists in this window and, when the prior window is present, in that prior window too. Each staple shows a play-rate bar for the current window, a tick for the prior window, the current rate, list count, average copies, and a green or red point change. Click a card to see which decks play it. High-impact cards lists a card only when lists that are otherwise the same still win more with it than without it. Cards that travel together are scored as one package, and dual lands and ordinary cantrips are not credited on their own. Both sides need at least 40 games and 20 decks.
- `#/matchups` matchup matrix heatmap; shows the top 16 decks by meta share by default (selector for 8 / 12 / 24 / all).
- `#/archetype/:id` drill-down: top metrics include expected conversion, the same top-8 conversion shown on the overview tier table. A missing rate shows an en dash. Also best/worst matchups, representative 75s of the three best stored finishes with card hover, mainboard and sideboard flex-slot tables colored against the deck win rate, with the same card-image hover on each name (combined blast rows preview both prints), sideboard cards against this deck grouped by color, "Buy this 75" placeholder (`BUY_URL` in `src/lib.ts`). The bad-matchup card counts only opponents in the current window's top 10 by deck count. Best and worst charts list the top 5 and bottom 5 matchups with `n >= 15`, including decks outside that top 10. Event flags mark tournaments where this deck's best or worst matchup group (the same top 5 / bottom 5 as the charts) was over-represented: the deck needs at least 15 stored non-mirror games at that event, the event must have stored pairings, and the 95% Wilson lower bound for the share of those games against the group must sit above that group's share of classified decks at the event. Matchups the event did not store are not invented. Under each flagged event, lists of this deck are linked only when a stored standing is top 8 or better, which is above the deck's expected top-8 conversion. Those linked rows show the same red or green flag as the event. Missing standings are left out; finishes are never inferred. Sideboard cards against this deck lists opponent registered sideboard cards from paired matches, grouped by color and ranked by how much the opponent win rate with that card beats the same opponent deck's win rate without it. A card is left out unless both the with-card and without-card sides have `n >= 15`. Recent results sits below that section and lists every stored appearance of that deck from `appearances.json`, filtered by the page time window and source, plus tournament size (player count) and deck placement (standing). Missing standings, records, or player counts are labeled and never inferred. When an event is already flagged because this deck's best or worst matchups were over-represented, that event's Recent results rows show a flag: red for best matchups, green for worst matchups, and both flags when both groups apply. The flag uses the same pairing rule as the event-flag section, including events with no published standing, and does not require a conversion comparison. Hover, keyboard focus, or a tap shows the flag explanation. Conversion only gates the deck links under a flagged event.
- `#/events` tournament list for the current filters. On a narrow screen the same events are cards; on a wide screen they stay a table. `#/event/:id` shows every player's 75 with deck type first, then the win-loss record under it, and the pilot on the right. Standing is kept when the event published it. When stored pairings form a single-elimination tree, that bracket is drawn from those rows only. Swiss rounds are not drawn as a tree. The event matchup matrix sits at the bottom of the page when pairings exist.

Each page has an **On this page** sidebar on a wide screen. It sits on the left, stays in view while the page scrolls, and lists the page sections with even spacing. The current section is highlighted, and clicking a label jumps to that section. Below the desktop width, pages with more than one section show the same labels in an **On this page** menu.

**Display names.** `public/data/display_names.json` is a copy of `analytics/names/display_names.json` (the weekly Melee deck-title vote, keyed by archetype slug, copied by `npm run sync-data`). When a slug has a non-empty `display_label` it replaces the rule name everywhere (scatter, tier table, matrix, drill-down, exports); otherwise the rule name from the window file is kept. The labels come from one fixed 60-day, all-events vote, so a deck's name never changes with the time window or event size. A hardcoded map in `src/displayNames.ts` then overrides a settled set of slugs. The drill-down notes the underlying rule name when the label differs.

Scatter and matrix have an "Export PNG" button (html-to-image, rendered client-side).

Tier is derived client-side from field-weighted EV: T1 >= 52%, T2 >= 50%, T3 >= 47%, otherwise T4.

The UI is dark-only for now.

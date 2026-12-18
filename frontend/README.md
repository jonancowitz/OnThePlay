# OnThePlay frontend

Vite + React + TypeScript + Tailwind (v4), Recharts, TanStack Table. Static only: no backend, no auth, no paid APIs.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
npm run fixtures # regenerate the placeholder JSON in public/data/
```

## Data contract

The app reads `public/data/<preset>.json` at runtime (`last_7d`, `last_14d`, `last_30d`, `last_60d`, `large_events_64plus`). Each file has `format`, `preset`, `generated_at` and an `archetypes[]` array (shape in `src/types.ts`).

**The JSON checked in here is fixture data** produced by `scripts/generate-fixtures.mjs` (seeded, deterministic). It stands in until the analytics pipeline writes real files to the same paths; replacing the files requires no frontend change.

Conventions the UI relies on:

- `win_rate` excludes draws (`wins / (wins + losses)`); `n` includes draws. CIs are 95% Wilson.
- `matchups` is keyed by opponent archetype id. A self-keyed entry (mirror) is rendered as a marked, excluded cell and may be omitted.
- Matchup and flex-slot cells with `n < 15` are hatched/muted (`MIN_N` in `src/lib.ts`).
- `image_uri` is used as a plain `<img src>` for hover previews. Fixtures use Scryfall's free `cards/named?format=image` redirect; real data can use `cards.scryfall.io` URLs.

## Filters

- Time window (Last 7 / 14 / 30 / 60 Days) chooses the preset file. Event size is its own control: `All` uses the window file, `64+` uses `large_events_64plus.json`. The window buttons stay enabled with 64+, but until the pipeline emits per-window 64+ files (extend `presetFor()` in `src/lib.ts`) that dataset is a single file, so the window does not change it and the bar says so. Unknown values in the URL (for example the old `window=post_ban`) fall back to Last 30 Days.
- **Source (All / MTGO / Paper) is a client-side no-op for now**: the JSON is not split by source, so every selection shows the same data and the bar says so. When the pipeline emits per-source files, extend `presetFor()` in `src/lib.ts`.
- Filters live in the URL hash query (`#/?window=last_60d&size=all&source=all`), so views are shareable.

## Routes (hash router, so it works on static hosting)

- `#/` overview: meta share vs win rate scatter (95% CI bars, quadrants) and the sortable tier/EV table.
- `#/matchups` matchup matrix heatmap.
- `#/archetype/:id` drill-down: best/worst matchups, representative 75 with card hover, flex-slot table, "Buy this 75" placeholder (`BUY_URL` in `src/lib.ts`).

Scatter and matrix have an "Export PNG" button (html-to-image, rendered client-side).

Tier is derived client-side from field-weighted EV: T1 >= 52%, T2 >= 50%, T3 >= 47%, otherwise T4.

The UI is dark-only for now.

# QA checklist — Percentile map (rating distribution by age)

Change under test:

- New public page `/public/players/percentile-map`: a fan chart where **x = age**,
  **y = rating**, with 6 shaded percentile bands (p5/p10/p25/p50/p75/p90/p95) and an
  emphasized p50 median line. Filters: rating type (DWZ default / FIDE Std / Rapid /
  Blitz), state (Bundesland), sex (all / M / F). JSON export + print buttons.
- Data computed on demand with `percentile_cont` over `RankingEntry`
  (`src/lib/rankings/percentile-map-query.ts`); the `MIN_COHORT_SIZE` (30) gate +
  age derivation live in the pure `percentile-map.ts`. No migration.
- New rate-limited JSON route `/api/public/players/percentile-map.json`.
- Nav entry `percentileMap` added to both dashboard and public navbars.
- New i18n namespace `percentileMap` (+ `nav.percentileMap`) across all 31 locales.

Automated coverage:

- Pure unit — `src/lib/rankings/__tests__/percentile-map.test.ts` (gate boundary
  29/30/31, age math, ascending sort, band tuples, degenerate ties, gaps).
- Validation — `src/lib/validations/__tests__/percentile-map-query.test.ts`.
- DB integration — `src/lib/rankings/__tests__/percentile-map-query.integration.test.ts`
  (`RUN_INTEGRATION=1`; hand-computed p50, sub-30 drop, active/null exclusion,
  sex/state narrowing, FIDE column, referenceYear→age). 6/6 passing on local PG.
- Nav — `src/components/nav/__tests__/navbar-integration.test.ts` (both navbars +
  en/de key) and `nav-links.test.ts` (parity, no dupes, leading slash).
- i18n parity — `src/i18n/__tests__/translations.test.ts` (all 31 locales,
  placeholder parity for the ICU plurals).
- Palette — dataviz `validate_palette.js --ordinal --mode light --surface #f5f1e6`:
  blue ordinal ramp `#6da7ec / #3987e5 / #1c5cab` + median `#0d366b`, ALL PASS
  (lightest step 2.22:1 vs the public cream surface).

## Matrix (role × viewport × locale)

The page is public (no auth branch), so every role sees the same surface; the
role axis collapses to anonymous. Verify at 375 / 768 / 1280 px.

### Anonymous (representative of all roles)

- [ ] `/public/players/percentile-map` (default DWZ): fan renders, median line reads
      sensibly, bands nest symmetrically, a11y table mirrors the chart — DE + EN, ×3 viewports
- [ ] `?type=FIDE_STANDARD` / `FIDE_RAPID` / `FIDE_BLITZ`: axis rescales; thinner pools
      may hide more ages (dropped notice appears)
- [ ] `?sex=F`: cohorts shrink; dropped-cohort notice appears; still renders
- [ ] `?state=Bremen&sex=F`: likely empty → `emptyState` copy shown, no chart, no crash
- [ ] Invalid param (`?type=ELO`): page returns a real 404 (via `generateMetadata`)
- [ ] JSON export button → `/api/public/players/percentile-map.json?...` returns the
      same filtered rows; malformed params → 400; rapid repeat → 429
- [ ] Print view: filter bar + buttons hidden (`print:hidden`), chart + table remain
- [ ] Nav: "Percentile map" link present and active in both dashboard and public navbars

## Heuristic sweep

- [ ] Mobile 375 px: chart width measured (no ResponsiveContainer -1×-1 warning);
      table scrolls horizontally rather than overflowing the page
- [ ] `motion-reduce`: chart has no animation (`isAnimationActive={false}`)
- [ ] Empty state, dropped-cohort notice, and source note all localized (no raw keys)
- [ ] `focus-visible` on the filter selects; keyboard reachable
- [ ] RTL (`ar`) + CJK (`zh`): labels render; axis/legend not clipped

## a11y automation

- [ ] `@axe-core/playwright`: zero WCAG 2 A/AA violations at 375/768/1280
- [ ] Band identity never color-alone: legend names each percentile range, tooltip
      lists all 7 values, table mirrors — confirmed manually
- [ ] Median line + darkest band contrast ≥ 3:1 vs cream surface (validator PASS)

## Screenshots

- [ ] 375 / 768 / 1280 px, DE + EN, captured into `test-results/qa-percentile-map/`

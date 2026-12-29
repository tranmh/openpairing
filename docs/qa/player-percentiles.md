# QA checklist — player percentiles (badge, chart, directory column, talent finder)

Change under test (see `docs/plans/player-percentiles-over-time.md`):

- Public player profile: "Top X % der U16" badge in the identity strip (links to the bracket's ranking list) + one multi-line Jahrgang-percentile development chart (Recharts, up to 4 series, accessible table fallback).
- Ranking directory: new "Perzentil" column (active rating type, "Top X %", "—" when NULL, header hint) + `dwzPercentile`/`fideStdPercentile`/`fideRapidPercentile`/`fideBlitzPercentile` in `rankings.json`.
- New talent finder `/public/players/talents` + `/api/public/players/talents.json`: youth players ordered by 12-month percentile gain, filters type/bracket/state/sex, page size 50, deep-offset cap, honest empty state while history is short.

Automated coverage: unit suites (`percentile.test.ts`, `percentile-series.test.ts`, `talent-query.test.ts`, `validations/talent-query.test.ts`), integration suites (exact cume_dist + tie semantics, monthly gate, changed-only writes, backfill idempotency, TS↔SQL bracket-ladder agreement — all green against a migrated Postgres 16), e2e API specs `e2e/tests/api/rankings/rankings.spec.ts` + `e2e/tests/api/talents/talents.spec.ts`, i18n key-parity vitest (31 locales).

Chart palette: `#2f8f4e / #4577b8 / #c9661c / #9a5fb5` validated with the dataviz six-checks script against the public cream surface `#f5f1e6` (lightness band, chroma floor, CVD ΔE ≥ 12, contrast ≥ 3:1 — all PASS). Identity never color-alone (legend + tooltip + table).

Prerequisite for manual cells: `npx prisma migrate deploy`, one `POST /api/admin/percentiles/backfill`, one `POST /api/admin/rankings/refresh`.

## Matrix (role × page × viewport × locale)

All three surfaces are public (anonymous); role cells collapse to anonymous unless noted. Viewports 375/768/1280; locales DE + EN spot-checked, plus RTL (`ar`) and CJK (`zh`) visual cells.

### Player profile (`/public/players/<key>` for a youth with snapshots)

- [ ] Badge renders "Top X % der U16" (DE) / "Top X% of U16" (EN), links to the bracket ranking list — 375/768/1280
- [ ] Badge absent for inactive players and players without a percentile (no empty chip)
- [ ] Percentile chart: ≥2 points → chart + legend + table; single point → card hidden entirely
- [ ] Chart caption names the Jahrgang ("Im Vergleich zum Jahrgang 2010")
- [ ] Table fallback mirrors chart values; screen reader announces title (`aria-label`)
- [ ] ar (RTL): identity strip chips + chart card layout do not overflow
- [ ] zh: strings render, no clipped labels

### Ranking directory (`/public/players/rankings`, `/public/players/rankings/u16`)

- [ ] "Perzentil" column shows "Top X %" for players with values, "—" otherwise; header tooltip explains per-row cohorts
- [ ] Column values may be non-monotonic down the list (expected — per-row cohorts); hint copy covers it
- [ ] Mobile 375: table scrolls horizontally inside its container, no page overflow
- [ ] `rankings.json` export includes the four percentile fields

### Talent finder (`/public/players/talents`)

- [ ] Empty state before 12 months of history: honest copy, no bare "0 results"
- [ ] With data: Δ12m column colored ±, deltas non-increasing, percentile column matches profile badge value
- [ ] Filters navigate (type/bracket/state/sex); S-brackets absent from the bracket select
- [ ] Pagination + capped notice behave as on the rankings page
- [ ] JSON export button targets `talents.json` with active filters
- [ ] 404 (real status via metadata) on invalid query params
- [ ] ar (RTL) + zh spot check; 375/768/1280 screenshots

### a11y

- [ ] axe: zero WCAG 2 A/AA violations on profile (with chart), rankings (with column), talents
- [ ] Chart identity not color-alone (legend + table present); badge contrast ≥ 4.5:1 (bg-tag standard styles)
- [ ] Keyboard: badge link, header tooltips (title attributes), filter controls reachable

### Heuristic sweep

- [ ] `loading.tsx`/`error.tsx` coverage on the talents route follows the rankings route's pattern
- [ ] No hardcoded strings outside `t()` on the three surfaces
- [ ] Jan-1 rollover note present in percentile hint copy (badge + column)

# Player Percentiles Over Time (Talent Detection)

## Context

The ranking directory shows absolute ratings and ranks. For talent detection, absolute numbers mislead: a 1600 DWZ is unremarkable for an adult but exceptional for a 12-year-old. This feature adds a **percentile within the player's age cohort** per rating type (DWZ, FIDE std/rapid/blitz), tracked **over time** (last 1–3 years as data accrues), so a rising line reveals an emerging talent even before the absolute rating is impressive.

Decisions: cohort = age bracket over the whole imported DB (adults → all players); all four rating types; four surfaces (profile chart, profile badge, directory column, talent-finder view); the historical line compares against **birth-year peers** (constant cohort → the line purely shows development).

**Data reality**: historical data exists only in `RatingHistorySnapshot` (shipped 2026-07-01) — percentile history reaches back only that far and fills up going forward. A backfill reconstructs whatever is there.

## Semantics (two numbers, clearly labeled)

The badge ("Top 3% of U16") and the development chart use mathematically different cohorts — they are deliberately NOT forced into one number:

1. **Current percentile** (badge, directory column): percentile within the player's **narrowest current bracket** (U8…U25 via DSB rule `birthYear ≥ refYear−(N−1)`; else S65 if age ≥ 65, S50 if ≥ 50; else ALL active players). Stored on `RankingEntry`, rebuilt with every ranking refresh. Active players only; inactive → NULL.
2. **Historical percentile** (chart, talent finder): percentile within the **exact birth year (Jahrgang)** — the only cohort immutable at compute time, so stored points never go stale as the player ages across brackets. Uniform for all ages. Chart caption: "vs. Jahrgang 2010".
3. Convention: `100 × cume_dist` (share of cohort with rating ≤ mine), 1 decimal, `Float` in [0,100]. Badge copy: "Top {max(1, ceil(100−p))} %" (never "Top 0%"). **Min cohort size 30** — below it store NULL/skip (prevents bogus "Top 1%" in tiny cohorts). Badge shows whenever a value exists.
4. Talent finder v1 sorts by the **12-month** birth-year-percentile delta (materialized + indexed). Longer development (24/36 m) is visible on the profile chart. Extra sortable windows would cost 4 columns + 4 indexes each on the rebuild hot path — **deliberate v1 cut**.

## Storage

- `RankingEntry`: + 8 nullable `Float` columns (`dwzPercentile`, `fideStdPercentile`, `fideRapidPercentile`, `fideBlitzPercentile`, `dwzPercentileDelta12m`, `fideStdPercentileDelta12m`, `fideRapidPercentileDelta12m`, `fideBlitzPercentileDelta12m`) + 4 `(active, <delta> DESC)` indexes for the talent finder sort.
- New `PercentileSnapshot` table: `(type, subjectKey, birthYear, percentile, cohortSize, observedAt)`, unique `(type, subjectKey, observedAt)` — same subject convention as `RatingHistorySnapshot` (pkz for DWZ, fideId for FIDE_*). Change-log semantics: monthly grid, changed-only writes (1-decimal rounding is the epsilon).
- No changes to `RatingListEntry` (import hot path — no new indexes).

Migration impact: all existing data survives; 8 nullable no-default columns (metadata-only ALTER), 1 new table, 4 CREATE INDEX on the ~826k-row `RankingEntry` (seconds each; never concurrent with imports). Rebuild inserts into 12 instead of 8 indexes (~70 s → ~100 s expected, ceiling 10 min). Rollback: forward-fix (drop columns/table).

## Computation (set-based in Postgres — RAM-constrained server)

1. **Current percentiles + 12 m deltas** — inside `REBUILD_SQL` (`src/lib/rankings/refresh-rankings.ts`) via a cumulative-histogram: unpivot `combined` to (person, type, rating); `GROUP BY type, birthYear, rating` histogram; join against a `VALUES` bracket list (11 brackets + ALL); running `sum() OVER (PARTITION BY bracket, type ORDER BY rating)` gives `count ≤ rating` and cohort totals; the final SELECT picks each person's narrowest bracket with a CASE ladder (mirrored by the pure TS `narrowestBracket()` so tests pin SQL and TS to each other) and emits `round(100*le/n, 1)` when `n ≥ 30`. Deltas join the latest and the ≥-12-months-old `PercentileSnapshot` per subject (`DISTINCT ON` walks the unique index); NULL when either endpoint is missing (built-in min-data-span guard).
2. **Ongoing capture** — `src/lib/rating-lists/capture-percentile-snapshots.ts`, sibling of `capture-rating-history.ts` (raw `pg`, single INSERT…SELECT, best-effort). Called from `dwz-zip-import.ts` / `fide-sync.ts` right after `captureRatingHistory`. Monthly grid gate (skip if this type already has a snapshot in the observedAt month); `cume_dist() OVER (PARTITION BY birth_year ORDER BY rating)`; changed-only vs the latest snapshot per subject; `n ≥ 30`.
3. **Backfill** — `src/lib/rankings/backfill-percentile-snapshots.ts` reconstructs history from `RatingHistorySnapshot`: per (type, month with snapshots, chronological) one INSERT…SELECT — as-of rating per subject, birthYear joined from the current `RankingEntry` (static per person; subjects no longer in the directory are skipped). Idempotent + resumable. Exposed via `POST /api/admin/percentiles/backfill` (JobRun kind `PERCENTILE_BACKFILL`) and a startup catch-up (`percentile-startup.ts`, fires only when `PercentileSnapshot` is empty while `RatingHistorySnapshot` isn't).

## Surfaces

- **Profile**: `percentile-history-card.tsx` — ONE Recharts card, up to 4 lines (percentiles share the 0–100 scale), Jahrgang caption, accessible table fallback; `percentile-badge.tsx` — "Top X % der U16" chip from the stored current percentile of the primary rating type.
- **Directory**: "Perzentil" column in `ranking-table.tsx` (active type's stored value, "—" when NULL, help hint: per-row cohorts → non-monotonic down the list); field added to `rankings.json`.
- **Talent finder**: `/public/players/talents` + `/api/public/players/talents.json` — active youth players ordered by Δ12 m percentile (materialized columns), filters type/bracket/state/sex, page size 50, deep-offset cap + `capped` flag, honest empty state while history is short.

## Risks

- History depth: snapshots exist only since 2026-07-01 — chart/talent finder start sparse; Δ12 m needs ≥ 12 months of snapshots → talent finder is empty-ish the first year (empty state says so).
- Snapshot growth: monthly grid + changed-only should cap at low-hundreds-of-k rows/year; fall back to a quarterly grid if wrong.
- Jan-1 rollover flips badge cohorts (U15→U16) at the first rebuild of the year — expected; explained in the help hint. The chart is immune (birth-year cohort).
- Rating floors / provisional DWZ compress cohort tails — cosmetic.

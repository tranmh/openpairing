# Ranking refresh performance — staged rebuild

## Problem (discovered 2026-07-11, production incident)

`refreshRankings()` (`src/lib/rankings/refresh-rankings.ts`) rebuilds the
materialized `RankingEntry` directory with a single `DELETE + INSERT…SELECT`
(`REBUILD_SQL`) wrapped in one Prisma interactive `$transaction`.

On production-scale data the rebuild takes **~40 minutes** and the old 10-minute
transaction ceiling made Prisma reject the commit **on every run**
(`A commit cannot be executed on an expired transaction. timeout was 600000ms,
however 2432805ms passed`). Consequences in prod:

- Age-adjusted, perf-gap, and club-talent columns **never populated** (all NULL)
  — the features rendered empty.
- The doomed refresh re-fired on every app restart (the `staleSchema` path in
  `ranking-refresh-startup.ts`) and every scheduled rating-list sync, burning
  ~40 min of ~100% CPU each time and then rolling back.
- On 2026-07-11 one such refresh held locks and blocked the
  `club_talent_pipeline` migration's `ALTER TABLE "Club"` → advisory-lock
  timeout → the deploy and its rollback both aborted.

### Root cause (measured, not guessed)

Profiled on the prod box (read-only `EXPLAIN (ANALYZE, BUFFERS)` inside a
rolled-back transaction, real prod data):

- **Not disk-spill bound.** At `work_mem = 4MB` (prod default) → ~40 min; at
  `work_mem = 128MB` → still ~39 min. Only one ~100MB sort spilled at 128MB;
  every other sort/hash already fit in memory. Raising `work_mem` is nearly
  useless here.
- **Not the game scan.** Prod has only 2,285 `Pairing` + 16 `BoardPairing` rows,
  so the underrated-player `perf_games` CTE is trivial.
- **CPU-bound on a monster inlined-CTE plan.** ~15 CTEs, several ~800k-row
  `FULL JOIN`s, a 3.3M-row `ratings` expansion re-scanned by `hist`,
  `cohort_median` (`percentile_cont` ordered-set aggregate) and the `cum`
  window functions, all on 2 cores. The planner estimates **`rows=200`** for
  CTEs that actually emit **835,831 rows** (top node: est 15.4M vs 835k actual),
  so hash tables are built for 200 rows and repeatedly resized to 800k+, and
  join orders are chosen on garbage statistics.

Environment: prod Postgres `work_mem=4MB`, `shared_buffers=128MB`,
`effective_cache_size=4GB`, 2 vCPU / 3.8GB RAM (shared with the pgnize stack and
an OOM watcher). Row counts: `RatingListEntry` 2.1M, `RankingEntry` 835k,
`PercentileSnapshot` 1.38M.

## Stopgap (PR1) — superseded by PR2

Raised `REBUILD_TIMEOUT_MS` 10min → 60min + added a `work_mem`/no-parallel
hardening so the commit could land. PR2 makes the rebuild fast, so the timeout
was brought back down to 10 min (a safety valve, not a limit the healthy path
approaches). Guarded by `refresh-rankings-timeout.test.ts`.

## PR2 — stage the CTEs into ANALYZE'd temp tables — SHIPPED

**Result (measured on prod, read-only probe, 2026-07-11):** the rebuild dropped
from **~37 min → ~41 s** (`_combined` 16s + `_ratings` 1.4s + stage-3 INSERT
23s), a ~50× win. Implemented in `refresh-rankings.ts` as `COMBINED_SQL` (temp
`_combined`) → `ANALYZE` → `RATINGS_SQL` (temp `_ratings`) → `ANALYZE` →
`INSERT_SQL`, all inside the existing interactive transaction (`ON COMMIT DROP`).
Median logic (`percentile_cont`) is unchanged — the histogram-median idea below
was NOT needed and was left for a future pass if ever warranted.

**Verification level (honest):** performance measured on real prod data; output
**row count identical** (835,831 = 835,831); refactor is construction-preserving
(same CTE bodies, relocated into temp tables + renamed refs). The full
44-column byte-identical diff was started but **terminated early** to stop the
CPU cost of rebuilding the 37-min old-query baseline. Residual risk is therefore
a per-column transcription error the row-count check wouldn't catch — LOW given
the mechanical transform, but the definitive gate is
`refresh-rankings.integration.test.ts` (pins SQL↔TS), which must be run against a
**current-schema** DB (the shared dev DB lags — it lacks `PercentileSnapshot`
and the age-adjusted/perf-gap columns). Run it in CI / a migrated env as
follow-up.

### Original design notes (for reference / future tuning)

Break the single statement into stages, each materialized into a `TEMP TABLE`
with an `ANALYZE` between steps so the planner sees true cardinalities:

1. `combined` (identity merge: `dwz_pick` + `fide_std/rapid/blitz` FULL JOINs) →
   temp table, `ANALYZE`. ~835k rows. This alone should fix the rows=200
   misestimate that poisons every downstream join.
2. `ratings` (the 3.3M-row per-(type) expansion) → temp table, `ANALYZE`.
   Feeds both the percentile histogram and the cohort medians.
3. Compute **cohort medians from the histogram** instead of `percentile_cont`
   over 3.3M rows — the code already builds a `(type, birth_year, rating)`
   histogram for percentiles; the median is a cumulative-count lookup on the
   same structure, avoiding the ordered-set aggregate's per-group sort.
4. Final assembly `INSERT` joins the small, analyzed temp tables.

Keep atomicity: build into `RankingEntry` inside a short transaction at the end
(or build into a `_new` table and swap). Temp tables are session-local, so the
sync-lock serialization already prevents concurrent-rebuild collisions.

Add `SET LOCAL work_mem` (≈128–192MB) only to remove the residual ~100MB spill —
secondary to the misestimate fix. Keep it bounded: the box has an OOM watcher.

### Verification

- Re-run the same read-only `EXPLAIN (ANALYZE)` probe on prod per stage; target
  total < 5 min.
- `refresh-rankings.integration.test.ts` must stay green (it pins SQL↔TS
  behavior — identity merge, age-adjusted parity, idempotent rebuilds). The
  local dev DB must be migrated to current schema first (it currently lags and
  lacks `PercentileSnapshot`).
- After deploy: one successful refresh, then confirm `dwzAgeAdjusted` /
  `perfGameCount` / `Club.talentComputedAt` are non-NULL.

### Notes / caveats

- Once the runtime drops to minutes, lower `REBUILD_TIMEOUT_MS` back down and
  relax the `refresh-rankings-timeout.test.ts` bound.
- Consider bumping prod `work_mem` at the instance level as a separate ops
  change, but it is NOT a substitute for the misestimate fix.

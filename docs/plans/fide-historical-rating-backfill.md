# FIDE historical rating backfill

Import FIDE's archived monthly rating lists (standard / rapid / blitz) into
`RatingHistorySnapshot`, so player rating charts, percentiles, and milestones
reach back to 2012 instead of starting at the deployment date of the ongoing
FIDE sync.

## Source

FIDE publishes every monthly list since **August 2012** as a dated archive
file (probed 2026-08-05; `jun12`/`jul12` and earlier return 404, `aug12`
onwards return 200 for all three types):

```
https://ratings.fide.com/download/{standard|rapid|blitz}_{mon}{yy}frl_xml.zip
e.g. https://ratings.fide.com/download/standard_jan15frl_xml.zip
```

The zipped XML is byte-compatible with the current-month files the existing
sync consumes (`<playerslist period="YYYY-MM">` with `<player>` children), so
the existing streaming parser (`fide-parser.ts`) handles them unchanged.
Sizes range ~5–25 MB zipped per file; ~165 months × 3 types ≈ 500 downloads.

TXT-only archives exist a few months further back (`jan13` TXT vs `aug12`
XML both exist; in practice both formats start 2012/2013). We only consume
the XML variant — no second parser needed.

## Why not the existing sync path

`syncFideRatingList` enforces **one live `RatingList` per type** — it ends
with `deleteMany({ where: { type, id: { not: current } } })`. Running a 2015
archive through it would replace the current list that tournaments rate
against. The whole point of the backfill is the *history*, not the live list,
so the backfill writes **directly into `RatingHistorySnapshot`** and never
creates `RatingList`/`RatingListEntry` rows. Nothing in the UI list dropdown
changes; only the time-series surfaces (rating charts, percentiles,
milestones) gain depth. This mirrors the Portal64 legacy DWZ import
(`scripts/import-portal64-dump.ts` "flatten" step), which also feeds
`RatingHistorySnapshot` directly.

## Why `captureRatingHistory` can't be reused

The live capture compares candidates against each subject's **newest**
snapshot ("latest" CTE) — correct for forward-only ingestion. A backfill
inserts months *older* than existing live snapshots, so comparing a 2015 list
against a 2026 snapshot would misclassify almost every row. The backfill uses
its own changed-only INSERT…SELECT that compares against the subject's newest
snapshot **strictly before the month being imported** (`"observedAt" < $month`).
Processing months oldest→newest makes that predecessor the previous archive
month, so the change-log chain stays internally consistent. Pre-existing
*newer* live snapshots are untouched; at the seam the first live snapshot may
repeat the last backfilled value, which is redundant but harmless (charts
render a flat step).

## Design

New module `src/lib/rating-lists/backfill-fide-history.ts` plus URL helpers
in `src/lib/rating-lists/fide-archive.ts`, driven by a one-shot script
`scripts/backfill-fide-history.ts` (same operational model as the Portal64
import: run manually, idempotent, resumable).

Per `(type, month)`, oldest month first:

1. **Skip check** — `SELECT 1 FROM "RatingHistorySnapshot" WHERE type = $1
   AND "observedAt" = $month LIMIT 1`. `observedAt` is deterministic (first
   of month, UTC — same normalization as `parseValidityPeriodToDate`), so a
   month that already holds rows (from a previous backfill run *or* the live
   capture) is skipped without downloading. Restarting an interrupted run is
   therefore free. (A month whose import genuinely inserted 0 rows would be
   re-downloaded on a rerun; with real FIDE lists thousands of ratings change
   every month, so this stays theoretical.)
2. **Download** the archive zip via the existing `downloadWithRetry`
   (polite User-Agent, retry classification, `HTTPS_PROXY` support for the
   documented FIDE IP-block workaround). Refuse zips over
   `MAX_FIDE_UPLOAD_BYTES`. A politeness delay (default 2 s, flag-tunable)
   separates downloads — ~500 requests must not look like abuse.
3. **Extract + stream-parse** with the existing `extractFideXmlToDisk` →
   `parseFideXmlStreamFromDisk` pipeline (zip-bomb guard included; temp XML
   removed in `finally`). Peak heap stays O(batch), independent of list size
   — same rationale as the live sync on the 1 GB prod container.
4. **Load + changed-only insert, one transaction per month**:
   `BEGIN` → `CREATE TEMPORARY TABLE … ON COMMIT DROP` → single `COPY … FROM
   STDIN` fed batch-wise from the parser (backpressure-aware) → `ANALYZE`
   (temp table + snapshot table; stale planner stats caused a documented
   40-min nested-loop plan in the live capture) → one server-side
   `INSERT … SELECT … LEFT JOIN prev … WHERE prev.rating IS DISTINCT FROM
   candidate.rating ON CONFLICT ("type","subjectKey","observedAt") DO
   NOTHING` → `COMMIT`. A crash mid-month rolls back cleanly; the skip check
   makes the rerun resume at the failed month.
5. The file's declared `period` is sniffed and a **mismatch with the
   requested month logs a warning**; rows are always keyed by the requested
   month so the grid, skip check, and resume logic stay deterministic.

Subject identity: `fideId` (`SUBJECT_COLUMN` allowlist), `dwzIndex` = NULL —
identical to what the live FIDE capture writes.

### Concurrency / memory

The script wraps the whole run in `withRatingListSyncLock` (in-process FIFO +
cross-process DB lease), so it serializes against the app's live FIDE/DWZ
syncs exactly like the Portal64 import does. One month is in flight at a
time by construction.

### Scale estimate

First processed month inserts a baseline row per rated player (2012 standard
list ≈ 300k). Subsequent months insert changed-only (tens of thousands per
month). Expected total ≈ low tens of millions of rows across 14 years × 3
types — the same order the ongoing capture would accumulate over that span;
`RatingHistorySnapshot` and its `(type, subjectKey, observedAt)` unique index
are already designed for this access pattern.

### Derived tables

`PercentileSnapshot` and `MilestoneCrossing` are derived from the history
change-log. After extending history *underneath* existing rows, rebuild them
with the existing tools (this is exactly the scenario their `recompute` mode
was built for, per `backfill-percentile-snapshots.ts`):

- `backfillPercentileSnapshots(log, { recompute: true })`
- `backfillMilestoneCrossings(log)`

The script exposes this as `--rebuild-derived` (off by default so operators
can run the cheap part first and the expensive rebuild in a second window).

## Operations runbook

```bash
# Everything, all three types, Aug 2012 → last month (idempotent, resumable):
npx tsx scripts/backfill-fide-history.ts

# Scoped smoke run:
npx tsx scripts/backfill-fide-history.ts --types=FIDE_STANDARD --from=2024-01 --to=2024-03

# Show the planned (type, month) grid without touching network or DB:
npx tsx scripts/backfill-fide-history.ts --dry-run

# Afterwards, rebuild derived percentile/milestone data:
npx tsx scripts/backfill-fide-history.ts --rebuild-derived-only
```

Flags: `--types=A,B`, `--from=YYYY-MM`, `--to=YYYY-MM` (default: previous
calendar month), `--delay-ms=N`, `--batch-size=N`, `--dry-run`,
`--rebuild-derived` (run rebuild after the backfill),
`--rebuild-derived-only` (skip the backfill, only rebuild).
Env: `FIDE_ARCHIVE_BASE_URL` overrides `https://ratings.fide.com/download`
(mirror / the internal-endpoint workaround from docs/plans/fide-elo-import.md);
`HTTPS_PROXY` is honored by `downloadWithRetry` as elsewhere.

If FIDE blocks the server IP (see fide-elo-import.md), run the script from a
non-blocked machine pointed at the production `DATABASE_URL`, or via
`HTTPS_PROXY` — the writes are plain Postgres, no app server involved.

## Migration impact

**None.** No schema change, no Prisma migration. All writes go to the
existing `RatingHistorySnapshot` table through its existing unique index;
inserts are `ON CONFLICT DO NOTHING`, one short transaction per month, no
table locks beyond ordinary row inserts. Rollback of a backfill is
`DELETE FROM "RatingHistorySnapshot" WHERE "type" = ANY(fide types) AND
"observedAt" < <first live capture date>` followed by the derived-table
rebuild — the live capture's rows are disjoint by `observedAt`.

## Out of scope (follow-ups)

- Admin UI / API route to trigger the backfill (operator script only, like
  the Portal64 import).
- TXT-format archives pre-Aug-2012 (would need a second parser for a few
  extra months of data).
- Historical *federation/title* tracking — only `rating` per month is
  captured, matching what the ongoing capture stores.
- Tournament-type surfaces: not applicable — this feature never touches
  tournament setup, pairings, or rounds.

## Testing

- `fide-archive.test.ts` — pure unit tests for filename/URL construction and
  month-range enumeration (boundaries: aug12 earliest, month arithmetic
  across year edges).
- `backfill-fide-history.test.ts` — wiring tests with mocked `pg` +
  `pg-copy-streams` and an injected fetch returning crafted in-memory zips
  (format already covered against real producer fixtures by the existing
  fide-parser suite): chronological processing, skip-before-download,
  `observedAt < month` predecessor predicate, requested-month keying,
  dry-run touching neither network nor DB.
- `backfill-fide-history.integration.test.ts` — `describe.runIf(DATABASE_URL)`
  against local Postgres: changed-only vs the *preceding* month, correctness
  when newer live snapshots already exist, idempotent rerun.

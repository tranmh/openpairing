# Daily DWZ sync (content-hash change detection)

## Context

The DWZ cron (`src/lib/rating-lists/dwz-cron.ts`) runs weekly — Thursday 03:00
Europe/Berlin — a relic of the legacy CSV batch export the DSB published
Wednesday nights. Since the Wertungsportal go-live the portal evaluates
tournaments continuously, so the data genuinely changes throughout the week.

Simply making the cron daily is not enough: the import pipeline
(`dwz-zip-import.ts`) skips whenever the sniffed **validity period** (max
`WocheLetztesRatingturnier`, a `YYYYWW` week key) is already imported. A daily
cron would therefore still import at most once per calendar week — and `force`
doesn't refresh either, because it re-inserts into the same row where
`skipDuplicates` + the partial unique keys (see
`idempotent-rating-list-import.md`) leave existing rows untouched.

## Design

Re-key skip/resume from the week key to a **content hash**:

1. The sniff pass (`dwz-parser.ts`) computes, alongside the validity period, a
   SHA-256 over the *uncompressed* content of `spieler.csv` + `vereine.csv` +
   `verbaende.csv` (uncompressed so ZIP regeneration metadata — file mtimes —
   can't fake a change; org files included so club renames alone still count
   as a change). `sniffDwzValidityPeriod` becomes `sniffDwzListIdentity`
   returning `{ validityPeriod, contentHash }`.
2. `importDwzZipBuffer` looks up the newest DWZ `RatingList` by `contentHash`:
   - completed match (`playerCount > 0`) and not `force` → **skip** (unchanged
     data — the common daily case);
   - incomplete match (`playerCount == 0`) → **resume** into that row
     (idempotent re-insert, unchanged Altbach-repair semantics);
   - completed match + `force` → repair re-import into the same row (unchanged);
   - no match → **fresh row** + full import + existing delete-old-lists swap.
     A changed list mid-week now imports as a new row, so values genuinely
     refresh (the old same-row path could not update existing rows).
   The old "no validity period → orphan row deleted on failure" branch is
   gone: the hash always exists, so every failed import leaves a resumable
   sentinel row.
3. Cron becomes daily 03:00 Europe/Berlin (`0 3 * * *`). Startup catch-up
   (7-day staleness) unchanged — on quiet weeks it just downloads and skips.
   The FIDE window (day-2 04:00–06:00) still gets its clear hour, and the
   rating-list sync lock serializes any overlap as before.
4. `capture-rating-history.ts`: `ON CONFLICT ("type","subjectKey","observedAt")
   DO NOTHING` → `DO UPDATE SET rating/dwzIndex`. Snapshots stay week-keyed
   (observedAt = ISO-week Monday), but a same-week re-import now converges the
   week's snapshot to the latest value instead of freezing on the first one.
   Percentile capture (monthly grid) and milestone capture (first-crossing
   unique key) are already idempotent under same-period re-imports — no change.

Per-run cost on unchanged days: one ~30 MB download + streaming sniff, no DB
writes. On changed days: the full existing import path (~1–2 min incl. the
build-then-swap rankings rebuild) — moved from weekly to at-most-daily, still
inside the sync lock and memory-bounded.

## Migration impact (ritual)

- **What survives**: all `RatingList` rows and every other table untouched;
  the new `contentHash TEXT` column is nullable with no default rewrite.
- **What changes**: additive `ALTER TABLE "RatingList" ADD COLUMN
  "contentHash" TEXT;`. No backfill — existing rows keep `NULL`, so the first
  post-deploy sync finds no hash match and performs one full re-import (same
  cost as a normal week rollover), which stamps the hash.
- **Lock**: `ACCESS EXCLUSIVE` on `RatingList` for the metadata-only ADD
  COLUMN — no table rewrite; milliseconds on a table that holds a handful of
  rows.
- **Rollback**: `ALTER TABLE "RatingList" DROP COLUMN "contentHash";` +
  `prisma migrate resolve --rolled-back`, then redeploy the previous image.
  Data-safe in both directions.

## Files

- `prisma/schema.prisma` + `prisma/migrations/<ts>_add_rating_list_content_hash/`
- `src/lib/rating-lists/dwz-parser.ts` — sniff computes hash
- `src/lib/rating-lists/dwz-zip-import.ts` — hash-keyed skip/resume
- `src/lib/rating-lists/dwz-cron.ts`, `fide-cron.ts` — daily schedule + comments
- `src/lib/rating-lists/capture-rating-history.ts` — conflict DO UPDATE
- `src/app/help/content.ts` — de+en copy (weekly → daily; also removes the
  stale "DWZ import source CSV/REST" entry left over from the CSV removal)
- tests: `dwz-parser-stream`, `dwz-zip-import`, `dwz-rest-sync(.integration)`,
  `capture-rating-history.integration`, `dwz-cron`

## Verification

- `npx vitest run src/lib/rating-lists`
- `RUN_INTEGRATION=1 npm run test:integration` (capture conflict behavior)
- Post-deploy: first sync logs a full import (NULL-hash rows), second run next
  day logs `content unchanged, skipping`.

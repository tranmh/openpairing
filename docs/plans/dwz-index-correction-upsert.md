# DWZ same-index corrections: upsert + cleanup + badge

## Problem

The DSB Wertungsportal export (our only DWZ source) is computed **in real
time**, and tournaments are evaluated in submission order, not chronological
order — confirmed by DSB support (2026-08). Consequences for our weekly diffs:

- the SAME evaluation index can reappear in a later list with a different DWZ
  (a recomputation of that evaluation, e.g. after a late correction), and
- index positions can shift retroactively.

`captureRatingHistory` treated every rating change as a new history point, so a
recomputation appended a second snapshot with the same `dwzIndex`. Player pages
then showed two "evaluations" for one index (e.g. PKZ NU4391269, index 31:
1490 in list week 202634, 1512 in week 202635). Prod impact at 2026-08-28:
3,208 of 97,307 nu-era players (~3.3%), 3,274 (player, index) pairs; median
spread 2 points, max 261.

There is no better public source: the official per-player history
(schachbund.de "DWZ-Karteikarte") is login-gated, and the schachbund.de JSON
interface serves club member lists only.

## Design — "latest value per index wins"

1. **Capture-side correction** (`src/lib/rating-lists/capture-rating-history.ts`):
   when the newest list carries the same `dwzIndex` as the subject's latest
   snapshot but a different rating, UPDATE that snapshot in place — rating takes
   the new value, `observedAt`/`validityPeriod` keep the index's first sighting,
   and the new `correctedAt` column records when the correction was observed.
   Index moved (in any direction) → append as before. FIDE types (`dwzIndex`
   null) never take the correction path. The whole capture stays one
   server-side statement (corrections CTE + insert CTE, mutually exclusive per
   subject).

2. **One-time cleanup** (`scripts/dedupe-dwz-index-snapshots.ts`, logic in
   `src/lib/rating-lists/dedupe-dwz-index-snapshots.ts`): collapse each
   existing duplicate `(subjectKey, dwzIndex)` group to its oldest row carrying
   the newest rating + `correctedAt`. **Scope: nu-era groups only** (every row
   has a `validityPeriod`). Legacy Portal64 snapshots are per-tournament
   evaluations, not list diffs — a same-index pair there may be two real
   evaluations, so they are left untouched. Dry-run by default; idempotent.

3. **UI badge** (`src/components/profile/rating-history-card.tsx`): rows with
   `correctedAt` get a muted "korrigiert" tag in the history table, tooltip
   naming the correction date. Keys `playerProfile.ratingHistory.corrected` /
   `correctedHint` in all 31 locales.

Out of scope (accepted): index *regressions* (a late-submitted tournament
renumbering indexes downward — 573 players as of 2026-08) still append a
point; the feed gives us no way to reconstruct which older rows became invalid.

## Migration impact (`20260828120000_add_rating_history_corrected_at`)

1. **What survives**: every `RatingHistorySnapshot` row and column, unchanged.
2. **What changes**: one new nullable column `correctedAt TIMESTAMP(3)`, no
   default, no backfill (the cleanup script fills it where applicable).
3. **Lock**: `ACCESS EXCLUSIVE`, metadata-only (nullable column without
   default) — effectively instant on prod's ~2M rows.
4. **Rollback**: `ALTER TABLE "RatingHistorySnapshot" DROP COLUMN "correctedAt";`
   plus `npx prisma migrate resolve --rolled-back 20260828120000_add_rating_history_corrected_at`.
   The capture SQL references the column, so roll back the app image together
   with the column.

The cleanup is a **data fix, not a migration**: one statement, row locks only;
on prod it updates ≤ ~3.2k keeper rows and deletes ~3.4k duplicate rows.

## Prod rollout order

1. Deploy (runs `prisma migrate deploy` → adds the column; new capture code
   ships in the same image).
2. From a dev machine, through an SSH tunnel (the app image has no tsx):
   `ssh -N -L 15432:localhost:5432 root@openpairing01 &`, then
   `DATABASE_URL=postgresql://openpairing2:<pw>@localhost:15432/openpairing2
   npx tsx scripts/dedupe-dwz-index-snapshots.ts` (dry run, eyeball the
   numbers — expect ~3.3k groups), then again with `--apply`.
3. Future weekly syncs log `corrected N same-index snapshot(s) in place`.

# Idempotent rating-list import (true resume on partial failure)

## Context

The Altbach incident on prod was caused by `syncDwzRatingList` losing 50 of ~99 batches mid-import (49,000 rows landed instead of ~98,710). The just-shipped `(1)+(2)` fix added a `playerCount=0` sentinel so the next sync notices the partial row and **deletes it, then re-imports from scratch**. That makes the data eventually correct, but it has two limitations:

1. **Wastes successful work**: every retry re-inserts 100% of rows.
2. **Vulnerable to deterministic failures**: if whatever killed the original import (memory limit, connection timeout, OOM during batch insert) reproduces, every retry will die at roughly the same point and the system never converges.

This plan makes `insertEntriesInBatches` truly idempotent at the row level so a failed import **resumes** instead of restarting. With this in place, even a deterministic mid-import failure makes forward progress on each cron tick (e.g. dies at batch 50 → next run picks up at 50 → completes).

## Natural-key insight

The Explore-agent confirmed via `src/lib/rating-lists/dwz-parser.ts:147,153`:

- **DWZ**: `pkz` (column `ID` of the CSV) is the German DSB lifetime player identifier and is the canonical unique key. `nationalId` is constructed as `${vkz}-${mglNr}` and contains **legitimate** source-data duplicates like `70001-0` (six rows on prod) and `D3043-0` (two rows) — these are placeholders for "no member number," not import bugs.
- **FIDE** (`src/lib/rating-lists/fide-parser.ts:64-75`): `fideId` is the natural key; `nationalId` is always `null`.
- **NATIONAL** (`src/lib/rating-lists/national-parser.ts`): user-mapped columns; nothing reliable.

So a single `@@unique([ratingListId, nationalId])` is wrong. The correct shape is **three partial unique indexes**, one per ID type, each guarded by `WHERE … IS NOT NULL` (and additionally excluding `-0` placeholders for `nationalId`).

## Implementation

### 1. Schema migration (raw SQL, no `schema.prisma` change)

Codebase convention for non-Prisma indexes is orphan raw-SQL migrations — see `prisma/migrations/20260424202159_add_trgm_index_for_club_search/migration.sql:1-3` (GIN trigram). Same pattern here.

New migration `prisma/migrations/<ts>_add_rating_list_entry_unique_keys/migration.sql`:

```sql
-- DWZ: pkz is the canonical lifetime DSB id, always populated by the parser.
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_pkz_key"
  ON "RatingListEntry"("ratingListId", "pkz")
  WHERE "pkz" IS NOT NULL;

-- FIDE: fideId is the canonical key (DWZ rows may also have fideId — same
-- index covers both, since fideId is globally unique).
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_fideId_key"
  ON "RatingListEntry"("ratingListId", "fideId")
  WHERE "fideId" IS NOT NULL;

-- nationalId: dedupe real DWZ rows but allow `-0` placeholder collisions.
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_nationalId_key"
  ON "RatingListEntry"("ratingListId", "nationalId")
  WHERE "nationalId" IS NOT NULL AND "nationalId" NOT LIKE '%-0';
```

`schema.prisma` keeps a comment in the `RatingListEntry` model pointing at the migration so future readers don't add a conflicting `@@unique`.

### 2. Pre-migration data cleanup

Before the migration runs cleanly, any existing duplicate `(ratingListId, pkz)` or `(ratingListId, fideId)` rows would block index creation. The prod incident creates this risk via the partial-import retries. Strategy: **the user is already going to `DELETE FROM "RatingList" WHERE id = '<partial>'`** as part of the immediate Altbach fix → that cascades to its 49,000 children → zero rows remain → migration applies cleanly on the next deploy.

Defensively, the migration can include an idempotent dedupe up front:

```sql
DELETE FROM "RatingListEntry" a USING "RatingListEntry" b
 WHERE a.id > b.id
   AND a."ratingListId" = b."ratingListId"
   AND a."pkz" IS NOT NULL AND a."pkz" = b."pkz";
-- Repeat for fideId and (nationalId NOT LIKE '%-0').
```

This makes the migration safe even if someone deploys without doing the manual cleanup first.

### 3. Insert path

`src/lib/rating-lists/batch-insert.ts:13-20` — add `skipDuplicates: true`:

```ts
await db.ratingListEntry.createMany({
  data: batch.map(...),
  skipDuplicates: true,
});
```

Prisma 7 emits `INSERT … ON CONFLICT DO NOTHING` on PostgreSQL, which respects partial unique indexes (the `ON CONFLICT` form without a target catches any unique violation).

### 4. Sync resume path

`src/lib/rating-lists/dwz-sync.ts:41-53` — replace the **delete-stale-row** branch from the `(1)+(2)` fix with **resume-into-stale-row**:

```ts
if (validityPeriod) {
  const existing = await db.ratingList.findFirst({
    where: { type: "DWZ", validityPeriod },
  });
  if (existing && existing.playerCount > 0) {
    return { playerCount: existing.playerCount, validityPeriod, skipped: true };
  }
  if (existing) {
    // Resume the prior partial import — skipDuplicates handles overlap
    console.log(`[DWZ Sync] Resuming partial import of ${validityPeriod}.`);
    ratingList = existing;
  } else {
    ratingList = await db.ratingList.create({ data: { type: "DWZ", validityPeriod, playerCount: 0 } });
  }
} else {
  ratingList = await db.ratingList.create({ data: { type: "DWZ", validityPeriod, playerCount: 0 } });
}
await insertEntriesInBatches(ratingList.id, entries); // idempotent
await db.ratingList.update({ where: { id: ratingList.id }, data: { playerCount: entries.length } });
await db.ratingList.deleteMany({ where: { type: "DWZ", id: { not: ratingList.id } } });
```

Same change in `src/app/api/rating-lists/route.ts:60-77, 113-124, 138-149` (FIDE-by-URL, FIDE-by-file, NATIONAL-by-file). For NATIONAL, the resume path is bypassed (no `validityPeriod` → always create new) — correct, since NATIONAL has no reliable natural key.

## Tests (TDD, three layers)

1. **Index correctness — integration test against the dev Postgres** (new file `src/lib/rating-lists/__tests__/batch-insert.integration.test.ts`):
   - Insert a batch, then insert an overlapping batch with `skipDuplicates: true`. Assert final `count()` equals union, not sum.
   - Insert two rows with the same `(ratingListId, '70001-0')` `nationalId`. Assert both land (placeholder pattern excluded from the partial index).
   - Insert two rows with the same `(ratingListId, pkz)`. Assert only one lands.
   - Use `docker exec openpairing2_db` style setup (matching how other DB-touching tests work in this repo, if any — check first).

2. **Unit: sync resumes instead of deletes** (extend `src/lib/rating-lists/__tests__/dwz-sync.test.ts`):
   - When `existing.playerCount === 0`, **no** `db.ratingList.delete` call fires; `createMany` runs against the same id; `update` bumps `playerCount`.
   - `skipDuplicates: true` is passed to `createMany`.

3. **Unit: batch-insert** (extend or create `src/lib/rating-lists/__tests__/batch-insert.test.ts`):
   - `createMany` is called with `{ data: …, skipDuplicates: true }` for every batch.

## Files modified

- `prisma/migrations/<ts>_add_rating_list_entry_unique_keys/migration.sql` (new)
- `prisma/schema.prisma` — add a doc-only comment on `RatingListEntry` referencing the partial-index migration; no model change
- `src/lib/rating-lists/batch-insert.ts` — add `skipDuplicates: true`
- `src/lib/rating-lists/dwz-sync.ts` — change "delete stale and recreate" to "resume into existing row"
- `src/app/api/rating-lists/route.ts` — same pattern for FIDE-by-URL and FIDE-by-file paths
- `src/lib/rating-lists/__tests__/dwz-sync.test.ts` — flip the existing "deletes stale" test to "resumes stale"
- `src/lib/rating-lists/__tests__/batch-insert.test.ts` (new) — assert `skipDuplicates`
- `src/lib/rating-lists/__tests__/batch-insert.integration.test.ts` (new) — real-DB index test

## Verification

1. `npx vitest run src/lib/rating-lists src/app/api/rating-lists` — all green.
2. Manual E2E:
   - `docker exec openpairing2_db psql -U openpairing2 -d openpairing2 -c 'TRUNCATE "RatingListEntry", "RatingList" CASCADE;'`
   - Trigger a DWZ sync, kill the dev server mid-import, restart, trigger again.
   - Run the prod-debug step 5 query (`recorded vs actual`); both match.
   - `?club=Altbach` returns 59.
3. Schema sanity:
   - `docker exec openpairing2_db psql -U openpairing2 -d openpairing2 -c '\d "RatingListEntry"'` shows the three partial unique indexes.
4. **Prod rollout**:
   - User has already deleted the partial `RatingList` row as part of the Altbach immediate-fix step → migration applies on a clean slate.
   - Trigger first DWZ sync via `POST /api/rating-lists/dwz-sync`, verify final `playerCount == actual COUNT(*)`.

## Recommendation

Worth doing because we still don't know the root cause of the original failure on prod. If it was deterministic (resource limit, deterministic timeout), `(1)+(2)` alone causes a permanent retry loop with no progress; `(3)` makes every retry advance. If the cause was transient, `(3)` is "just" a perf win on retries — still cheap to add given the contained scope.

**Separate follow-up the user should also do** (out of scope here, but worth flagging in commit message): grep prod logs around `2026-04-11 12:40` for the failure signature so we know what to harden.

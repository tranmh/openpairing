# Smarter startup sync for DWZ data

## Context
Currently `initialSyncIfNeeded()` in `dwz-cron.ts` only syncs on startup if no DWZ list exists at all. User wants it to also sync when the last import is older than 1 week, so the app stays current even if the weekly Thursday cron was missed (e.g., app was down).

The `RatingList` model already has `importedAt DateTime @default(now())` — no schema change needed.

## Plan

**Modify: `src/lib/rating-lists/dwz-cron.ts`**

Change `initialSyncIfNeeded()` logic:
1. Query the most recent DWZ `RatingList` ordered by `importedAt desc`
2. If none exists → sync (empty DB)
3. If `importedAt` is older than 7 days → sync (stale data)
4. Otherwise → skip (data is fresh)

Log the reason for sync/skip.

**Modify: `src/lib/rating-lists/__tests__/dwz-sync.test.ts`** (or new `dwz-cron.test.ts`)

Add tests:
- No DWZ list → triggers sync
- DWZ list imported 8 days ago → triggers sync
- DWZ list imported 3 days ago → skips sync
- DWZ list imported exactly 7 days ago → triggers sync (boundary)

## Files
- `src/lib/rating-lists/dwz-cron.ts` — modify `initialSyncIfNeeded()`
- `src/lib/rating-lists/__tests__/dwz-cron.test.ts` — new test file

## Verification
- Run tests
- Start dev server with `DWZ_SYNC_ENABLED=true` and observe logs

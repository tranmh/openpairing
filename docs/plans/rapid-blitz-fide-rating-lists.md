# Plan — First-class Rapid & Blitz FIDE rating lists

## Context

The original ask was "implement Rapid and Blitz import exactly like Standard." Investigation revealed the import pipeline **already supports all three FIDE list types** end-to-end:

- `RatingListType` enum has `FIDE_STANDARD | FIDE_RAPID | FIDE_BLITZ` (`prisma/schema.prisma:83`)
- `FIDE_URLS` maps each type to its FIDE download URL (`src/lib/rating-lists/constants.ts:1`)
- `fetchAndParseFideList(type)`, `parseFideZip`, `syncFideRatingList(type)`, the upsert keyed on `(type, validityPeriod)`, the per-type cleanup, and the SAX/disk-stream parser are all type-agnostic
- The FIDE-import UI shows three buttons + a type dropdown for upload (`src/components/rating-list/fide-import.tsx:83-115`)
- The fide-sync cron loops over `FIDE_SYNC_TYPES` env (`src/lib/rating-lists/fide-cron.ts:115`)
- The search route accepts `type=FIDE_RAPID|FIDE_BLITZ` (`src/app/api/rating-lists/search/route.ts:50`)
- i18n labels exist for all three (`messages/{de,en}.json` → `ratingList.{standardList,rapidList,blitzList,typeLabels.*}`)

What's **missing** to make Rapid/Blitz first-class:

1. **Cron default is Standard-only.** `parseFideSyncTypes` defaults to `["FIDE_STANDARD"]` (`fide-cron.ts:58`). Admins must set `FIDE_SYNC_TYPES=STANDARD,RAPID,BLITZ` to get monthly auto-sync for the other two. Users typically never do that, so Rapid/Blitz lists go stale.

2. **Tournament has no FIDE rating-type field.** `Tournament.ratedFide: Boolean` records *whether* a tournament is FIDE-rated, but not *which* FIDE list (Standard/Rapid/Blitz) it uses. Player rows are per-tournament with a single `ratingInternational` slot, so the natural design is: a tournament declares its FIDE flavour, and "Update Ratings" defaults to the matching list. Without this, a Rapid tournament's UI shows all three list types in the rating-update dialog with no guidance, and there's no place in tournament setup to communicate "this is a Rapid tournament."

This plan delivers both pieces.

## Approach

### 1. Cron default → all three FIDE types

**File:** `src/lib/rating-lists/fide-cron.ts:57-76`

Change `parseFideSyncTypes` so an unset/empty `FIDE_SYNC_TYPES` returns `["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]` instead of `["FIDE_STANDARD"]`. Existing parsing (short tokens, long tokens, dedup, validation) is unchanged. The `FIDE_SYNC_ENABLED=false` opt-out still wins.

**Tests** (`src/lib/rating-lists/__tests__/fide-cron.test.ts`):
- Default → all three
- Explicit `FIDE_SYNC_TYPES=STANDARD` → Standard only
- Explicit `FIDE_SYNC_TYPES=STANDARD,RAPID` → subset
- Empty string also defaults to all three

**Migration impact:** None — code-only change. First boot after deploy may trigger a one-time startup sync for Rapid and Blitz (gated by `shouldFideSyncOnStartup`, 35-day staleness check), which is desired. `withRatingListSyncLock` serializes catch-up syncs.

### 2. Tournament.fideRatingType field

**Schema** (`prisma/schema.prisma` — Tournament model near `ratedFide`):

```prisma
ratedFide                Boolean             @default(false)
ratedNational            Boolean             @default(false)
fideRatingType           RatingListType      @default(FIDE_STANDARD)
```

Reuse the existing `RatingListType` enum. Constrain at the Zod layer to FIDE_* values.

**Migration impact (per CLAUDE.md):**
- `ALTER TABLE "Tournament" ADD COLUMN "fideRatingType" "RatingListType" NOT NULL DEFAULT 'FIDE_STANDARD'` — PG 11+ adds a column with a constant default without a rewrite, so this is metadata-only on PG 16 and effectively instantaneous. Production data unchanged (every existing tournament becomes `FIDE_STANDARD`, matching today's de-facto behaviour). Rollback = drop the column.

**Zod validation** (`src/lib/validations/tournament.ts`): add `fideRatingType: z.enum(["FIDE_STANDARD","FIDE_RAPID","FIDE_BLITZ"]).default("FIDE_STANDARD")`. If `ratedFide === false` the field is allowed but unused.

**Tournament setup form** (`src/components/tournament/tournament-form.tsx`): add a select near the "FIDE rated" checkbox. Visible (enabled) only when `ratedFide` is checked. Three options: Standard / Rapid / Blitz.

### 3. Update-Ratings dialog: filter by tournament.fideRatingType

**File:** `src/components/tournament/player-table.tsx:307-329` (handler) plus the dialog component.

- Pass `tournament.fideRatingType` to the dialog
- Default-filter the list dropdown to entries where `list.type === tournament.fideRatingType` (or `NATIONAL`/`DWZ` for the national side)
- Keep an "Show all" toggle so an arbiter can override

API endpoint `POST /api/tournaments/[id]/players/update-ratings` is already type-agnostic — no server change.

### 4. i18n keys

Add to `messages/de.json` + `messages/en.json`:
- `tournament.fideRatingType` — label for the form select
- `tournament.fideRatingTypeHelp` — tooltip
- `ratingList.showAllRatingLists` — toggle label
- `ratingList.filteredByTournamentType` — helper note

Reuse existing `ratingList.standard|rapid|blitz` for option labels. Run the i18n key-parity vitest.

### 5. UI/UX QA harness (per CLAUDE.md)

| Cell | Tournament setup form | Update-Ratings dialog |
|---|---|---|
| anon | n/a | n/a |
| PLAYER | n/a | n/a |
| ARBITER (own) | edit + fideRatingType select | filtered dropdown, "Show all" toggle |
| ARBITER (not owner) | read-only | n/a |
| ADMIN | edit | filtered |
| SUPER_ADMIN | edit | filtered |

Viewports: 375 / 768 / 1280. Locales: DE + EN. Manual checklist artifact: `docs/qa/rapid-blitz-rating-lists.md`.

### 6. Tests

**Unit (vitest):**
- `fide-cron.test.ts` — updated defaults
- `tournament.ts` Zod — accepts STANDARD/RAPID/BLITZ, rejects other values for `fideRatingType`
- `filterListsByType` pure helper

**E2E (Playwright):** add a Rapid-tournament rating-update scenario (deferred follow-up; current change is gated by unit-level coverage + manual QA in dev).

## Critical files to modify

| File | Change |
|---|---|
| `prisma/schema.prisma` | Add `fideRatingType: RatingListType @default(FIDE_STANDARD)` to Tournament |
| `prisma/migrations/<timestamp>_add_tournament_fide_rating_type/migration.sql` | Auto-generated by `prisma migrate dev` |
| `src/lib/rating-lists/fide-cron.ts` | `parseFideSyncTypes` default → all three |
| `src/lib/rating-lists/__tests__/fide-cron.test.ts` | Update defaults expectations |
| `src/lib/validations/tournament.ts` | Add `fideRatingType` field |
| `src/components/tournament/tournament-form.tsx` | Add FIDE-rating-type select |
| `src/components/tournament/player-table.tsx` | Filter list dropdown + "Show all" |
| `src/lib/rating-lists/filter-by-type.ts` (new) | Pure `filterListsByType` helper + test |
| `messages/de.json`, `messages/en.json` | New keys |
| `docs/qa/rapid-blitz-rating-lists.md` (new) | QA matrix checklist |

## Reusable helpers

- `FIDE_URLS`, `FideListType`, `FIDE_LIST_TYPES` from `src/lib/rating-lists/constants.ts`
- `parseFideSyncTypes` from `src/lib/rating-lists/fide-cron.ts`
- `withRatingListSyncLock` from `src/lib/rating-lists/sync-lock.ts`
- `insertRatingList` helper in `e2e/helpers/rating-list-fixture.ts`

## Verification

```bash
docker compose up -d
npx prisma migrate dev --name add_tournament_fide_rating_type
npx prisma generate
npm run lint
npm test
```

Then a manual smoke (in dev):

1. Sign in, create a tournament, check FIDE rated, select **Rapid** in the new dropdown, save.
2. Open `/rating-lists`, click **Rapid Rating List** → import succeeds.
3. In the tournament, open Update-Ratings → only Rapid lists are pre-selected; toggle "Show all" to see all FIDE lists.
4. Pick the Rapid list → `player.ratingInternational` updates to Rapid values.

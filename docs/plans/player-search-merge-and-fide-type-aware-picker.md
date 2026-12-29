# Plan — Player search merge + FIDE-type aware picker

## Context

The app supports four ratings — DSB DWZ, FIDE Standard, FIDE Rapid, FIDE Blitz — by importing each into its own `RatingListEntry` table partition keyed by `RatingListType` (`prisma/schema.prisma:83`, `:936`). The `Player` table per tournament holds one national rating + one international rating (`prisma/schema.prisma:651-652`); the prior plan `docs/plans/rapid-blitz-fide-rating-lists.md` deliberately committed to that shape, with `tournament.fideRatingType` (`:538`, default `FIDE_STANDARD`) telling the system which FIDE flavour the `ratingInternational` slot represents.

Two user-reported bugs leaked around that design:

1. **The add-player search lists the same human N× — once per `RatingListEntry`.** `GET /api/rating-lists/search` returned raw rows joined to their list type. Typing "Müller" returned up to four rows for a single human (FIDE_STANDARD + FIDE_RAPID + FIDE_BLITZ + DSB DWZ). The picker rendered one display row per entry with only one rating column.
2. **The picker did not honour `tournament.fideRatingType`.** The state defaulted to `typeFilter="ALL"`; the dropdown listed all five types but was never seeded from the tournament. The hop-chain broke at `player-table.tsx` → `player-form.tsx` → `player-search-modal.tsx`, none of which accepted or forwarded `fideRatingType`. Someone creating a Blitz tournament got an "ALL" dropdown with no guidance and could silently store a FIDE Standard rating as the player's blitz rating.

## Approach

### Part A — Merge `RatingListEntry` rows in search (fixes Bug 1)

`src/app/api/rating-lists/search/route.ts` now over-fetches by `OVERFETCH_FACTOR=4` (since a human has at most 4 entries: 3 FIDE + 1 national) and runs the raw rows through `mergeRawEntries()` (new pure helper in `src/lib/rating-lists/search-merge.ts`).

Identity key, in priority order, matching the partial-unique indexes from `docs/plans/idempotent-rating-list-import.md`:

- `fideId` when non-null and non-empty
- `pkz` when non-null and non-empty
- `nationalId` when non-null, non-empty, and **not** a `…-0` placeholder
- entry `id` (1:1, no merge — for NATIONAL-list rows without IDs)

Response shape changed from `{ entries: RatingListEntry[]; total: number }` to `{ entries: MergedSearchEntry[]; hasMore: boolean }`:

```ts
interface MergedSearchEntry {
  identityKey: string;
  name: string;
  title: string | null;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  club: string | null;
  kFactor: number | null;
  ratings: Partial<Record<RatingListType, number>>;
  sources: { type: RatingListType | string; validityPeriod: string | null }[];
}
```

The picker UI (`src/components/tournament/player-search-modal.tsx`) renders one column per rating list type present in the result set (the union — keeps the table compact when only one list type matched). The badges cell shows all contributing list types. Pagination was dropped in favour of a "first N results — refine search" hint, because post-merge offset pagination is fundamentally approximate.

### Part B — Plumb `tournament.fideRatingType` into the picker (fixes Bug 2)

Three-hop prop forward, no logic change:

1. `src/components/tournament/player-table.tsx:1087-1096` — pass `fideRatingType` to `<PlayerForm>` (the table already received it for the Update-Ratings dialog).
2. `src/components/tournament/player-form.tsx:45-67` — added `fideRatingType?: string` prop, forwarded to `<PlayerSearchModal>`.
3. `src/components/tournament/player-search-modal.tsx:158-160` — accepts `fideRatingType`, initialises `typeFilter` to `fideRatingType ?? "ALL"`. `mapEntryToFormData()` reads `entry.ratings[fideRatingType]` for `ratingInternational`; when missing, falls back through Standard → Rapid → Blitz and surfaces an amber ⚠ icon with the `playerSearch.fideRatingMissing` message.

The dropdown still lists all five types so an arbiter can override. Visible-options stay full per the agreed scope ("always include national + the tournament's FIDE flavour"); only the default selection changes.

### Part C — Team-roster pickers

Audited `src/components/tournament/team-form.tsx` and `team-table.tsx` — they have their own in-tournament player picker that lists Players already added to the tournament. They don't open `PlayerSearchModal`. So the three-hop fix in Part B (`PlayerTable` → `PlayerForm` → `PlayerSearchModal`) covers SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM as well — team players are added to the tournament roster via `PlayerTable` first, then assigned to teams via `TeamForm`. No additional plumbing needed.

### Part D — i18n + tests

- `messages/{de,en}.json` — added `playerSearch.refineHint` and `playerSearch.fideRatingMissing` keys.
- `src/lib/rating-lists/__tests__/search-merge.test.ts` — 14 unit tests covering identity-key precedence (fideId > pkz > nationalId), `-0` placeholder handling, multi-list merge, display-field priority, dedup-within-list safety.
- `src/app/api/rating-lists/search/__tests__/search-route.test.ts` — rewritten to assert the new wire shape (entries + hasMore + merged ratings) and the OVERFETCH_FACTOR over-fetch.
- `e2e/tests/ui/add-player-search.spec.ts` — Playwright UI smoke for Blitz + Standard tournaments. Seeds a human in 3 FIDE lists, opens the picker, verifies the merged-row + bold-preferred-rating behaviour.

### Part E — QA matrix

`docs/qa/player-search-merge-and-fide-type-aware-picker.md` covers the manual cells the e2e doesn't reach: Rapid tournaments, team tournaments, the fallback-warning case.

## Migration impact

**None.** Both parts are code-only. `Player` schema, `RatingListEntry` schema, and all DB indexes are untouched. The route uses existing Prisma `findMany` — no raw SQL change.

## Files modified

| File | Change |
|---|---|
| `src/lib/rating-lists/search-merge.ts` (new) | `mergeRawEntries`, `identityKeyFor`, `OVERFETCH_FACTOR`, types |
| `src/app/api/rating-lists/search/route.ts` | Over-fetch → merge → slice; response shape → `{ entries, hasMore }` |
| `src/components/tournament/player-search-modal.tsx` | Accepts `fideRatingType`; multi-rating columns; fallback-warning row; pagination → "refine" hint |
| `src/components/tournament/player-form.tsx` | New `fideRatingType` prop; forwarded |
| `src/components/tournament/player-table.tsx` | Forwards `fideRatingType` to `<PlayerForm>` |
| `messages/de.json`, `messages/en.json` | New `refineHint` + `fideRatingMissing` keys |
| `src/lib/rating-lists/__tests__/search-merge.test.ts` (new) | Unit tests |
| `src/app/api/rating-lists/search/__tests__/search-route.test.ts` | Rewritten for new shape |
| `e2e/tests/ui/add-player-search.spec.ts` (new) | UI smoke |
| `e2e/data/tournament-builder.ts` | New `withFideRating()` helper |
| `docs/qa/player-search-merge-and-fide-type-aware-picker.md` (new) | QA matrix |

## Reused helpers

- `Tournament.fideRatingType` + Zod validation (shipped in `docs/plans/rapid-blitz-fide-rating-lists.md`).
- `filterListsByType()` (`src/lib/rating-lists/filter-by-type.ts`) — already used by the Update-Ratings dialog; the picker chooses to keep all dropdown options visible, but the helper is available if a stricter Part F is needed.
- `insertRatingList()` (`e2e/helpers/rating-list-fixture.ts`) — direct-DB seed used by the e2e.

## Verification

1. `docker compose up -d`
2. `npm test src/lib/rating-lists src/app/api/rating-lists` — green.
3. `npm run lint && npm run build` — clean.
4. `npm run seed` — seed data includes the dual-list player for the manual smoke.
5. Manual:
   - Sign in as ARBITER. Create a tournament, mark "FIDE rated", select **Blitz**, save.
   - Players tab → Add Player → type-filter dropdown defaults to **All Lists** (so DWZ + every FIDE flavour show up). Change to "FIDE Blitz" manually if you want to narrow.
   - Search a name that exists in Standard + Rapid + Blitz lists → one row per human with three rating columns. The Blitz value is bold. Click "+" → confirm `ratingInternational` = Blitz value via the player edit form.
   - Switch the tournament to `fideRatingType = FIDE_STANDARD`, re-open the picker → dropdown still defaults to All Lists; the Standard column is now the bold one in every row; "+" stores the Standard value.
6. `npm run test:e2e:ui -- add-player-search` — Playwright smoke passes.

## Out of scope (parked)

- **`Player.ratingInternationalKind` provenance column** — would record which FIDE flavour a given Player row's `ratingInternational` is. Useful for warning when `tournament.fideRatingType` is changed mid-stream, but not required by the user-reported bugs.
- **Cross-tournament `Person` entity** — would unify all four ratings on one row, but is a multi-week refactor.
- **Bulk-import (CSV/Excel) picker** — the import-dialog path doesn't use `PlayerSearchModal`. Its own audit lives in `docs/plans/idempotent-rating-list-import.md`.

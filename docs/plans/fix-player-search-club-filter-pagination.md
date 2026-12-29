# Fix: Arbiter and self-registrant cannot find all club players in player search

## Context

An arbiter reported that when adding SV Altbach players to their tournament,
several players cannot be found via `PlayerSearchModal`, "especially weaker
players with less DWZ". Reproduction against the live DB (SV Altbach has 59
entries in the DWZ rating list) confirmed the bug. The self-registration
flow (`DsbProfileSearch` in `registration-form.tsx`) has the same root
cause.

**Root cause.** Both search endpoints only match on `name` / `fideId` /
`nationalId` / `pkz`; `club` is never searched. Results are sorted
`name ASC` and hard-capped:

- `src/app/api/rating-lists/search/route.ts` — `take: 50`, no pagination.
- `src/app/api/public/dwz/search/route.ts` via `searchDwzLocal` — limit
  defaults to 20, hard-max 50, `offset` exists in the helper but UI never
  uses it.

When a common German surname explodes past the cap, anyone whose first name
sorts late is dropped. Unreachable SV Altbach players via exact last-name
search today:

| Player | DWZ | Matches for last name | Alph. rank |
|---|---|---|---|
| Fischer,(player A) | 1537 | 301 | 180 |
| Nguyen,(player B) | 1206 | 134 | 117 |
| Schäfer,(player C) | 0 | 186 | 60 |
| Weber,(player D) | 1032 | 271 | 67 |
| Weber,(player E) | 1303 | 271 | 223 |
| Wolf,(player F) | 1526 | 254 | 124 |
| Wolf,(player G) | 0 | 254 | 149 |

## Approach

For **both** the arbiter search (`PlayerSearchModal`) and the
self-registration search (`DsbProfileSearch`):

1. Add an optional **club** filter, combined with name as AND, substring
   case-insensitive.
2. Use a **fixed page size of 50** for both UIs.
3. Add **pagination** — Prev / Next with "page X of Y, N results total"
   — so the user can walk through every result. Truncation is not
   acceptable; the UI must always reach the last page.
4. Add a GIN trigram index on `club` to keep substring searches fast
   (mirrors the existing `name` trigram index).

Chosen over alternatives:

- **Bulk "add all players from club"** — larger scope, not requested.
- **Infinite scroll** — heavier UX; Prev/Next is simpler, matches the
  dialog layout, and makes page size deterministic for testing.
- **Leaving the public endpoint alone** — user explicitly wants self-
  registration fixed too.

## Changes

### 1. DB index — new migration

New file: `prisma/migrations/<timestamp>_add_trgm_index_for_club_search/migration.sql`

```sql
CREATE INDEX IF NOT EXISTS "RatingListEntry_club_trgm_idx"
  ON "RatingListEntry" USING gin (club gin_trgm_ops);
```

`pg_trgm` is already enabled (see
`prisma/migrations/20260406075609_add_trgm_index_for_name_search/migration.sql`).
Generate with `npx prisma migrate dev --name add_trgm_index_for_club_search`.

### 2. Admin search endpoint

`src/app/api/rating-lists/search/route.ts`

- Accept `club`, `limit`, `offset` query params. `limit` clamped to
  `[1, 400]` with default 50; `offset` clamped to `[0, ∞)` with default
  0. `400` is a safety ceiling; the UI always sends 50.
- Require **at least one** of `q` (≥ 2 chars) or `club` (≥ 2 chars);
  otherwise 400.
- Build where clause as AND of: `ratingListFilter` (type), `club` filter
  (`contains`, `mode: "insensitive"`) when provided, and the existing `OR`
  group on name/fideId/nationalId — only when `q` is provided.
- `take: limit`, `skip: offset`, `orderBy: { name: "asc" }`.
- Also fetch `count` in a `Promise.all` (same pattern as
  `src/lib/rating-lists/dwz-search.ts:55`).
- Return shape: `{ entries, total }` (was: bare array). Update the caller.

### 3. Public DWZ search endpoint + helper

`src/lib/rating-lists/dwz-search.ts`

- Extend `searchDwzLocal` signature with an optional `club` filter.
- When only `club` is provided (no `q`), skip the OR block and apply just
  the `ratingListId` + `club` filter. The current bare-string / wildcard
  early-exit (lines 34–39) must not reject queries where the user only
  supplies a club.
- Keep the existing `{ players, total }` response shape; no other changes.

`src/app/api/public/dwz/search/route.ts`

- Accept `club` param. Raise hard-max `limit` from 50 to 400; default
  becomes **50** so the public search matches admin page size. UI sends
  `limit=50` explicitly.
- Require `q` **or** `club` to be ≥ 2 characters; otherwise 400.
- Pass the new `club` argument into `searchDwzLocal`.

### 4. Shared pagination UI

No pagination component exists in `src/components/`. Add a small
reusable primitive:

`src/components/ui/pagination-controls.tsx` (new)

```tsx
interface Props {
  page: number;         // 1-based
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}
```

Renders: "Page X of Y · N results" plus Prev / Next buttons (disabled
appropriately). Uses existing `Button` from `@/components/ui/button`.
Kept intentionally small — two callers, no extra features.

### 5. Admin search modal

`src/components/tournament/player-search-modal.tsx`

- Add a second `Input` for **Club** alongside the existing name input.
  Keep layout responsive (existing flex stack already handles it).
- State: `nameQuery`, `clubQuery`, `page` (1-based), `total`.
- `handleSearch` resets `page` to 1. A separate `goToPage(n)` keeps the
  current filters and refetches.
- Fetch URL: add `club`, `limit=50`, `offset=(page-1)*50`.
- Parse new `{ entries, total }` shape. Drop entries with length 0 when
  `total === 0`.
- Render `<PaginationControls>` below the results table when `total > 0`.
- New i18n keys under `playerSearch`:
  `clubPlaceholder`, `pageOf` ("Page {page} of {total}"), `results`
  ("{total} results").

### 6. Self-registration search

`src/components/public/registration-form.tsx` (`DsbProfileSearch`)

- Add a **Club** input alongside the name input in the collapsible
  search card (around line 309).
- Mirror pagination state from the admin modal.
- Fetch URL: add `club`, `limit=50`, `offset=(page-1)*50`.
- Render `<PaginationControls>` below the results table.
- New i18n keys under `publicRegistration`:
  `clubPlaceholder`, reuse the common pagination keys.

### 7. Tests

**New:** `src/app/api/rating-lists/__tests__/search-route.test.ts` — mock
`db` using the pattern at
`src/lib/rating-lists/__tests__/dwz-search.test.ts:3-13`. Cover:

- `q` only — where-clause unchanged.
- `club` only — AND filter present, OR absent when no `q`, returns rows.
- `q` + `club` — both applied as AND.
- `q` + `type` + `club` — all three applied.
- Missing both `q` and `club` — 400.
- `limit` and `offset` are honored and clamped (limit max 400).
- Response shape: `{ entries, total }`.

**Update:** `src/lib/rating-lists/__tests__/dwz-search.test.ts` —
add cases for the new `club` filter (name only, club only, name + club,
bare club short-circuits like bare name, club trim, mode insensitive).

**Update:** existing wiring in `src/app/api/public/dwz/search/route.ts` if
any test covers 400 responses; add a case for "club only" now being
accepted.

## Verification

1. `npx prisma migrate dev --name add_trgm_index_for_club_search`.
2. `npm run lint` and `npm test`.
3. Manual, admin — dev server already on :3000:

   ```bash
   # Club only — all 59 SV Altbach players accessible via paging
   curl -sG --data-urlencode "club=Altbach" --data-urlencode "limit=50" \
     "http://localhost:3000/api/rating-lists/search" | jq '.total, (.entries|length)'
   # → 59, 50   (then page 2 for the remaining 9)

   # Name + club — previously unreachable
   curl -sG --data-urlencode "q=Wolf" --data-urlencode "club=Altbach" \
     "http://localhost:3000/api/rating-lists/search" | jq '.entries[].name'
   # → "Wolf,Peter", "Wolf,Theodor"

   # Large limit
   curl -sG --data-urlencode "club=Altbach" --data-urlencode "limit=400" \
     "http://localhost:3000/api/rating-lists/search" | jq '.entries|length'
   # → 59
   ```

4. Manual, public self-registration:

   ```bash
   curl -sG --data-urlencode "club=Altbach" --data-urlencode "limit=50" \
     "http://localhost:3000/api/public/dwz/search" | jq '.total, (.players|length)'
   # → 59, 50   (page 2 returns the remaining 9)
   ```

5. UI checks:
   - Arbiter: tournament → Players → Search modal. Leave name empty, type
     `Altbach` in Club → 59 results paginated (50 on page 1, 9 on page 2,
     last page reachable). Type `Wolf` + `Altbach` → exactly two rows.
     Type `Mu` alone → 366 total, pages 1–8 all reachable.
   - Self-registration: public tournament page → "Find my DSB profile".
     Same behavior, same fixed page size 50, every page reachable.

## Files touched

- `prisma/migrations/<new>/migration.sql` (new)
- `src/app/api/rating-lists/search/route.ts`
- `src/app/api/public/dwz/search/route.ts`
- `src/lib/rating-lists/dwz-search.ts`
- `src/components/tournament/player-search-modal.tsx`
- `src/components/public/registration-form.tsx`
- `src/components/ui/pagination-controls.tsx` (new)
- `messages/de.json`, `messages/en.json` (new keys)
- `src/app/api/rating-lists/__tests__/search-route.test.ts` (new)
- `src/lib/rating-lists/__tests__/dwz-search.test.ts` (extended)

## Out of scope

- Bulk "add all from club" feature.
- Sort-by-rating option — keeping alphabetical; pagination solves the
  truncation concern.

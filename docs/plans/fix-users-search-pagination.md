# Add pagination to `/api/users/search` (collaborator search)

## Context

Commit `6df958c` fixed silent truncation in `/api/rating-lists/search` and `/api/public/dwz/search`: both endpoints had a hard `take: 50` cap with no pagination, so a 59-player club returned by name-ASC sort dropped 7 records past position 50, and the user could not find them. The fix introduced reusable building blocks:

- `src/lib/pagination/pagination-state.ts` — `getPaginationState()`, `getPostInsertPage()` (pure helpers, fully tested).
- `src/components/ui/pagination-controls.tsx` — `<PaginationControls>` Prev/Next + page indicator (already i18n-wired via `pagination.*` keys in `messages/{de,en}.json`).
- API shape: `?q=…&limit=50&offset=N` → `{ entries, total }`, max page 8 (`offset` capped at 350 → 400 results).

A sweep across the codebase found one remaining instance of the **exact same bug pattern** (search against a large pool with a silent hard cap):

**`src/app/api/users/search/route.ts:31`** — `take: 10` cap, no pagination, sorted `name asc`. Used by the collaborator search dropdown (`src/components/tournament/collaborators-config.tsx:69`) to find arbiters/admins by name or email. In an installation with more than 10 matching arbiters, the dropdown silently drops anyone past the alphabetical 10th — same UX failure as the original 50-row cap on rating lists.

In-tournament lists (players, teams, registrations, result-submissions, exports) are intentionally **out of scope**: per user rule, those are bounded by tournament size (≤500) and may stay unpaginated. Pairing engines and exports also legitimately depend on full datasets — paginating them would require a fetch-all mode and is not warranted.

## Goal

Paginate `/api/users/search` and its single consumer using the same shape and components introduced in 6df958c, so behavior, tests, and i18n strings line up with the prior fix.

## Files to change

### API
- **`src/app/api/users/search/route.ts`** — accept `limit` (1..50, default 10) and `offset` (≥0, capped to keep `offset+limit ≤ 400`); run a parallel `db.user.count` for the same `where`; return `{ entries, total }` instead of a bare array. Keep the `q.length < 2` short-circuit, but return `{ entries: [], total: 0 }` for shape consistency. Mirror the validation+clamp pattern in `src/app/api/rating-lists/search/route.ts:30-70`. Also accept `excludeIds=u2,u3` so callers can drop already-added users on the server side — keeps the pager `total` accurate and prevents phantom pages where the dropdown reads "no arbiters found" while the pager still shows a non-zero count. Caller's own ID is always excluded; the param is additive.

### Client
- **`src/components/tournament/collaborators-config.tsx`**
  - State: add `page`, `total`, change `searchResults` typing to match new shape.
  - Update the debounced `useEffect` to send `limit=10&offset=(page-1)*10` plus a stable, sorted `excludeIds=…` derived from the current collaborator list. Parse `{ entries, total }`. Drop the old client-side `existingIds` filter — server-side exclusion now handles it.
  - Reset `page` to 1 whenever `searchQuery` changes.
  - On successful `addCollaborator`, use `getPostInsertPage(page, 10, total - 1)` to land on a populated page (or clear results when 0 left). With server-side exclusion, `total - 1` matches what the next fetch will report, so this prediction is now exact.
  - Render `<PaginationControls page={page} pageSize={10} total={total} onPageChange={setPage} />` below the results dropdown; component already hides itself when `totalPages ≤ 1`.

### Tests
- **`src/app/api/users/search/__tests__/search-route.test.ts`** (new) — model on `src/app/api/rating-lists/search/__tests__/search-route.test.ts`. Cover:
  - `q.length < 2` → empty shape.
  - VIEWER → 403.
  - Default `limit=10`, default `offset=0`.
  - `limit` clamping (e.g. `limit=999` → 50; `limit=0` → 1).
  - `offset` clamping (`offset=500` rejected or capped so `offset+limit ≤ 400`).
  - Excludes the calling user via `id: { notIn: [user.id] }`.
  - Returns `total` independent of page slice.
  - Filters by `name` OR `email`, case-insensitive, only `ARBITER`/`ADMIN`.
  - `excludeIds=u2,u3` adds those IDs to `notIn` alongside the caller; trims blank entries; dedupes the caller's own ID; affects both `findMany` and `count`.
  - `q` is trimmed before being used in the `contains` filter (not just for the length check).

Existing tests in `src/lib/pagination/__tests__/pagination-state.test.ts` already cover the helpers — no change needed.

### i18n
No new keys: `pagination.*` strings (`previous`, `next`, `pageOf`, `results`) already exist in `messages/de.json` and `messages/en.json` from the prior fix.

## Page-size choice (10, not 50)

Stay at 10 per page. The dropdown is a compact UI element below an input field, not a full table — the prior fix used 50/page for dedicated modal tables (`PlayerSearchModal`, `DsbProfileSearch`), which have the vertical room. A 10-row dropdown stays consistent with the current visual size; only the silent-truncation bug needs fixing.

## Verification

1. `npm test -- src/app/api/users/search src/lib/pagination` — new route tests + existing helper tests pass.
2. `npm run lint` — clean.
3. Manual (`npm run dev`):
   - As an ADMIN, seed >10 ARBITER users with names that share a prefix (e.g. `Test Arbiter 01`..`Test Arbiter 15`).
   - Open a tournament's collaborators tab, type `Test` in the search box.
   - Expect: dropdown shows 10 results + "Page 1 of 2 · 15 results" pager. Click Next → remaining 5 visible.
   - Add the last visible row → dropdown re-fetches and shows the populated page (no empty pager flash).
   - As a VIEWER, hitting the endpoint directly returns 403.
4. Re-run the original repro from 6df958c on rating-list search to confirm no regression.

## Out of scope (documented for future reference)

- In-tournament lists (`/api/tournaments/[id]/{players,teams,registrations,result-submissions}`) — bounded ≤500, current behaviour is correct.
- Tournament export — needs full dataset by definition.
- Pairing engine player fetches — needs full dataset by definition.

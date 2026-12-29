# Player profile page: tournament view as a superset of the rating-list view

## Problem

`/public/players/[slugOrId]` renders three profile kinds (`canonical`, `stub`,
`rating-list`) from one page, but two spots branched either/or instead of
additively:

- **Stats strip**: rating-list profiles got 4 rating tiles (DWZ with index,
  Elo, Rapid, Blitz); tournament profiles got Tournaments/Games/Wins/Win-rate
  *instead* — even though the same person exists in the imported rating lists.
- **Identity strip**: title tag + club were rendered only for
  `kind === "rating-list"`.

Root cause: `resolvePlayerProfile` only fetched the merged rating-list `entry`
in the fallback branch, so canonical/stub kinds never had that data. The OG
image resolver already enriched all kinds — the page showed *less* than its own
OG card.

## Change

A player with tournament history now gets everything the rating-list view shows
(rating tiles, title, club) **plus** the tournament features. The
rating-list-only page renders unchanged. No schema change, no migration, zero
new i18n keys (reuses `ratingLookup.col*` + `playerProfile.*` labels).

1. **Resolver** (`src/lib/public/resolve-player-profile.ts`)
   - `entry: RatingListProfile | null` added to the `canonical` and `stub`
     union variants (`rating-list` keeps it non-null), fetched via the existing
     private `resolveRatingListProfile` — keyed off the **profileKey**, never
     the vanity slug.
   - Canonical branches fetch tournaments + entry in `Promise.all` (zero added
     latency); the stub branch fetches the entry only *after* the tournaments
     check so the OPT_OUT/erasure path still short-circuits before any
     rating-list query (pinned by an existing test).
   - Wrapped in React `cache()`: `generateMetadata` and the page both call the
     resolver per request; previously that double-ran the heavy
     `aggregateTournaments`. Net query count is lower than before.

2. **New pure module** (`src/lib/public/profile-stats.ts`)
   - `buildProfileStatTiles` — additive tile list: 4 rating tiles when any
     rating is known, 4 activity tiles when `tournaments > 0` (or when nothing
     else would render). Returns i18n keys + namespace, never text.
   - `mergeCurrentRatings` — entry (published lists) wins per type, last
     imported history point fills gaps; also resolves the DWZ index.
   - `formatWinRate`, `isRated` — extracted page math / shared 0-means-unrated
     convention.

3. **Page** (`src/app/public/players/[slugOrId]/page.tsx`)
   - Stats strip renders `buildProfileStatTiles(...)` — up to 8 tiles.
   - Title/club tags gate on `resolved.entry?.…` instead of the kind.
   - `historyKeys` prefer the entry's pkz **and** fideId for every kind, so a
     dsb-keyed player with a FIDE id gains the FIDE series + chips.
   - `currentRatings` (share text, embed badge picker, JSON-LD) use
     `mergeCurrentRatings`; JSON-LD title/club prefer the entry.
   - `generateMetadata` falls back to the entry/tournament name for stubs
     instead of the raw profile key.

Known micro-changes (accepted):

- A literal rating of `0` in a list row now renders "—" instead of `0`,
  matching the zero-is-unrated convention everywhere else
  (`formatDwzWithIndex`, badge loader).
- A rating-list profile whose current entry lacks a type that earlier imports
  carried (player dropped off that list) now shows the last imported value in
  that tile instead of "—" — consistent with the rating-history chart rendered
  right below it.

## Tests

- `src/lib/public/__tests__/profile-stats.test.ts` — 20 tests (tile
  composition incl. rating-list parity + email-stub + empty-canonical cases,
  win-rate math, rating merge precedence, `isRated`).
- `src/lib/public/__tests__/resolve-player-profile.test.ts` — canonical/stub
  now assert the attached entry (lookup keyed by profileKey, not slug), plus
  null-entry and email-key no-query cases; the OPT_OUT-short-circuit test is
  unchanged.
- e2e (`player-viral.spec.ts`): seeded canonical `fide-12345001` must render
  club "SK Berlin" + rating tiles + activity tiles together.
- QA checklist: `docs/qa/player-profile-superset.md`.

Deliberately untouched: OG route (already a superset), badge route, compare
page (its private duplicate of the entry lookup can be deduped in a follow-up),
`messages/*`.

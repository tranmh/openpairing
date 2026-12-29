# QA matrix — Player search merge + FIDE-type aware picker

Tracks manual verification for `docs/plans/player-search-merge-and-fide-type-aware-picker.md`. Every cell must pass before merge.

## Surfaces

- **S1** Add-player picker on individual-tournament players page (`/tournaments/<id>/players` → Add Player → Search rating list).
- **S2** Add-player picker on team-tournament players page (same modal — team tournaments add players to the tournament before assigning them to teams).
- **S3** "FIDE rating not on file — Standard used" amber warning when the tournament's preferred FIDE type is missing for a human.

## Cells

For each `(tournament fideRatingType × role × viewport × locale)` cell, confirm:

1. Type-filter dropdown defaults to **All Lists** (so DWZ-only and other-flavour humans surface too). Arbiter can narrow manually if their dataset is large. The default is intentionally not seeded from `tournament.fideRatingType` — the per-row rating-cell bolding and the on-Add picking already make the tournament's preferred flavour visible without filtering rows out.
2. Searching a name present in multiple rating lists returns **one row per human**, with one rating column per contributing list.
3. The rating column matching the tournament's preferred flavour is **bold** (font-semibold).
4. Clicking "+" (add) stores the matching FIDE rating into `ratingInternational` and the DWZ value (if present) into `ratingNational` — verify via the player edit form or Prisma studio.
5. When the preferred FIDE flavour is missing, the amber warning icon appears in the list-badges cell and the picked rating falls back through Standard → Rapid → Blitz.
6. Refining the search to a name in only one list still works (table shrinks to one rating column).
7. No axe-core WCAG 2 A/AA serious/critical violations.

### S1 — Individual tournament

| Tournament type | Role | 375 / de | 1280 / de | 1280 / en |
| --- | --- | --- | --- | --- |
| Standard | ARBITER-own | ☐ | ☐ | ☐ |
| Standard | ADMIN | ☐ | ☐ | ☐ |
| Rapid | ARBITER-own | ☐ | ☐ | ☐ |
| Rapid | ADMIN | ☐ | ☐ | ☐ |
| Blitz | ARBITER-own | ☐ | ☐ | ☐ |
| Blitz | ADMIN | ☐ | ☐ | ☐ |

### S2 — Team tournament

Confirm the same picker (`PlayerSearchModal`) opens from `/tournaments/<id>/players` (the modal is shared — teams add their players through the tournament roster first, then assign to teams via `<TeamForm>`).

| Tournament type | Role | 375 / de | 1280 / de | 1280 / en |
| --- | --- | --- | --- | --- |
| SWISS_TEAM (Standard) | ARBITER-own | ☐ | ☐ | ☐ |
| RR_TEAM (Blitz) | ARBITER-own | ☐ | ☐ | ☐ |
| KNOCKOUT_TEAM (Standard) | ARBITER-own | ☐ | ☐ | ☐ |

### S3 — Fallback warning

Seed a human with only `FIDE_STANDARD` in the rating lists, create a `FIDE_BLITZ` tournament, search the human, confirm:

- The Standard rating cell is bold (it's the picked fallback).
- The badges cell contains an amber ⚠ icon with tooltip "FIDE Blitz rating not on file — FIDE Standard used".

| Cell | de | en |
| --- | --- | --- |
| 1280 viewport, ARBITER-own | ☐ | ☐ |

## Automation

- **Vitest**
  - `src/lib/rating-lists/__tests__/search-merge.test.ts` — identity-key precedence, placeholder handling, merge semantics.
  - `src/app/api/rating-lists/search/__tests__/search-route.test.ts` — wire-shape regression (entries + hasMore, merged ratings).
  - `src/lib/i18n/__tests__/parity.test.ts` — new `playerSearch.refineHint` and `playerSearch.fideRatingMissing` keys are present in both locales.
- **Playwright** — `e2e/tests/ui/add-player-search.spec.ts` covers the Blitz and Standard happy paths against a real browser + DB (uses `insertRatingList` helper).

Manual cells cover Rapid, team tournaments, and the fallback warning that the automation doesn't reach.

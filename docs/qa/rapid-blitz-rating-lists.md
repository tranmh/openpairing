# QA — Rapid & Blitz FIDE rating lists

Manual checklist for the **Tournament setup form** (FIDE rating type select) and the **Update-Ratings dialog** (type-filtered list dropdown). Pair with the automated gates: `npm run lint`, `npm test`, the new `filter-by-type.test.ts`, and the updated `fide-cron.test.ts`.

Plan: `docs/plans/rapid-blitz-fide-rating-lists.md`.

## Test matrix

For each (role × page) cell, verify at viewports **375 px**, **768 px**, **1280 px** and locales **DE** + **EN** (cookie `NEXT_LOCALE=de|en`).

| Role × Page                                                  | Tournament setup `/tournaments/[id]/edit` | Players `/tournaments/[id]/players` (Update Ratings dialog) | Rating lists `/rating-lists`                |
| ------------------------------------------------------------ | ----------------------------------------- | ----------------------------------------------------------- | ------------------------------------------- |
| Anonymous                                                    | [ ] redirect → `/login`                   | [ ] redirect → `/login`                                     | [ ] redirect → `/login`                     |
| PLAYER                                                       | [ ] redirect / 403                        | [ ] read-only                                               | [ ] read-only table, no import controls     |
| ARBITER (own tournament)                                     | [ ] sees `fideRatingType` select          | [ ] dropdown filtered to FIDE_RAPID + NATIONAL/DWZ          | [ ] FIDE tab shows 3 buttons + dropdown     |
| ARBITER (not owner)                                          | [ ] read-only                             | [ ] not visible                                             | [ ] read-only table                         |
| ADMIN                                                        | [ ] sees + edits                          | [ ] dropdown filtered, "Show all" toggle works              | [ ] sees resync controls                    |
| SUPER_ADMIN                                                  | [ ] sees + edits                          | [ ] dropdown filtered                                       | [ ] sees system-level actions               |

## Tournament setup form — content checks

- [ ] When "Rated FIDE" is unchecked, the **FIDE rating type** select is hidden.
- [ ] Checking "Rated FIDE" reveals the select, defaulting to **Standard**.
- [ ] Three options: **Standard**, **Rapid**, **Blitz**. In DE they read **Standard**, **Schnellschach**, **Blitz**.
- [ ] Help-icon tooltip explains the field affects the "Update Ratings" dialog default.
- [ ] Save persists the value to the DB (refresh the page, value still selected).
- [ ] Switching to Rapid then unchecking "Rated FIDE" still persists the value; rechecking shows the previous value.
- [ ] On create-tournament, default is Standard (matches `Tournament.fideRatingType @default(FIDE_STANDARD)` in the schema).
- [ ] Copy tournament (`/api/tournaments/[id]/copy`) carries `fideRatingType` to the new tournament.
- [ ] Split tournament (`/api/tournaments/[id]/split`) carries `fideRatingType` to each subdivision.

## Update-Ratings dialog — content checks

(Prereq: import a FIDE_STANDARD list, a FIDE_RAPID list, a FIDE_BLITZ list, a NATIONAL or DWZ list. Create one Rapid tournament and one Standard tournament. Add players with `fideId` to both.)

- [ ] On the **Standard** tournament, the dropdown shows: FIDE Standard, National/DWZ lists (Rapid + Blitz hidden).
- [ ] On the **Rapid** tournament, the dropdown shows: FIDE Rapid, National/DWZ lists (Standard + Blitz hidden).
- [ ] On the **Blitz** tournament, the dropdown shows: FIDE Blitz, National/DWZ lists.
- [ ] When non-matching FIDE lists exist, **"Show all rating lists"** is appended at the bottom (italic muted style).
- [ ] Clicking "Show all rating lists" expands to the full list of all FIDE lists + national lists, and the bottom row becomes **"Hide non-matching lists"**.
- [ ] Clicking "Hide non-matching lists" collapses back to the filtered set.
- [ ] Picking the Rapid list on the Rapid tournament writes the Rapid rating into `Player.ratingInternational` (verify in `/api/tournaments/[id]/players` response).
- [ ] Player.ratingInternationalAtStart is **not** modified by this action (the freeze rule).
- [ ] If no FIDE lists of the tournament's type are imported yet, the dropdown still shows national/DWZ lists; only "Show all rating lists" surfaces the others.

## Cron / auto-sync — checks

- [ ] On startup with `FIDE_SYNC_TYPES` unset, server logs:  
  `[FIDE Sync] Cron scheduled: day 2 of month, 05:00 Europe/Berlin, types=FIDE_STANDARD,FIDE_RAPID,FIDE_BLITZ`
- [ ] On startup, if any of the three lists is missing or stale (≥35d), it is imported one after another (advisory lock serializes the three syncs).
- [ ] `FIDE_SYNC_TYPES=STANDARD` still restricts to Standard only (regression check — admins on bandwidth-constrained deployments).
- [ ] `FIDE_SYNC_ENABLED=false` still skips the cron entirely (opt-out still wins).

## Accessibility

- [ ] The `fideRatingType` select has a proper `<label htmlFor>` association.
- [ ] Keyboard navigation: Tab focuses the checkbox, then the select (when visible).
- [ ] Update-Ratings dropdown items have visible focus rings; Enter / Space activates.
- [ ] DE and EN locale switches show translated labels; no untranslated strings (`tournament.fideRatingType`, `player.showAllRatingLists`, `player.hideOtherRatingLists`, `tournament.fideRatingTypeHelp`).
- [ ] Axe-core (`@axe-core/playwright`) reports zero WCAG 2 A/AA violations on the tournament edit page and the players page with the dropdown open.

## i18n

- [ ] Run `npx vitest run src/i18n/__tests__/translations.test.ts` — passes (key-parity between DE and EN).
- [ ] New keys present in both: `tournament.fideRatingType`, `tournament.fideRatingTypeHelp`, `player.showAllRatingLists`, `player.hideOtherRatingLists`.
- [ ] Reuses existing `ratingList.standard`, `ratingList.rapid`, `ratingList.blitz` for option labels.

## Edge cases

- [ ] Existing tournament rows (pre-migration) have `fideRatingType = FIDE_STANDARD` (default backfill); the edit form shows Standard for them.
- [ ] Tournament with `ratedFide=false` but `fideRatingType=FIDE_RAPID` — the field is harmlessly ignored at runtime, no UI surface.
- [ ] Tournament copy + split routes carry `fideRatingType` to the new rows (verify by spot-checking after the operations).
- [ ] Mid-tournament FIDE-rating-type change: setting goes through but does **not** affect already-frozen `ratingInternationalAtStart`. Future "Update Ratings" runs use the new type.

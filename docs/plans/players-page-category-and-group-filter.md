# Players page: dual filter (CategoryConfig + Player.group)

## Context

The dashboard players page (`/tournaments/[id]/players`) has a "Group" filter dropdown that does an exact-string match `players.filter(p => p.group === groupFilter)` against the manually-set `Player.group` field (`src/components/tournament/player-table.tsx:672-674`). The dropdown options come from `Tournament.ageGroups` — a comma-separated string set in the tournament form.

Users defining U-categories (U12, U20, …) expect membership to be **auto-derived from `birthDate`**, the way the standings page does it via `CategoryConfig` rows + the predicate at `src/lib/category/filter.ts:13-38`. Today the players page is unaware of `CategoryConfig` entirely, so a U20 entry in the dropdown returns zero results unless someone has hand-tagged each player's `group` field — an expectation mismatch reported as a bug.

We can't drop `Player.group` either: it's load-bearing for Scheveningen ("A"/"B" boards), WAM (auto-assigned subgroups), split-tournament keys, and report grouping. So the fix is **both**: keep the manual `Player.group` filter and add an auto-derived `CategoryConfig` filter alongside, in one grouped dropdown, deduped where names overlap. Also surface distinct `Player.group` values dynamically (covers Scheveningen/WAM where `Tournament.ageGroups` may be empty but players still carry group tags).

No DB migration. Single dashboard surface. Public players page filter is out of scope (it has no filter today; flagged as a follow-up).

## Critical files

**Modify**
- `src/app/(dashboard)/tournaments/[id]/players/page.tsx` — fetch `categoryConfigs` + `sortingDisplay`, pass to `PlayerTable`.
- `src/components/tournament/player-table.tsx` — replace `groupFilter` state with `filterValue`; render grouped `Select` (categories + groups + dedup); apply correct predicate; show filtered-count caption when active.
- `src/lib/category/filter.ts` — extract `playerMatchesCategory(player, category)` predicate; have `filterStandingsByCategory` call it (no behavior change). The new predicate is then reusable from the players page.
- `messages/en.json`, `messages/de.json` — add `player.filterCategories`, `player.filterGroups`, `player.filteredCount` keys.

**Create**
- `src/lib/category/__tests__/predicate.test.ts` — TDD: cover AGE / AGE_MIN / RATING / null-birthDate cases on the extracted predicate.
- `src/lib/category/player-filter.ts` — pure helper `selectPlayersForFilter(players, filterValue, categories, sortingDisplay)` that handles `"all" | "cat:<id>" | "grp:<value>"`. Pure function → easy to unit test.
- `src/lib/category/__tests__/player-filter.test.ts` — tests for the helper, including dedup edge cases.
- `e2e/tests/ui/players-filter.spec.ts` — Playwright spec: tournament with U20 CategoryConfig + 2 players (born 2010 vs 2000) → select "U20" → only the 2010 player visible. Reuses `e2e/helpers` per memory.

**Reuse (do not duplicate)**
- `getPlayerRating(ratingNational, ratingInternational, sortingDisplay)` from `src/lib/pairing/converter.ts` — already imported by the standings page; use the same call site to compute the rating for the RATING category predicate.
- shadcn `Select` / `SelectGroup` / `SelectLabel` / `SelectItem` — already used in `player-table.tsx`. The grouped variant is the same component family.
- `CategoryConfig` Prisma include shape — copy from `src/app/(dashboard)/tournaments/[id]/standings/page.tsx:298-307` verbatim.

**Files to leave alone (verified safe)**
- `src/app/api/tournaments/[id]/rounds/route.ts` (Scheveningen/WAM logic) — reads `Player.group` for pairings; this fix doesn't change `Player.group` values.
- `src/components/tournament/player-form.tsx:351-352` (free-text group input), `player-table.tsx:530-567` (Scheveningen A/B toggle badge) — manual editing affordances unchanged.
- `src/lib/wam/wam-calculator.ts`, `src/app/api/tournaments/[id]/wam-groups/route.ts`, `backup.ts`, `copy/route.ts`, alphabetical/starting-rank reports — all read/write `Player.group`; untouched.

## Implementation steps

1. **Persist this plan.** Copy this file to `docs/plans/players-page-category-and-group-filter.md` (per repo convention, plans live there).

2. **TDD: extract `playerMatchesCategory` predicate.**
   - Write `src/lib/category/__tests__/predicate.test.ts` first with failing tests covering AGE, AGE_MIN, RATING, null `birthDate` (mirror existing `filter.test.ts` cases but on the per-player function).
   - Add `src/lib/category/predicate.ts` exporting `playerMatchesCategory(player: { birthDate: Date | null; rating: number }, category: { type: "AGE" | "AGE_MIN" | "RATING"; maxValue: number }): boolean`.
   - Refactor `filter.ts:13-38` to call `playerMatchesCategory` from the inner `.filter()`. Existing `filter.test.ts` must still pass — that's the regression check.

3. **TDD: write `selectPlayersForFilter` helper.**
   - Write `src/lib/category/__tests__/player-filter.test.ts` with cases:
     - `"all"` → returns input unchanged.
     - `"cat:<id>"` with AGE category → only players matching `playerMatchesCategory`.
     - `"cat:<id>"` with RATING category → uses `getPlayerRating(nat, int, sortingDisplay)`.
     - `"grp:U20"` → exact match on `player.group`.
     - Unknown filter value → returns input unchanged (graceful fallback).
     - CategoryConfig name "U20" overlaps with `ageGroups` "U20" → dedup helper drops the manual entry.
     - Distinct `Player.group` values not in `Tournament.ageGroups` → still surfaced in the manual section (Scheveningen / WAM coverage).
   - Add `src/lib/category/player-filter.ts` with two exports:
     - `buildFilterOptions(categories, ageGroups, players)` → `{ categories: CategoryOption[]; groups: string[] }` (deduped).
     - `selectPlayersForFilter(players, filterValue, categories, sortingDisplay)` → `Player[]`.

4. **Wire the page.** In `src/app/(dashboard)/tournaments/[id]/players/page.tsx`:
   - Add `sortingDisplay: true` and `categoryConfigs: { orderBy: [{ type: "asc" }, { priority: "asc" }], select: { id: true, type: true, name: true, maxValue: true } }` to the Prisma `findUnique` include.
   - Pass `categories={tournament.categoryConfigs}` and `sortingDisplay={tournament.sortingDisplay}` to `<PlayerTable />`.

5. **Update `PlayerTable`.** In `src/components/tournament/player-table.tsx`:
   - Extend `PlayerTableProps` with `categories: { id: string; type: CategoryType; name: string; maxValue: number }[]` and `sortingDisplay: SortingDisplay`.
   - Replace `groupFilter` state with `filterValue` (string, default `"all"`).
   - Replace `filteredByGroup` `useMemo` to call `selectPlayersForFilter(players, filterValue, categories, sortingDisplay)`.
   - Replace the `Select` JSX (lines 737-749) with a grouped variant: section "Categories" (auto), section "Groups" (manual). Use `SelectGroup` + `SelectLabel`. Hide the whole control when `categories.length === 0 && manualGroups.length === 0`.
   - Add a small caption below the table when `filterValue !== "all"`: "{categoryOrGroupName} ({n} players)" — mirrors `standings/page.tsx:633-640`. New i18n key `player.filteredCount`.

6. **i18n.** Add to `messages/en.json` and `messages/de.json`:
   - `player.filterCategories` → "Categories" / "Kategorien"
   - `player.filterGroups` → "Groups" / "Gruppen"
   - `player.filteredCount` → "{name} ({count} players)" / "{name} ({count} Spieler)"

7. **E2E test.** Create `e2e/tests/ui/players-filter.spec.ts`:
   - Login as ARBITER, create Swiss tournament.
   - POST one CategoryConfig `{ type: "AGE", name: "U20", maxValue: 2007 }` (year 2026 - 20 + 1).
   - Add 2 players via API: A born `2010-05-01`, B born `2000-05-01`.
   - Open `/tournaments/{id}/players`, click "U20" in filter, assert only player A's row visible.
   - Switch to a manual group filter (set `Tournament.ageGroups = "Open"`, set player B's group = "Open"), select "Open" → only B visible.
   - Reuses `e2e/helpers` and `e2e/fixtures/base.ts` per repo memory.

8. **UI/UX QA matrix** (run before merge per memory):
   - **Roles**: ADMIN viewing any tournament; ARBITER viewing own tournament; VIEWER (read-only) — same dashboard players page renders.
   - **Tournament types**: SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM, WAM, KNOCKOUT, KNOCKOUT_TEAM (verify dropdown renders correctly for each — WAM should show its auto-assigned A/B/C in the manual section; ROUND_ROBIN with `rrMode="scheveningen"` should show A/B in manual).
   - **Viewports**: desktop (1280), tablet (768), mobile (375). Filter control is in the toolbar `flex flex-col sm:flex-row` — verify stacking on mobile.
   - **Locales**: DE (default), EN. Both section labels render. Caption translates correctly.
   - **A11y**: run `axe` against the page in both locales. Verify keyboard navigation enters/exits the grouped Select; section labels are announced as group headers.
   - **Sceptical sweep**: empty-state when filter returns 0 players (table should show "no players match" not stay empty); selecting a deleted/missing CategoryConfig falls back to "all"; filter resets cleanly when the user clears it.
   - **Print**: dropdown is `print:hidden`; printed output reflects the filtered set; caption (with category name + count) prints so the sheet is self-explanatory.

## Out of scope (follow-ups)

- **Public players page filter** (`/public/tournaments/[slugOrId]/players`) currently has no filter at all. Adding the same dual filter there is a follow-up if requested.
- **URL persistence** of the filter (`?category=…` / `?group=…`) — standings does this; players page can adopt later for shareable links.
- **Bulk-assign tool** to set `Player.group` from a CategoryConfig membership snapshot (useful if a user really wants the manual field populated). Not needed for the bug fix.

## Verification

- `npm test src/lib/category` — predicate + player-filter + existing standings filter tests all green.
- `npm run lint` — clean.
- `npm run dev`, navigate to a tournament with both `CategoryConfig` (U20) and `Tournament.ageGroups` ("Open, Senior") configured; confirm dropdown shows two sections, dedup works, selection filters correctly, count caption appears.
- `npm run test:e2e:ui -- players-filter.spec.ts` — green.
- Switch locale to DE via the language switcher; reload `/tournaments/{id}/players`; confirm "Kategorien" / "Gruppen" labels render.
- Manual a11y check: tab into the toolbar, open the Select with Space, navigate with Arrow keys, confirm group labels are announced (VoiceOver / NVDA).

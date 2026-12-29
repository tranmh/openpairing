# Knockout Tournament System — Finish-Up (Delta Plan)

> **Status: IMPLEMENTED.** All seven gaps shipped on `knockout-finish-up`.
> Commits: `b155274` (Gap 5), `2c18416` (Gap 3), `fc0fe27` (Gap 4),
> `0c71aa6` (Gap 6), `d888f56` (Gap 1), `970169b` (Gap 7), `17b7e5b` (Gap 2).
> KNOCKOUT_TEAM + DOUBLE_ELIMINATION is refused at the route with i18n
> `doubleEliminationTeamNotImplemented` — wiring it requires extending
> `team-knockout.ts` with a parallel double-elim helper plus a
> board-pairing strategy for inter-bracket drops; tracked as a
> follow-up rather than a blocker for this finish-up pass.

## Status of original plan

Phases 1–6, 7a/7b/7c, plus most of Phase 5 and parts of 9–10 from the original plan are **already shipped**:

- Schema migration `20260406194806_add_knockout_tournament_type` (TournamentType `KNOCKOUT`/`KNOCKOUT_TEAM`, `KoBracketFormat`, `KoSeedingMethod`, all `ko*` fields on Tournament/Round/Pairing/TeamPairing).
- Library `src/lib/knockout/` — types, bracket, seeding, advancement, ranking, ko-calculator, team-knockout, index. **129 unit tests passing.**
- Validation: `KNOCKOUT`/`KNOCKOUT_TEAM` + the four `ko*` fields in `src/lib/validations/tournament.ts`.
- Tournament form: `knockoutSettings` section, rounds-field hidden for KO, KO entries in type select.
- Rounds API (`src/app/api/tournaments/[id]/rounds/route.ts`): single-elim flow incl. byes, multi-game match aggregation, optional 3rd-place match, COMPLETED detection — for both `KNOCKOUT` and `KNOCKOUT_TEAM`.
- Standings API + dashboard standings page dispatch to `calculateKoStandings` / `calculateTeamKoStandings`.
- Pairings dashboard page renders `<KnockoutView>`; component has bracket-tree tab, round selector, generate-next-round button.
- `BracketTree` component with `LOSER` / `GRAND_FINAL` labels.
- i18n: `KNOCKOUT` and `KNOCKOUT_TEAM` tournament-type labels in DE+EN.
- Backup serialization includes all KO fields.
- E2E specs: `knockout.spec.ts`, `knockout-team.spec.ts`, `knockout-standings-page.spec.ts`.

This plan only covers the remaining gaps.

---

## Gap 1 — Double Elimination not wired in rounds API *(biggest gap — original Phase 8)*

`src/lib/knockout/advancement.ts` exports `advanceDoubleElimination()` and `createGrandFinalSlots()`, with passing tests, but `src/app/api/tournaments/[id]/rounds/route.ts` only handles `koBracketType: "WINNER"` (+ optional `THIRD_PLACE`). Selecting `DOUBLE_ELIMINATION` in the form silently runs single-elim.

- When `tournament.koBracketFormat === "DOUBLE_ELIMINATION"`, after each WINNER round create a matching `LOSER` round; on the final two players emit `GRAND_FINAL`.
- Loser-bracket rounds get their own incremented `roundNumber` with `koBracketType="LOSER"` and `koRoundIndex` 0..n; do not share `roundNumber` with winner rounds.
- All round creation in a single `db.$transaction`.
- ~~No bracket reset on grand-final loser~~ — **shipped as opt-in** via `tournament.koGrandFinalMode` (`SINGLE_FINAL` default, `BRACKET_RESET` available). See `src/lib/knockout/round-dispatch.ts:planGrandFinalAdvancement`.
- Tests: extend `e2e/tests/lifecycle/knockout.spec.ts` with one full 8-player double-elim run.

## Gap 2 — `MANUAL` seeding has no UI *(original Phase 7d)*

Form lets the user pick `koSeedingMethod = MANUAL`, but `src/components/pairing/seeding-editor.tsx` was never created. Today `MANUAL` falls through to `startingRank` (whatever `Player.startingRank` happens to be — confusing).

- Add `<SeedingEditor>` shown on the pairings page when `tournament.koSeedingMethod === "MANUAL"` AND no rounds exist yet.
- Drag-reorder list via `@dnd-kit` (already installed). Persist by writing `Player.startingRank` (1..N) before round 1.
- Quick-action buttons "Apply by rating" and "Randomize". Preview resulting bracket matchups using `standardBracketSeeding()` + `generateBracketFromPlayerIds()`.

## Gap 3 — Tournament copy/split lose KO config

`src/app/api/tournaments/[id]/copy/route.ts:50-105` omits `koBracketFormat`, `koGamesPerMatch`, `koSeedingMethod`, `koThirdPlaceMatch`. Same in `split/route.ts`. Copying or splitting a KO tournament loses bracket config.

- Add the four fields to both copy and split.
- Regression test in each route's `__tests__/` that copying a KO tournament preserves bracket config.

## Gap 4 — JSON restore round-trip

`src/lib/backup.ts` already serializes the KO fields, but `restore/route.ts` may not write `koBracketType` / `koRoundIndex` / `koBracketSlot` / `koMatchNumber` back on rebuild.

- Verify and fix.
- Vitest: `backup → restore → backup` on a KO tournament fixture; assert equality of the relevant fields.

## Gap 5 — i18n sweep for round labels

`getKoRoundLabel()` returns English literals ("Round of 16", "Quarter-Final", "Semi-Final", "Final", "3rd Place", "Grand Final"); `src/components/pairing/bracket-tree.tsx:57` hardcodes `"Losers Bracket"` / `"Grand Final"`.

- Add keys under `knockout.*` in `messages/{de,en}.json`.
- Switch `getKoRoundLabel()` and `bracket-tree.tsx` to consume translations.
- The existing i18n-parity vitest enforces DE/EN parity automatically.

## Gap 6 — Refuse / handle non-applicable surfaces

- **TRF export** (`src/lib/export/trf-export.ts`): TRF is FIDE-Swiss-only; refuse for `KNOCKOUT`/`KNOCKOUT_TEAM` with a clear i18n 400 error.
- **TRF import** when `system-of-pairing` indicates KO: reject with a clear i18n error (don't silently downgrade to SWISS).
- **Excel reports** (`src/lib/reports/`, `src/lib/export/excel.ts`): crosstable is meaningless for KO — refuse with a clear "use the bracket view" message for now (rendering a bracket sheet is a follow-up).
- **DWZ XML export**: refuse cleanly for KO types.

## Gap 7 — BracketTree double-elim layout

After Gap 1 lands, verify `<BracketTree>` actually lays out two stacked brackets (winner above, loser below) plus a grand-final connector. Layout work falls out of the new data shape.

---

## Out of scope (parked)
- ~~Bracket reset on grand-final loser~~ — shipped as opt-in (`koGrandFinalMode = BRACKET_RESET`). See `src/lib/knockout/round-dispatch.ts`.
- More than 2 games per match in the UI (already supported up to 6 in API/lib).
- Tiebreak-chain cascade for the grand final itself (currently surfaces `koMatchTiedNeedsResolution` 400; cascading like W/L brackets is a follow-up).

## Implementation order
1. **Gap 5** (i18n) — ~1 hr, unblocks every other UI change.
2. **Gap 3** (copy/split) — ~30 min, regression fix.
3. **Gap 4** (restore round-trip) — ~1 hr, regression fix.
4. **Gap 6** (refuse/handle exports) — ~2 hr, guard-rail patches.
5. **Gap 1** (double-elim wiring) — ~1 day, the real feature work.
6. **Gap 2** (manual seeding editor) — ~half day, drag-drop UX.
7. **Gap 7** (verify bracket layout) — fold into Gap 1 verification.

## Verification
- All existing 129 unit + 3 e2e specs stay green.
- New: 8-player double-elim full run, copy preserves KO config, restore round-trip vitest.
- Manual: create KO with `MANUAL` seeding → drag-reorder → generate round 1 → bracket reflects manual order.
- `npm run build && npm run lint && npm test && npm run test:e2e:api`

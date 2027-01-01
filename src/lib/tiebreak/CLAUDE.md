# src/lib/tiebreak

Modular tiebreak system. Each tiebreak is a pure function registered in a registry; the calculator runs the registered chain against a shared context.

## How to add a tiebreak

1. Pick the tiebreak name + Prisma enum value (`TiebreakType` in `schema.prisma`). Add the enum value via a migration if new.
2. Create the function: `src/lib/tiebreak/<name>.ts` exporting `(context: TiebreakContext, player: Player) => number`.
3. Register in `registry.ts` under the `TiebreakType` key.
4. If the tiebreak applies to team standings, mirror in `team-<name>.ts` + register in `team-registry.ts` using `TeamTiebreakContext`.
5. Tests: `__tests__/<name>.test.ts` — cover the common case, the edge case (zero opponents, all draws, no decisive games), and a real-world fixture if one exists.
6. Wire into the UI selector + i18n keys if it's user-configurable. Author the keys in `messages/de.json` + `messages/en.json`, then propagate to all 31 locales — the i18n parity test fails if any bundle is missing a key.

The "skill" version of this flow lives at `.claude/skills/add-tiebreak/SKILL.md`.

## Files

- `registry.ts`, `team-registry.ts` — type → function maps
- `calculator.ts`, `team-calculator.ts` — orchestration
- `context.ts`, `team-context.ts`, `types.ts`, `team-types.ts` — shared context + types
- Individual tiebreaks: `buchholz.ts`, `sonneborn-berger.ts`, `koya.ts`, `progressive.ts`, `direct-encounter.ts`, `performance.ts`, `board-performance.ts`, `simple.ts`, `score.ts`
- Team tiebreaks: `team-tiebreaks.ts`, `team-berlin.ts` (TEAM_BERLIN; `berlinMatchCount` is also the knockout tiebreak's Berlin count)
- `team-ranking.ts` — `rankTeamStandings`, the pure ranking of `calculateTeamStandings` (no DB)
- Real-season differential harness: `__tests__/league-real-seasons.test.ts` (published tables), `__tests__/league-schedule.test.ts` (schedule invariants), replay helper `__tests__/league-fixture.ts`, fixtures `__tests__/fixtures/real/{schachbundesliga,nuliga}/` + `crafted/` (refresh: `scripts/fetch-league-fixtures.ts`). A difference to a published table must be listed in `expectations.json` → `knownDifferences` and written up in `docs/plans/team-leagues-diff-findings.md`.
- `withdrawal.ts`, `withdrawal-cutoffs.ts` — what a withdrawn entrant keeps of the points not won at the board, **shared by individual and team standings**: everything before the withdrawal; in a round of a schedule written in one go — the round-robin family (ROUND_ROBIN, RR_TEAM, a round-robin stage) unless `rrMode` is manual, or the WAM group phase, and not a round made by hand (no row with `isManual = false`; `isScheduledRound`, open issues A18) — nothing after the last appearance; every other round (Swiss, knockout, Swiss team, knockout team, manual round robin, rounds made by hand) is paired one at a time and every row counts. Loaders pass the tournament's `rrMode` (required in `ScheduleTournament`) and spread `SCHEDULED_ROUND_INCLUDE` / `_SELECT` into their round query. The rule runs once over entrant rows (`entrantCreditCutoffs`); the player adapter (`unplayedCreditCutoffs`, `creditsUnplayed`) and the team adapter (`teamUnplayedCreditCutoffs`, `teamMatchCredits`: a team appeared when a board was played at the board or its player won one by forfeit against a seated opponent; a board facing an empty seat or a 0-0 match without boards proves nothing; a bye or a match not come to credits neither match nor board points) say who appeared. `buildContext` / `buildTeamContext`, the progress tables, WAM and the TRF writer apply it; never fold a withdrawn entrant's byes / forfeits without it.

- `round-points.ts` — `rowPoints`: the one source of a row's table points. A Swiss encounter (several games per round, `RoundData.encounter`) scores by the tournament's encounter rules, every other round by `pairingsAccordingTo`; never call `getPlayerScore` for table points directly. `encounter-difference.ts` = ENCOUNTER_GAME_DIFFERENCE, put before the configured chain by `calculateStandings` (docs/plans/swiss-encounters.md).

## Commands

```bash
npx vitest run src/lib/tiebreak
npx vitest run src/lib/tiebreak/koya.test.ts
```

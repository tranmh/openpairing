# Type conversion before round 1 keeps pairing with the old system

## Context

Arbiter Alex creates a Swiss tournament via the wizard, converts it to round-robin before round 1 using the "Convert" button, and notices in round 2 that pairings are still Swiss.

**Root cause (confirmed by reading the code, not yet by a test):**

- `POST /api/tournaments` eagerly creates a `Stage` row with `pairingSystem = SWISS` (`src/app/api/tournaments/route.ts:170`, `src/lib/stages/ensure-stage.ts:51-63`).
- `convertType` only writes `tournament.type` plus reset fields; the stage is untouched (`src/app/api/tournaments/[id]/route.ts:239-243`).
- Round generation dispatches on `activeStage.pairingSystem`, not `tournament.type` (`src/lib/pairing/round-generation/prelude.ts:103-106`, `src/app/api/tournaments/[id]/rounds/route.ts:26-33`).
- The self-heal only runs when no stage exists at all.

The overview shows "Round Robin" after converting, so the switch looked successful. Every tournament created via POST since 2026-07-25 and converted afterwards is affected (regression from `ad528727`).

**User decisions:**

- Allow conversion before round 1 within a family: individual (SWISS, ROUND_ROBIN, WAM, KNOCKOUT) and team (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM). No individual ↔ team.
- Once rounds exist: hard block.
- Code fix only; Alex's running tournament is not repaired.
- Planning by Fable, implementation by Opus agents.
- Code, comments, commit messages, plan doc: English. User-facing strings stay i18n (de + en authored, 31 locales).

## Execution model

- Create a git worktree first (mandatory per CLAUDE.md); all work happens there.
- Commit this plan as `docs/plans/convert-type-stage-sync.md`.
- Part A: one Opus agent (`model: opus`), working in the worktree. Fable verifies the red output and the green run, then commits.
- Part B: a second Opus agent after Part A is committed. Fable reviews the diff at the end.
- Two separate commits so the urgent part can ship on its own.

## Part A — Hotfix (the reported bug)

**Red**

1. New unit test `src/app/api/tournaments/[id]/__tests__/convert-type-stage-sync.test.ts`. Reuse the mock pattern from `put-type-and-rounds-guard.test.ts`, adding `stage` / `stageGroup` to the tx mock.
   - SWISS → `convertType` ⇒ expects `tx.stage.update` with `pairingSystem: "ROUND_ROBIN"`, `rounds: n-1`, `config: {}`.
   - Same for ROUND_ROBIN → SWISS and SWISS_TEAM ↔ RR_TEAM.
2. New e2e API spec `e2e/tests/api/arbiter-round/convert-type-pairing.spec.ts` (Alex's scenario, real DB).
   - Create SWISS (`driver.createTournament`), add 6 players (`addPlayersBulk`), `PUT {action:"convertType"}`, then `generateRound`.
   - Expect 5 rounds at once (Berger), everyone meets everyone exactly once, and `GET /api/tournaments/:id/stages` shows stage 0 = `ROUND_ROBIN`.
   - Reverse direction RR → SWISS: exactly one round.
3. Run both and record the failures. This is the proof the bug exists.

**Green**

1. New helper `syncImplicitStageToType(tx, tournament)` in `src/lib/stages/ensure-stage.ts`:
   - Loads the tournament's stages.
   - Exactly one non-playoff stage ⇒ set `pairingSystem = stageSystemForTournamentType(type)` (`src/lib/stages/mapping.ts`), `rounds = tournament.rounds`, `config = {}`, and delete that stage's `StageGroup` rows.
   - No stage ⇒ no-op (the lazy self-heal creates it correctly).
   - Several stages ⇒ throw `StageError`.
2. `convertType` calls the helper inside the existing transaction after `tx.tournament.update`. Multi-stage pipelines are rejected with 400 and a new message.
3. Self-heal for tournaments already converted but not yet paired, in `resolveOrCreateActiveStage`: single stage, no non-PENDING round, `stage.pairingSystem !== stageSystemForTournamentType(tournament.type)` ⇒ call the helper. Own unit test in `src/lib/stages/__tests__/`.
4. Update the comments in `prelude.ts:88-93` and `rounds/route.ts` (the "stage mirrors type" assumption is now actively enforced).

## Part B — Conversion within the family

**Red:** extend the Part A tests with `targetType`.

- Unit: every allowed pair syncs the stage; individual ↔ team ⇒ 400; same type ⇒ 400; existing round ⇒ 400.
- E2E: one case each for SWISS → KNOCKOUT, SWISS → WAM, SWISS_TEAM → KNOCKOUT_TEAM, followed by generating round 1.

**Green**

1. Pure function `planTypeConversion(from, to, ctx)` in a new `src/lib/tournament-conversion.ts`, with its own unit tests:
   - Allowed targets via `isTeamTournament` from `src/lib/tournament-types.ts`.
   - Returns the `resetFields`. The four existing branches move here unchanged.
   - New for KO targets: `koBracketFormat`, `koSeedingMethod`, `koGamesPerMatch` set to the wizard defaults; KNOCKOUT_TEAM single-elimination only.
   - New for WAM: group size (`boardCount`) set to its default.
   - Leaving KO/WAM clears their fields.
   - Take the defaults from `src/lib/validations/tournament.ts` and the wizard; do not invent new ones.
2. `convertType` accepts an optional Zod-validated `targetType`. Without it the current toggle behaviour stays, so existing clients and the MCP tool keep working.
3. `src/components/tournament/convert-type-button.tsx`: target-type picker in the dialog (all family types except the current one), send `targetType`. Update `convert-type-button.test.ts`.
4. Plain PUT with a type change: new accurate error key `typeChangeUseConvert` instead of the misleading `cannotConvertWithRounds` (`[id]/route.ts:302-307`). Update the existing test and the hint assertion in `e2e/tests/ui/arbiter-round/settings-ux.spec.ts`.
5. i18n: `typeChangeViaConvertHint`, `convertDescription` and the new keys authored in `de` + `en`, propagated to all 31 locales.
6. MCP: add `targetType` to `convert_tournament_type` in `src/lib/mcp/tools/tournaments.ts`, update the description in `src/lib/mcp/api-catalog.ts:272-274`, and the test in `src/lib/mcp/__tests__/tools/tournaments.test.ts`.
7. QA checklist `docs/qa/convert-type.md` for the changed dialog (matrix per `src/components/CLAUDE.md`).

No Prisma migration needed.

**Decisions made while implementing Part B**

- Knockout settings (entering or leaving KO / KO-team) are set to `tournamentDefaults`, the values the wizard sends with every tournament; `koTotalRounds` is cleared. KNOCKOUT_TEAM pins `SINGLE_ELIMINATION`.
- WAM group size: creation never sets `boardCount` for WAM (column default 1; the group draw falls back to 4), so entering and leaving WAM write `boardCount = 1`. Leaving WAM also resets the `wamKo*` columns to their column defaults.
- `rounds`: only an individual round-robin target recomputes it (`active players − 1`, as before). Every other target keeps it, like creation does; RR-team, WAM and both KO types derive their real length at round 1.
- Active FIDE mode refuses every conversion (FIDE mode is Swiss-only and ACTIVE can never return to NONE, so the settings form would reject the result forever). This also applies to the legacy toggle.
- A non-Swiss target deletes the tournament's PENDING rounds in the conversion transaction. They are placeholders from a Swiss bye request, a TRF import or a restore; only the Swiss generators reuse them, every other system collided on `(tournamentId, roundNumber)` and answered 500. The auto-backup keeps them.

## Verification

- `npx vitest run "src/app/api/tournaments/[id]" src/lib/stages src/lib/mcp src/components/tournament src/i18n`
- `npm run test:e2e:api` against a per-worktree throwaway DB; the new spec must be red before the fix and green after.
- `npm run test:e2e:ui -- settings-ux` for the dialog and hint text.
- `npm run lint` and `npm run build`.
- Manual on `npm run dev`: create SWISS, 6 players, convert to round-robin, pair ⇒ 5 Berger rounds.

## Notes

- Tournaments already paired with the wrong system (like Alex's) are deliberately not repaired.
- FIDE: switching before round 1 is permissible if announced to the players before the start and consistent with the invitation / federation registration. Answered from memory, not checked against the current handbook.

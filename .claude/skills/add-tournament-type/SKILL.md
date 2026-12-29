---
name: add-tournament-type
description: Use when adding a new TournamentType enum value. Covers the migration, pairing engine factory, UI selector, validations, exports, and the seven-types sweep. TRIGGER on tasks like "add <new tournament format>", "support <Scheveningen / Lichess Swiss-style / new pairing variant>".
---

# Add a TournamentType

This is a wide-impact change — every tournament-touching surface must handle the new variant.

## Steps

1. **Migration.** Add the enum value to `TournamentType` in `prisma/schema.prisma`. Author the migration with `npx prisma migrate dev --name add_tournament_type_<name>`. Surface the production-data impact in the PR per `prisma/CLAUDE.md` (existing rows unaffected, but make sure default value is sensible if any column references it).

2. **Type classification.** `src/lib/tournament-types.ts` is the single source of truth: add the value to `TOURNAMENT_TYPES` and `STAGE_SYSTEMS` (a compile-time check fails until you do), decide which family sets it joins (`TEAM_TYPES` / `INDIVIDUAL_TYPES`, plus `SWISS_TYPES`, `ROUND_ROBIN_TYPES` or `KNOCKOUT_TYPES` if any), and add its `STAGE_SYSTEM_BY_TOURNAMENT_TYPE` entry. Every predicate (`isTeamSystem`, `isKnockoutSystem`, …) follows from those sets; ESLint rejects inline `=== "TYPE"` checks elsewhere. Explicit allowlists such as `src/lib/resort-policy.ts` deliberately do NOT follow the sets — review them by hand.

3. **Pairing engine factory.** `src/lib/pairing/engine.ts` — add a dispatch arm for the new type. Either:
   - Reuse an existing engine (e.g., bbpPairings, Berger) with different parameters, or
   - Add a new engine file under `src/lib/pairing/` and wire it in

   Round generation: a `plan<X>()` / `persist<X>()` pair in `src/lib/pairing/round-generation/`, wired in `dispatch.ts`. The persist step is one `persistGeneratedRound` call (`persist-round.ts`), never a transaction of its own, plus a variant in `__tests__/persist-characterization/variants.ts` — see `src/lib/pairing/CLAUDE.md`.

4. **Knockout (only if applicable).** If the new type is a KO variant, see `src/lib/knockout/CLAUDE.md` for bracket/grand-final modes. Note: team KO is single-elim only.

5. **Validations.** `src/lib/validations/tournament.ts` (or wherever tournament-create schema lives) — make sure Zod accepts the new enum value and that any conditional fields (board count, time control rules, etc.) are validated correctly for it.

6. **UI selector.** Tournament-type picker in `src/components/tournament/` — verify it renders the new value. Add i18n labels in `messages/de.json` and `messages/en.json`, then propagate them to all 31 locale bundles (`messages/*.json`) — the i18n parity test fails on any missing key.

7. **Pairings UI.** `src/components/pairing/` — round generation, manual override, and import flows may need conditional logic.

8. **Tiebreaks.** `src/lib/tiebreak/registry.ts` + `team-registry.ts` — verify the registered tiebreaks still apply, or scope them by tournament type if not.

9. **Standings / reports.** `src/lib/reports/` — crosstable, statistics, column layout. If the new type changes how rounds or points are counted, update here.

10. **Exports.** `src/lib/export/` — Excel + TRF. TRF only supports certain Swiss variants; if the new type can't round-trip TRF, gate the export and surface an i18n error.

11. **Public surfaces.** `src/app/public/tournaments/[slugOrId]/` views + kiosk snapshots in `src/lib/kiosk/snapshots.ts`.

12. **Tests.**
    - Unit: `src/lib/pairing/__tests__/<engine>.test.ts` for the engine
    - E2E: `e2e/tests/api/tournaments/create-<type>.spec.ts` end-to-end create + round generation
    - i18n key-parity: confirm both locales updated

13. **Verify.**
    ```bash
    npx prisma generate
    npm test
    npm run lint
    npm run test:e2e:api
    ```

## Stage pipelines (multi-stage)

`StagePairingSystem` (`src/lib/stages/types.ts`) exists alongside `TournamentType` —
a multi-stage pipeline (Swiss→KO, Groups→KO, …) chains stages that each carry
their own pairing system rather than a single tournament-wide type. A new
`TournamentType` usually needs a stage-system mirror too: an engine entry in
`src/lib/stages/registry.ts` (the `StageEngine` for the new system) and a
`TournamentType` → `StagePairingSystem` entry in `STAGE_SYSTEM_BY_TOURNAMENT_TYPE`
(`src/lib/tournament-types.ts`, re-exported from `src/lib/stages/mapping.ts`; a
`Record` over all types, so a missing entry is a compile error, not a silent
fallback). Skip this only if the new type can never be a stage in a
pipeline; justify that concretely, same as any other exclusion.

## Cross-cutting reminder

Per root `CLAUDE.md`: every feature touching tournament setup, pairings, or rounds must cover all seven existing types — exclusions need a concrete justification (e.g., "DSB rules treat board order as binding"), not scope-minimization.

## See also

- `src/lib/pairing/CLAUDE.md` — engines, FIDE + DSB rules
- `src/lib/knockout/CLAUDE.md` — KO modes
- `src/lib/stages/registry.ts`, `src/lib/stages/mapping.ts` — stage-system registry + `TournamentType` mirror
- `prisma/CLAUDE.md` — migration ritual

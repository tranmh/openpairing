---
name: add-tiebreak
description: Use when adding a new chess tiebreak to src/lib/tiebreak/. Covers the function file, registry wiring, team-parallel mirroring, tests, and i18n keys. TRIGGER on tasks like "add a new tiebreak", "implement <Buchholz Cut N / Sonneborn-Berger variant / new tiebreak>", "add tiebreak option to the UI".
---

# Add a tiebreak

## Steps

1. **Decide on the enum value.** Check `prisma/schema.prisma` → `TiebreakType`. If a new value is needed, author a migration (`npx prisma migrate dev --name add_tiebreak_<name>`) and surface its production-data impact in the PR per `prisma/CLAUDE.md`.

2. **Create the function.** `src/lib/tiebreak/<name>.ts`:
   ```ts
   import { TiebreakContext } from "./context";
   import { Player } from "./types";

   export function <name>(ctx: TiebreakContext, player: Player): number {
     // pure function — no DB access here; the context already carries everything
   }
   ```

3. **Register it.** `src/lib/tiebreak/registry.ts` — add the mapping `TiebreakType.<NAME>: <name>`.

4. **Mirror for teams (if applicable).** If the tiebreak applies to team standings:
   - Create `src/lib/tiebreak/team-<name>.ts` using `TeamTiebreakContext` from `team-context.ts`
   - Register in `team-registry.ts`
   - Otherwise document in the function's JSDoc why team variant doesn't apply

5. **Tests.** `src/lib/tiebreak/__tests__/<name>.test.ts`:
   - Common case (typical round results)
   - Edge: zero opponents
   - Edge: all draws / no decisive games
   - Edge: bye / forfeit results
   - At least one fixture from a real producer if one exists in `__tests__/fixtures/real/<producer>/`

6. **UI wiring (if user-configurable).**
   - Tiebreak selector component picks up new enum values automatically — verify it renders.
   - Author i18n keys in `messages/de.json` and `messages/en.json` under the tiebreak namespace, then propagate them to all 31 locale bundles (`messages/*.json`).
   - Run the i18n key-parity vitest (`src/i18n/__tests__/translations.test.ts`) to confirm every locale matches `en.json`.

7. **Verify.**
   ```bash
   npx vitest run src/lib/tiebreak
   npm run lint
   ```

## Reference

- Existing implementations to model after: `koya.ts`, `sonneborn-berger.ts`, `buchholz.ts`
- Context shape: `context.ts`, `team-context.ts`
- Domain rules: `src/lib/pairing/CLAUDE.md` (FIDE C.04 + DSB Turnierordnung links)

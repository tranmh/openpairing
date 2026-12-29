# prisma — schema + migrations

## Production-data impact ritual (mandatory)

Before running **any** Prisma migration — even `migrate dev` in a worktree — state in the plan/PR:

1. **What survives** — which rows + which columns are preserved as-is
2. **What changes** — backfill rules, default values, type coercions
3. **Lock type + duration** — `ACCESS EXCLUSIVE` (rewrites) vs `SHARE UPDATE EXCLUSIVE` (most ALTER COLUMN ops). Anticipated duration on prod-sized data.
4. **Rollback path** — exact `prisma migrate resolve` / SQL to revert, or "no rollback, forward-fix only"

Surface this proactively, not after being asked.

## Authoring migrations

```bash
npx prisma migrate dev --name <descriptive_snake_case>
npx prisma generate     # after schema edits
```

- Migrations live in `prisma/migrations/<timestamp>_<name>/migration.sql`. Once authored, **don't edit** — they're in `permissions.deny`. New change = new migration.
- The generated Prisma client goes to `src/generated/prisma/` — also denied for direct edits. Always regenerate via `npx prisma generate`.

## Schema layout (`schema.prisma`)

- **Core models**: `User`, `Tournament`, `Player`, `Team`, `TeamMember`, `Round`, `Pairing`, `TeamPairing`, `BoardPairing`
- **Config models**: `TiebreakConfig`, `CategoryConfig`, `PrizeConfig`, `ReportLayout`
- **Key enums**:
  - `TournamentType` — `SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`, `SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`
  - `KoBracketFormat` — `SINGLE_ELIMINATION`, `DOUBLE_ELIMINATION` (per-tournament flag, not a separate `TournamentType`)
  - `KoGrandFinalMode` — `SINGLE_FINAL` (default), `BRACKET_RESET`
  - `GameResult`, `RoundStatus`, `TiebreakType`, `Role`

## Seed

```bash
npm run seed          # runs prisma/seed.ts via tsx
```

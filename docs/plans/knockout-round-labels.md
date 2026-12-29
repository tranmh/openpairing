# Knockout round labels: stable totals via three-source precedence

> **Status: IMPLEMENTED** (branch `worktree-ko-round-labels`)

## Problem

Single-elimination KO with non-power-of-2 player counts (21, 13, 9, 17, …)
labelled the **wrong** round as "Finale". The screenshot at
`Screenshot_2026-05-02_07-41-53.png` shows a 21-player tournament where R3 —
which is the round of 8 — carries the "Finale" label, when the bracket
actually still needs Quarter-Final, Semi-Final, and Final.

Two compounding bugs:

1. `KnockoutView` derived `totalKoRounds` from `winnerRounds.length`, i.e.
   the number of rounds that already exist. With 3 created rounds this gives
   `total=3` so R3 (`koRoundIndex=2`) is `roundsFromFinal=0` → "Final".
2. The same callsite then patched the label up with
   `Math.max(totalKoRounds, koRoundIndex + 1)`, which made R1 alone label as
   "Final", and labels then **shifted backward each time a new round was
   generated**. Surveys of the UI gave inconsistent labels at every save.

## Fix

Bracket size is fixed the moment R1 is generated:
`bracketSize = nextPowerOf2(N)`, `totalRounds = log2(bracketSize)`. We expose
that number to the UI through three sources, queried in order:

1. **Persisted** — `Tournament.koTotalRounds Int?`, written inside the R1
   creation transaction. Authoritative once R1 exists.
2. **Derived from R1 pairings** — `(matches + byes) * 2 = bracketSize`,
   `log2(bracketSize)`. Fallback for tournaments that pre-date the column
   (NULL) or were restored from older backups.
3. **`activePlayerCount` / `activeTeamCount`** — `ceil(log2(N))`. Only
   meaningful pre-R1 (e.g. seeding-preview, empty-bracket UI state).

The single helper `resolveKoTotalRounds(sources)` lives in
`src/lib/knockout/ranking.ts` and is the only place this logic exists.

## Migration impact

- **Schema:** add `koTotalRounds Int?` to `Tournament`. Migration
  `prisma/migrations/20260502055528_add_ko_total_rounds`.
- **DDL:** `ALTER TABLE "Tournament" ADD COLUMN "koTotalRounds" INTEGER;` —
  metadata-only on Postgres, brief `ACCESS EXCLUSIVE` flicker, no row
  rewrite, no extended lock.
- **Existing rows:** stay NULL. Source #2 (derive from R1) handles them so
  in-flight tournaments don't see a label regression.
- **Rollback:** `DROP COLUMN "koTotalRounds";` — no data loss because the
  column is purely a memoization of values derivable from R1 / player count.
- **Backup format:** added to backup payload (round-trippable via the
  existing `.passthrough()` zod schema). Old backups restore with the value
  NULL and Source #2 still labels them correctly.

## Tournament-type sweep

| Type             | Affected? | Notes |
|------------------|-----------|-------|
| `KNOCKOUT` (single)   | yes | R1 path persists `koTotalRounds`. |
| `KNOCKOUT` (double)   | yes (winner bracket only) | Loser/grand-final brackets already pass their own `total*Rounds` and are correct. |
| `KNOCKOUT_TEAM`       | yes | R1 path persists `koTotalRounds` from team count. |
| `WAM`                 | via `KNOCKOUT` | The WAM knockout phase is a KNOCKOUT stage after the WAM groups (2026-12-13, `docs/plans/open-issues-after-refactoring.md` A9); its round 1 goes through the individual knockout generator, which persists `koTotalRounds` like a `KNOCKOUT`. The stand-alone `src/lib/wam/knockout.ts` was deleted. |
| `SWISS`, `ROUND_ROBIN`, `SWISS_TEAM`, `RR_TEAM` | n/a | No KO labels. |

## Surfaces touched

- `src/lib/knockout/ranking.ts` — added `resolveKoTotalRounds` + `KoRoundsSources`.
- `src/lib/knockout/index.ts` — exports the new helper / type.
- `src/lib/knockout/__tests__/ranking.test.ts` — added `describe("resolveKoTotalRounds")` covering precedence, R1-derived inputs at all the odd-player edges (9, 13, 17, 21, 33), and the degenerate-fallback contract.
- `prisma/schema.prisma` — `koTotalRounds Int?` on Tournament.
- `prisma/migrations/20260502055528_add_ko_total_rounds/migration.sql`.
- `src/app/api/tournaments/[id]/rounds/route.ts` — sets `koTotalRounds` in both R1 paths (single-player KO + team KO). Uses `Math.log2(nextPowerOf2(N))` so the value is always an integer.
- `src/app/(dashboard)/tournaments/[id]/pairings/page.tsx` — fetches `tournament.koTotalRounds`, computes `koActiveEntrantCount` (player count for KO, team count for KNOCKOUT_TEAM), passes both to `KnockoutView`.
- `src/components/pairing/knockout-view.tsx` — accepts `persistedKoTotalRounds` + `activeEntrantCount`, derives R1 match/bye slot counts from `initialPairings`, calls `resolveKoTotalRounds(...)`. Drops the `Math.max(totalKoRounds, idx + 1)` hack at both label callsites.
- `src/lib/backup.ts` — round-trips `koTotalRounds` through backup/restore.

## Decision log

- **Why three sources, not just persistence?** Source #2 (R1-derived) keeps
  in-flight tournaments correct without a backfill migration; Source #3
  (player count) handles the seeding-preview case before any R1 exists.
  Combined, they preserve the no-data-loss / no-regression contract.
- **Why log2 of `nextPowerOf2`, not `ceil(log2)`?** The R1 path always
  enlarges to a power of 2 first (via `nextPowerOf2`), so `log2` is exact —
  no rounding ambiguity. Helps avoid a class of off-by-one bugs at exact
  powers of 2 (e.g. 16 → 4, not 5).
- **Why not derive from the round count after every advance?** That was the
  original bug. The bracket size is decided by R1 and stays decided; deriving
  it from the running round count makes labels reshuffle as the tournament
  progresses.

# Plan: Database Seed Script for Test Tournaments

## Context
No seed infrastructure exists. We need a seed script to populate the database with ~20+ tournaments in various states, types, and configurations, all prefixed with "TEST". This enables manual testing and development against realistic data.

## Step 0: Add WAM to TournamentType enum

Before seeding, WAM must be a first-class tournament type in the schema.

### Schema change (`prisma/schema.prisma`)
```prisma
enum TournamentType {
  SWISS
  ROUND_ROBIN
  SWISS_TEAM
  RR_TEAM
  WAM          // <-- add this
}
```

### Migration
```bash
npx prisma migrate dev --name add_wam_tournament_type
```

### Regenerate client
```bash
npx prisma generate
```

No other schema changes needed — WAM reuses existing models:
- `Player.group` for group assignment ("A", "B", "C"...)
- `Player.pointsAdd` for joker points (0, 50, 100, 150)
- Standard `Round` + `Pairing` for group round-robin pairings

## Files to Create/Modify

| File | Action |
|------|--------|
| `prisma/schema.prisma` | **Modify** - Add `WAM` to `TournamentType` enum |
| `prisma/seed.ts` | **Create** - Main seed script |
| `prisma/seed/players.ts` | **Create** - Player name/data pools |
| `prisma/seed/helpers.ts` | **Create** - Shared helpers (deterministic result generation, round creation) |
| `package.json` | **Modify** - Add `prisma.seed` config + `seed` script |

## Execution Approach
- Use `esbuild` (already a devDependency) via `node --import esbuild/register` to run TypeScript directly
- Add to `package.json`:
  ```json
  "prisma": { "seed": "node --import esbuild/register prisma/seed.ts" }
  ```
  ```json
  "scripts": { "seed": "npx prisma db seed" }
  ```

## Seed Script Design

### Cleanup
- Delete only tournaments with names starting with "TEST " (not all data!)
- Cascade deletes handle players, rounds, pairings, etc.

### Users (2)
- `seed-admin@test.com` (ADMIN) — owns ~half the tournaments
- `seed-arbiter@test.com` (ARBITER) — owns the other half

### Player Data Pool (`prisma/seed/players.ts`)
- ~80 realistic chess player names with ratings, titles, federations, birth dates, sex, clubs
- Deterministic — no randomness, fixed array
- Ratings span 1200–2650, mix of titled (GM/IM/FM/CM/WGM/WIM) and untitled
- Federations: GER, SUI, AUT, FRA, NED, CZE, POL, etc.

### Helpers (`prisma/seed/helpers.ts`)
- `pickResult(seed: number): GameResult` — deterministic result from a seed number (weighted: ~40% white wins, ~30% draws, ~25% black wins, ~5% forfeits/byes)
- `createRoundsWithPairings(...)` — creates rounds + pairings for individual Swiss/RR tournaments
- `createTeamRoundsWithPairings(...)` — creates rounds + team/board pairings for team tournaments
- `createWamRoundsWithPairings(...)` — creates WAM group-based RR pairings, merged into tournament rounds

### Tournament List (27 tournaments)

#### SWISS Individual (10)
| # | Name | Status | Players | Rounds | Notable Features |
|---|------|--------|---------|--------|-----------------|
| 1 | TEST Swiss Setup Empty | SETUP | 0 | 7 | No players, just config |
| 2 | TEST Swiss Setup With Players | SETUP | 12 | 7 | Players added, tiebreak config, not started |
| 3 | TEST Swiss In Progress R3 | IN_PROGRESS | 16 | 7 | 2 rounds COMPLETED, R3 PAIRED (NOT_PLAYED), published |
| 4 | TEST Swiss In Progress R1 | IN_PROGRESS | 10 | 5 | R1 IN_PROGRESS (some results entered) |
| 5 | TEST Swiss Completed | COMPLETED | 20 | 7 | All rounds done, categories (U18, U14, Senior), prizes |
| 6 | TEST Swiss Rapid Completed | COMPLETED | 12 | 5 | RAPID time control, JAVAFO engine |
| 7 | TEST Swiss Blitz In Progress | IN_PROGRESS | 24 | 9 | BLITZ, R5 of 9, BAKU acceleration |
| 8 | TEST Swiss With Registrations | SETUP | 6 | 7 | registrationOpen=true, 3 pending + 2 approved + 1 rejected registration |
| 9 | TEST Swiss Forbidden Pairs | IN_PROGRESS | 12 | 5 | 2 forbidden pairs, 1 excluded round, 1 withdrawn player |
| 10 | TEST Swiss Half Bye Completed | COMPLETED | 8 | 5 | pointsForBye=0.5, INT_THEN_NAT_RATING |

#### ROUND_ROBIN Individual (4)
| # | Name | Status | Players | Rounds | Notable Features |
|---|------|--------|---------|--------|-----------------|
| 11 | TEST RR Setup | SETUP | 6 | 5 | Standard RR, not started |
| 12 | TEST RR In Progress | IN_PROGRESS | 8 | 7 | R4 of 7, round schedules |
| 13 | TEST RR Rapid Completed | COMPLETED | 6 | 5 | RAPID, all done |
| 14 | TEST RR Blitz Completed | COMPLETED | 10 | 9 | BLITZ, RATING categories |

#### SWISS_TEAM (4)
| # | Name | Status | Teams | Boards | Rounds | Notable Features |
|---|------|--------|-------|--------|--------|-----------------|
| 15 | TEST Team Swiss Setup | SETUP | 4 | 4 | 5 | Teams + members created |
| 16 | TEST Team Swiss In Progress | IN_PROGRESS | 8 | 4 | 7 | R3 of 7, MATCH_POINTS_2_1_0 |
| 17 | TEST Team Swiss Completed | COMPLETED | 6 | 4 | 5 | All rounds, team tiebreaks |
| 18 | TEST Team Swiss Rapid | IN_PROGRESS | 4 | 6 | 3 | RAPID, 6 boards, R2 of 3 |

#### RR_TEAM (3)
| # | Name | Status | Teams | Boards | Rounds | Notable Features |
|---|------|--------|-------|--------|--------|-----------------|
| 19 | TEST Team RR Setup | SETUP | 4 | 4 | 3 | Not started |
| 20 | TEST Team RR In Progress | IN_PROGRESS | 6 | 4 | 5 | R3 of 5 |
| 21 | TEST Team RR Completed | COMPLETED | 4 | 4 | 3 | All rounds done |

#### WAM Mode (3)
WAM (Wizard of Algiers Mode) tournaments use groups (A, B, C...) with internal round-robins. The WAM logic lives in `src/lib/wam/`. Tournament type is `WAM`. Uses `Player.group` for group assignment and `Player.pointsAdd` for joker points (0, 50, 100, 150).

| # | Name | Status | Players | Groups | Notable Features |
|---|------|--------|---------|--------|-----------------|
| 22 | TEST WAM Setup | SETUP | 12 | 3 (A=4, B=4, C=4) | Players assigned to groups, no rounds yet |
| 23 | TEST WAM In Progress | IN_PROGRESS | 16 | 4 (A=4, B=4, C=4, D=4) | Groups A,B complete (3 rounds), C,D in progress (R2 of 3) |
| 24 | TEST WAM Completed | COMPLETED | 20 | 4 (A=6, B=6, C=4, D=4) | All groups done. Groups A,B had 5 rounds, C,D had 3 rounds. Mixed joker points. |

WAM seed details:
- Players sorted by effective rating (rating + jokerPoints) then assigned to groups via SERPENTINE
- `Player.group` set to "A", "B", "C", etc.
- Pairings generated per group using Berger RR schedule, merged into tournament rounds
- Board numbers are sequential across groups within each round
- Odd-sized groups get byes

#### Special/Large (3)
| # | Name | Status | Players | Rounds | Notable Features |
|---|------|--------|---------|--------|-----------------|
| 25 | TEST Swiss Large Completed | COMPLETED | 40 | 9 | Large tournament, published, GAME_POINTS_3_1_0 |
| 26 | TEST Swiss Self Registration | IN_PROGRESS | 14 | 7 | registrationOpen, checkInEnabled, BOTH_CONFIRM, R2 |
| 27 | TEST Swiss Published | COMPLETED | 16 | 7 | isPublished=true, publicSlug="test-swiss-published" |

### Pairing Generation Strategy
- **Deterministic, not engine-generated** — seed script creates pairings manually using simple top-half-vs-bottom-half for R1, then shift-based for subsequent rounds
- For Swiss: R1 pairs rank 1 vs N/2+1, rank 2 vs N/2+2, etc. Subsequent rounds shift pairings
- For RR: Use simple Berger-style position schedule
- Odd player count: last player gets a BYE
- Results assigned via `pickResult(roundNum * 100 + boardNum)` for deterministic reproducibility

### Tiebreak Configs (added to ~60% of tournaments)
- Swiss: POINTS → BUCHHOLZ → BUCHHOLZ_CUT1 → SONNEBORN_BERGER
- RR: POINTS → SONNEBORN_BERGER → DIRECT_ENCOUNTER
- Team: TEAM_MATCH_POINTS → TEAM_GAME_POINTS → TEAM_BUCHHOLZ
- WAM: POINTS → SONNEBORN_BERGER → DIRECT_ENCOUNTER (same as RR, applied per-group)

### Category Configs (on tournaments 5, 14, 25)
- AGE: U18 (maxValue=2008), U14 (maxValue=2012)
- AGE_MIN: Senior 65+ (maxValue=1961)
- RATING: U2000 (maxValue=2000), U1600 (maxValue=1600)

### Prize Configs (on tournaments 5, 25)
- 1st: 500, 2nd: 300, 3rd: 200, 4th: 100, 5th: 50

## Verification
1. Run `npm run seed` — should complete without errors
2. Run `npm run dev` — tournaments visible in dashboard
3. Check different states: SETUP tournaments show no rounds, IN_PROGRESS show partial, COMPLETED show all
4. Published tournaments accessible via public slug
5. Re-run `npm run seed` — idempotent (cleans TEST tournaments first)

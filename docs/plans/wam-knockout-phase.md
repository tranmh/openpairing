> **Superseded by the multi-stage pipeline (WAM → appended knockout stage), 2026-12-13.** The WAM knockout is a KNOCKOUT (or PLACEMENT_BRACKET) stage after the WAM stage 0, seeded per group (`TOP_K_PER_GROUP`, `CROSS_GROUP_SNAKE`): see `docs/plans/multi-stage-pipeline.md` (decision 5, revised) and `docs/plans/open-issues-after-refactoring.md` (A9, A27–A31). `src/lib/wam/knockout.ts` and `src/lib/wam/phase-machine.ts` were deleted; the `wamKo*` columns are unused. Kept as the record of the original design.

# Plan: Optional K.O. Phase for WAM Tournaments

## Context
WAM tournaments currently only support group round-robin. After the group phase, the top half of each group should optionally advance to a **winner K.O. bracket** and the bottom half to a **consolation K.O. bracket**. Each bracket is single-elimination with separate independent rankings. The K.O. phase is optional per tournament.

## Implementation Phases

This is a large feature. We'll implement it in logical increments, each independently testable.

---

### Phase 1: Schema + Phase Machine

**1a. Prisma schema** (`prisma/schema.prisma`)

New enums:
```
enum WamKoSeedingMethod { BY_GROUP_RANK, BY_OVERALL, MANUAL }
enum WamKoBracketMode { BYES_TOP_SEEDS, POWER_OF_2_ONLY }
```

New Tournament fields:
- `wamKoEnabled Boolean @default(false)`
- `wamKoGamesPerMatch Int @default(1)` — games per K.O. match (1 = single game)
- `wamKoQualifyCount Int?` — qualifiers per group (null = top half)
- `wamKoSeedingMethod WamKoSeedingMethod @default(BY_GROUP_RANK)`
- `wamKoBracketMode WamKoBracketMode @default(BYES_TOP_SEEDS)`

New Round field:
- `wamPhase String?` — `"GROUP"` | `"KO_WINNER"` | `"KO_CONSOLATION"` | null

New Pairing fields:
- `koBracketSlot Int?` — position in bracket tree (1-indexed)
- `koMatchNumber Int?` — game number within multi-game match (1, 2, ...)

New Player field:
- `koBracket String?` — `"WINNER"` | `"CONSOLATION"` (keeps `group` field intact for group standings)

Run migration: `npx prisma migrate dev --name add_wam_ko_fields`

**1b. Phase machine** (`src/lib/wam/phase-machine.ts`)

```
WamPhase = "SETUP" | "GROUP" | "KO" | "COMPLETE"

Transitions:
  SETUP → GROUP (existing)
  GROUP → KO (when wamKoEnabled + all groups complete)
  GROUP → COMPLETE (when !wamKoEnabled + all groups complete)
  KO → COMPLETE (when both brackets finished)
```

**1c. Tests** (`src/lib/wam/__tests__/phase-machine.test.ts`)
- GROUP → KO allowed when koEnabled and groups complete
- GROUP → COMPLETE still works when koEnabled=false
- GROUP → KO blocked when groups not complete
- KO → COMPLETE transitions

**1d. Tag existing WAM rounds**: Update the rounds API to set `wamPhase = "GROUP"` when creating WAM group rounds (line ~1007 in rounds/route.ts).

---

### Phase 2: K.O. Pure Logic (new file, no DB)

**Create `src/lib/wam/knockout.ts`** — all pure functions:

**Types:**
- `KoPlayer { playerId, groupName, groupRank, score, tiebreakValues[] }`
- `KoBracketSlot { slotNumber, playerId | null, seed }`
- `KoMatch { slotNumber, whitePlayerId, blackPlayerId | null, boardNumber }`
- `KoRound { roundNumber, matches[] }`

**Functions:**

1. **`qualifyPlayers(groupStandings, qualifyCount?, bracketMode)`**
   - Split each group's standings into qualifiers (winner bracket) and non-qualifiers (consolation)
   - `qualifyCount = null` → top half (ceil for odd group sizes)
   - `POWER_OF_2_ONLY` mode: trim each list to nearest power of 2

2. **`seedPlayers(players, method)`**
   - `BY_GROUP_RANK`: all rank-1 first (sorted by score/tiebreaks), then rank-2, etc.
   - `BY_OVERALL`: sort globally by score desc, then tiebreaks
   - `MANUAL`: return as-is

3. **`generateBracket(seededPlayers, bracketMode) → KoBracketSlot[]`**
   - Standard tournament seeding: seed 1 vs last, 2 vs second-last, etc.
   - `BYES_TOP_SEEDS`: top seeds get byes when count is not power-of-2

4. **`generateKoRoundPairings(bracketSlots, roundNumber, gamesPerMatch) → KoRound`**
   - Pair slots: 1v2, 3v4, etc. Byes auto-advance.
   - Multi-game: generate N pairings per match with alternating colors

5. **`advancePlayers(previousResults, gamesPerMatch) → { winners[], losers[], nextSlots[] }`**
   - Aggregate results across multi-game matches
   - Determine winner per match

6. **`calculateKoRanking(allRoundResults) → { playerId, rank }[]`**
   - Winner = 1, finalist = 2, semi-finalists = 3-4, quarter-finalists = 5-8, etc.

7. **Helpers:** `nearestPowerOf2(n)`, `standardBracketSeeding(n)`

**Create `src/lib/wam/__tests__/knockout.test.ts`** — comprehensive tests:
- Qualification: various group sizes and qualify counts
- Power-of-2 trimming
- All 3 seeding methods
- 8-player bracket (no byes)
- 6-player bracket (2 byes)
- 3-player bracket edge case
- Advancement logic
- Multi-game match aggregation
- K.O. ranking calculation

---

### Phase 3: Validation + DB Integration

**3a. Tournament validation** (`src/lib/validations/tournament.ts`)
- Add K.O. fields to `tournamentFormSchema`

**3b. Extend standings calculator** (`src/lib/wam/wam-calculator.ts`)
- Add `calculateWamKoStandings(tournamentId)` — loads K.O. rounds, computes bracket rankings
- Extend `WamStandingsResult` to include optional `ko` object with winner + consolation standings

---

### Phase 4: API Endpoints

**4a. Create `src/app/api/tournaments/[id]/wam-ko/route.ts`**

**POST** — Start K.O. phase:
1. Validate: WAM tournament, wamKoEnabled, all group rounds COMPLETED
2. Calculate group standings → qualify players → seed → generate brackets
3. Set `Player.koBracket` for each player ("WINNER" / "CONSOLATION")
4. Generate first K.O. round for each bracket
5. Create Round records with `wamPhase` set, Pairing records with `koBracketSlot`

**4b. Extend rounds API** (`src/app/api/tournaments/[id]/rounds/route.ts`)

In WAM section: when K.O. rounds exist and current K.O. round is COMPLETED, allow generating the next K.O. round:
1. Find latest completed K.O. rounds per bracket
2. Call `advancePlayers` with results
3. If matches remain, generate next round pairings
4. If bracket has a single winner, mark bracket complete

---

### Phase 5: UI — Settings

**5a. Tournament form** — add WAM K.O. config section (conditional on type=WAM):
- Toggle: "Enable K.O. Phase"
- When enabled: games per match, qualify count, seeding method, bracket mode

**5b. Tournament detail page** — add "Start K.O. Phase" button:
- Show when: WAM + koEnabled + all group rounds COMPLETED + no K.O. rounds yet
- After K.O. starts: show "Generate Next K.O. Round" button

---

### Phase 6: UI — Display

**6a. Pairings page** — extend for K.O. rounds:
- After group rounds, show K.O. rounds grouped by bracket (Winner / Consolation)
- Label rounds: "K.O. Round 1", "Semi-Final", "Final", etc.

**6b. Standings page** — extend `WamStandingsView`:
- After group standings, show winner bracket ranking + consolation bracket ranking
- Rank labels: Winner, Finalist, Semi-Finalist, etc.

**6c. Public views** — same as above for public pages

---

### Phase 7: i18n + Polish

- Translation keys for all K.O. labels (DE + EN)
- Edge cases: odd group sizes, uneven groups, 2-player groups
- Backup/restore: include K.O. fields
- Tournament copy/split: handle K.O. fields

---

## Key Files

| File | Action |
|------|--------|
| `prisma/schema.prisma` | Add enums, Tournament/Round/Pairing/Player fields |
| `src/lib/wam/phase-machine.ts` | Add KO phase + transitions |
| `src/lib/wam/knockout.ts` | **NEW** — all K.O. pure logic |
| `src/lib/wam/wam-calculator.ts` | Extend for K.O. standings |
| `src/lib/validations/tournament.ts` | Add K.O. config validation |
| `src/app/api/tournaments/[id]/wam-ko/route.ts` | **NEW** — start K.O. API |
| `src/app/api/tournaments/[id]/rounds/route.ts` | Extend for K.O. round generation |
| `src/app/(dashboard)/tournaments/[id]/page.tsx` | K.O. phase buttons |
| `src/app/(dashboard)/tournaments/[id]/standings/page.tsx` | K.O. standings display |
| `src/app/(dashboard)/tournaments/[id]/pairings/page.tsx` | K.O. pairings display |
| `messages/de.json`, `messages/en.json` | K.O. translations |

## Verification
- Run `npx vitest run src/lib/wam` after each phase
- After Phase 4: seed DB with WAM tournament, complete group rounds, start K.O. via API, verify bracket generation
- After Phase 6: manual UI testing — create WAM tournament with K.O. enabled, play through group phase, start K.O., enter results, verify standings

## Suggested Implementation Order
Start with **Phases 1 + 2** together (schema + pure logic + tests). This gives us a solid, tested foundation before touching any API or UI code.

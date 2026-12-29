# WAM Review: Bugs & Edge Cases — TDD Fix Plan

## Bugs Found

### BUG 1 (CRITICAL): Serpentine ignores group target sizes with mixed groups
**File:** `src/lib/wam/group-assignment.ts:83-103` (`assignSerpentine`)

The serpentine function does a simple snake bounce between groups without checking `targetSize`. With mixed groups (e.g., [6, 4] for 10 players), it distributes evenly (5-5) instead of respecting 6 and 4.

Trace: 10 players, groups = [A:targetSize=6, B:targetSize=4]
- Snake assigns: A gets 5, B gets 5. Should be A=6, B=4.

**Fix:** Serpentine must fill groups respecting their `targetSize`. Use a row-based approach: in each row, assign left-to-right or right-to-left (alternating), but track capacity per group and skip full groups.

### BUG 2 (CRITICAL): Pairing crashes for groups with 2 players
**File:** `src/lib/wam/pairing.ts:54`

`generateRoundRobinSchedule(memberCount, 1)` throws for `playerCount < 3` (see `src/lib/pairing/round-robin.ts:24`). But the phase machine allowed groups with 2 members (`phase-machine.ts:50`; the module was deleted on 2026-12-13, the WAM knockout runs on stages).

2 players should produce 1 round with 1 pairing. Must handle this as a special case in `generateWamPairings` before calling the RR engine.

### BUG 3 (MINOR): Empty groups array → `maxRounds: -Infinity`
**File:** `src/lib/wam/pairing.ts:47`

`Math.max(...[])` returns `-Infinity`. Should return `{ rounds: [], maxRounds: 0 }` for empty input.

### BUG 4 (MINOR): Unused constant `PHASE_ORDER`
**File:** `src/lib/wam/phase-machine.ts:12-16` (deleted on 2026-12-13 with the module)

Defined but never referenced. Remove.

### BUG 5 (MINOR): Misleading test description
**File:** `src/lib/wam/__tests__/standings.test.ts:83-118`

First "direct encounter" test says "tied on points, h2h winner ranks higher" but the players aren't actually tied (p3=2.5, p1=2). The test is correct functionally but the name and comments are misleading. Rename and clean up.

## Missing Edge Cases (no tests)

### MISSING 1: Serpentine with mixed group sizes
No test exists for serpentine when groups have different sizes (e.g., 10 players → [6, 4]).

### MISSING 2: Pairing for group of exactly 2 players
Phase machine allows it; pairing crashes.

### MISSING 3: Pairing with empty groups array
Should return empty result gracefully.

### MISSING 4: Standings with bye results (odd-sized group)
WAM with 5-player group produces byes. Need to verify bye points are correctly counted in standings.

### MISSING 5: Standings with forfeit results
Forfeits should not count toward SB/Buchholz per FIDE rules. Verify existing tiebreak functions handle this correctly in WAM context.

### MISSING 6: Joker point validation
`jokerPoints` should only be 0, 50, 100, or 150. No validation exists in `assignPlayersToGroups` or `calculateEffectiveRating`.

### MISSING 7: Player appears in no round during a round (mixed sizes)
In mixed-size groups, a player in a 4-player group has no pairing in rounds 4-5. The player-per-round count should reflect this correctly.

### MISSING 8: Pairing groupId is set correctly
Tests verify pairings exist but don't verify `groupId` is set on each pairing.

## TDD Fix Plan

### Step 1: Add failing tests for all bugs and missing cases

**File: `src/lib/wam/__tests__/group-assignment.test.ts`** — add:
- Serpentine with 10 players (groups [6, 4]): verify A gets 6, B gets 4
- Serpentine with 14 players (groups [6, 4, 4]): verify correct distribution
- Joker validation: invalid values (25, -50, 200) should throw

**File: `src/lib/wam/__tests__/pairing.test.ts`** — add:
- Group of 2 players: generates 1 round, 1 pairing, correct players
- Empty groups array: returns `{ rounds: [], maxRounds: 0 }`
- Verify `groupId` is set correctly on all pairings

**File: `src/lib/wam/__tests__/standings.test.ts`** — add:
- Standings with byes: 5-player group, verify bye gives 1 point
- Standings with forfeit: verify forfeit result counts correctly
- Rename misleading direct encounter test

### Step 2: Fix bugs to make tests pass

**`group-assignment.ts`**: Rewrite `assignSerpentine` to use a capacity-aware row-based approach:
1. Build rows: each row has `numGroups` slots
2. Iterate rows: odd rows fill left→right, even rows fill right→left
3. Skip groups that have reached `targetSize`
4. Add joker validation in `assignPlayersToGroups`

**`pairing.ts`**: 
- Handle `memberCount === 2` before calling `generateRoundRobinSchedule`: return 1 round with 1 pairing
- Handle empty groups: early return `{ rounds: [], maxRounds: 0 }`

**`phase-machine.ts`**: Remove unused `PHASE_ORDER` constant. (Moot: the module was deleted on 2026-12-13.)

**`standings.test.ts`**: Fix misleading test name.

### Step 3: Review and verify all 106+ tests still pass

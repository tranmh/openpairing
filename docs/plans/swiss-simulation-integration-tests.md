# Plan: Integration tests — simulate 100 realistic Swiss tournaments

## Context

The pairing engine (bbpPairings wrapper) has been fixed but lacks integration tests that verify end-to-end Swiss tournament simulation. We need tests that generate pairings round by round, simulate realistic results, and verify invariants hold throughout.

## Approach

Create a single test file `src/lib/pairing/__tests__/swiss-simulation.test.ts` that:

1. **Generates 100 parameterized tournaments** with varying:
   - Player counts: 8, 10, 12, 16, 20, 24, 32, 40, 50, 64, 100, 120, 150, 200, 250, 400, 500, 664, 800, 1000, 1200, 1500
   - Round counts: appropriate for player count (e.g., 5-7 for small, 9-11 for large)
   - Rating distributions: spread (e.g., 1200–2400), clustered (e.g., 1800–2000), uniform (all same)
   - Result distributions: realistic (60% decisive, 40% draw), all decisive, draw-heavy
   - **Split into two test suites**: fast (≤64 players, always runs) and slow (>64 players, tagged for long-run only)

2. **Simulates each tournament** round by round:
   - Call `BbpPairingsEngine.generatePairings()` with accumulated game history
   - Simulate results using a probabilistic model based on rating difference
   - Accumulate `PastGame[][]` history for next round

3. **Verifies invariants** after each round:
   - Each player appears in exactly one pairing or bye per round
   - No player plays the same opponent twice
   - White/black IDs in output map to valid player IDs
   - Bye only happens with odd player count
   - All pairings + byes account for all players

4. **Verifies tournament-level invariants**:
   - All configured rounds complete successfully (no engine failure)
   - Score totals are consistent (sum of all scores = number of games played)

## Key design decisions

- **Real bbpPairings binary**: Tests call the actual binary (integration test), not mocks. This tests the full pipeline: TRF generation → binary execution → output parsing.
- **Deterministic seeding**: Use a seeded PRNG for result simulation so tests are reproducible.
- **Tournament generator**: A helper function that generates tournament configs from a seed, covering the parameter space across 100 tournaments.
- **Timeout**: Set a generous per-test timeout (30s) since each tournament runs multiple rounds of binary execution.

## File structure

### New file: `src/lib/pairing/__tests__/swiss-simulation.test.ts`

```
- mulberry32(seed) — seeded PRNG returning 0-1
- generateTournamentConfig(index) — returns {playerCount, rounds, ratingRange, resultStyle}
- simulateResult(whiteRating, blackRating, rng) — returns 1, 0.5, or 0 based on rating diff
- describe("Swiss tournament simulation")
  - describe("standard tournaments (≤64 players)")
    - it.each(configs where players ≤ 64)("tournament #N: P players, R rounds", async ...)
  - describe.skipIf(!process.env.RUN_SLOW_TESTS)("large tournaments (>64 players)")
    - it.each(configs where players > 64)("tournament #N: P players, R rounds", async ...)
```

Large tournament tests (>64 players) are skipped by default. Run with:
```bash
RUN_SLOW_TESTS=1 npx vitest run src/lib/pairing/__tests__/swiss-simulation.test.ts
```

## Reused utilities

- `BbpPairingsEngine` from `src/lib/pairing/bbp-engine.ts`
- `PairingInput`, `PairingPlayer`, `PastGame`, `PairingOutput` from `src/lib/pairing/types.ts`

## Verification

```bash
npx vitest run src/lib/pairing/__tests__/swiss-simulation.test.ts
```

All 100 tournament simulations should pass. Expected runtime: ~30-60 seconds total (100 tournaments × ~5 rounds × ~100ms per binary call).

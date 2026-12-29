# JaVaFo vs bbpPairings: randomized cross-engine fuzz — findings

> **Status: IMPLEMENTED**
> Test: `src/lib/pairing/__tests__/swiss-engines-compare.test.ts`
> Helpers: `_simulation-helpers.ts`, `_pairing-rule-checker.ts`
> Repro script: `scripts/repro-javafo-hang.mjs`

## Question

Does our bbpPairings integration agree with JaVaFo (Roberto Ricca's reference
FIDE Dutch implementation) on randomized inputs? When they disagree, can we
attribute the disagreement to one engine?

## Approach

A round-by-round comparator drives both engines from an identical
`PairingInput`. Each tournament is generated from a Mulberry32 seed so
failures reproduce exactly. After each round we compare the unordered pair set,
the color assignments, and the bye assignments. Mismatches are classified by
running each output through an absolute-rule checker (`_pairing-rule-checker.ts`)
covering FIDE C.04.3 absolute criteria — no rematch, single-PAB, no 3-in-a-row
colors, |W-B| ≤ 2, full-coverage, no withdrawn-paired.

| classification         | meaning                                                |
| ---------------------- | ------------------------------------------------------ |
| `BBP_VIOLATES`         | bbp output breaks an absolute rule, JaVaFo's is legal  |
| `JAVAFO_VIOLATES`      | JaVaFo output breaks an absolute rule, bbp's is legal  |
| `BOTH_VIOLATE`         | both break absolute rules                              |
| `SOFT_DIVERGENCE_PAIRS`| both legal, but pairs differ — soft-criterion choice   |
| `SOFT_DIVERGENCE_COLORS`| same pair set but colors swapped — color preference   |

Hard classifications fail the test; soft ones surface a fixture under
`src/lib/pairing/__tests__/fixtures/engine-divergence/<seed>-<round>-...txt`.

## Configurations

- **Smoke (default):** 6 player counts (8–24) × 3 rating styles × 3 result
  styles = 54 tournaments. ~24 s wall.
- **Full (`RUN_SLOW_TESTS=1`):** 10 player counts (8–64) × 9 = 90 tournaments.
  ~47 s wall.
- **Withdrawal stress (`RUN_WITHDRAWAL_STRESS=1`):** 19 tournaments at 12–24
  players that randomly withdraw players mid-tournament. **Gated** because of
  the JaVaFo hang documented below.
- **Seed sweep (`FUZZ_SEEDS=N`):** N additional fully-random configs at small
  sizes for high-volume fuzzing.

## Findings

### 1. Standard play — full agreement

In **90/90** randomized standard tournaments (8–64 players, 4–7 rounds, mixed
rating distributions, mixed result distributions), bbpPairings and JaVaFo
produce **identical** pairings: identical pair sets, identical colors,
identical byes — no `SOFT_DIVERGENCE` fixtures emitted, no `*_VIOLATES`.

This is a strong, reproducible cross-validation: for the kinds of tournaments
the application generates day-to-day, the two engines are fungible.

### 2. Withdrawal stress — JaVaFo hang (not a comparison failure)

When players withdraw mid-tournament (modeled by ~25%-per-round random
withdrawals after R1), JaVaFo hangs indefinitely on roughly **25-30% of
seeds** at 16–24 players. bbpPairings handles every observed case in
<100 ms. The hang persists after:

- Switching the daemon protocol to unique markers (rules out parent-side
  desync).
- Draining the JaVaFo stderr pipe in the wrapper (rules out OS pipe-buffer
  deadlock).

Reproducible standalone (no daemon) via `scripts/repro-javafo-hang.mjs <seed>
<playerCount> <ratingStyle> <resultStyle>` against the bundled `bin/javafo.jar`.

**Triage:** because JaVaFo never emits a result the comparator has nothing to
compare. We classify this as a **JaVaFo availability issue with the bundled
jar**, not a pairing-disagreement. The withdrawal block is gated behind
`RUN_WITHDRAWAL_STRESS=1` so the default suite stays green; the seeds remain
available for upstream investigation if/when JaVaFo is updated.

Affected seeds (16p / 20p / 24p, mixed styles): 908773, 940110, 971447,
1159469, 1190806, 1222143, 1253480, 1378828, 1441502, 1504176, 1535513,
1598187, 1629524, 1660861, 1692198.

### 3. Wrapper hardening (incidental)

The fuzz exposed two pre-existing wrapper bugs in `javafo-engine.ts` that
are now fixed:

- **stdout protocol vs JaVaFo chatter.** The daemon's `OK`/`ERROR` lines
  shared stdout with JaVaFo's own diagnostic prints. JaVaFo only prints to
  stdout under uncommon error paths, so this only surfaced under withdrawal
  stress. The protocol now uses unique markers (`##JAVAFO-DAEMON-OK##` etc.)
  and the wrapper ignores any non-marker line.
- **stderr pipe never drained.** When JaVaFo writes ≥ ~64 KB to stderr the
  pipe blocks the JVM on the next write. The wrapper now consumes stderr
  with a no-op listener.

## How to run

```bash
# Default smoke (54 configs, ~24s)
npx vitest run src/lib/pairing/__tests__/swiss-engines-compare.test.ts

# Full standard sweep (90 configs, ~47s)
RUN_SLOW_TESTS=1 npx vitest run src/lib/pairing/__tests__/swiss-engines-compare.test.ts

# Withdrawal stress (will hang on some JaVaFo seeds)
RUN_WITHDRAWAL_STRESS=1 npx vitest run src/lib/pairing/__tests__/swiss-engines-compare.test.ts

# Seed sweep — N random configs
FUZZ_SEEDS=200 npx vitest run src/lib/pairing/__tests__/swiss-engines-compare.test.ts

# Reproduce a JaVaFo hang standalone
npx tsx scripts/repro-javafo-hang.mjs 908773 16 spread decisive
```

## Future work

- Re-test withdrawal stress against a newer JaVaFo build if/when one is
  published, then ungate the block.
- Extend cross-engine fuzz to forbidden-pair / club-protection / accelerated
  pairings (BAKU). Currently those `PairingControls` paths are not exercised
  by the fuzz.
- Extend to team Swiss (`SWISS_TEAM`) once both engines' team-pairing paths
  are wired through `generatePairingsWithTrf`.

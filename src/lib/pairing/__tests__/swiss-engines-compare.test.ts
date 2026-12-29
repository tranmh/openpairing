// Cross-engine fuzz: bbpPairings vs JaVaFo on identical TRF inputs.
//
// Both engines implement FIDE Dutch (C.04). For the same input they should
// produce equivalent pairings. This test:
//
//   1. Generates random tournaments with a seeded PRNG (Mulberry32) so any
//      failing case is reproducible from its seed alone.
//   2. Drives the tournament round-by-round. Each round, both engines see the
//      identical PairingInput; we compare the resulting pairing+bye sets.
//   3. On mismatch we run the absolute-rule checker (_pairing-rule-checker.ts)
//      on each engine's output to attribute the fault:
//         - exactly one violates a hard rule  -> that engine is wrong
//         - both violate                       -> both are wrong (rare)
//         - neither violates                   -> "soft divergence" (color
//           preference / transposition order). Dutch is meant to be
//           deterministic, so this still indicates a soft-criterion bug in at
//           least one engine, but attributing requires running the algorithm
//           by hand. We dump the TRF + both outputs and surface the seed.
//   4. To advance the simulation we use the bbp output (deterministic choice;
//      both engines see the same gameHistory afterwards).
//
// Gated behind RUN_SLOW_TESTS in its entirety: each round spawns external
// bbpPairings + JaVaFo and the JaVaFo daemon flakes when it competes with
// other vitest workers' JVMs in the default suite. Run on demand via
// `npm run test:slow` (which sets RUN_SLOW_TESTS=1).
//
// Run smoke:   RUN_SLOW_TESTS=1 npm test src/lib/pairing/__tests__/swiss-engines-compare
// Run full:    RUN_FULL_COMPARE=1 RUN_SLOW_TESTS=1 npm test src/lib/pairing/__tests__/swiss-engines-compare

import { describe, it } from "vitest";
import { accessSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { BbpPairingsEngine } from "../bbp-engine";
import { JaVaFoEngine } from "../javafo-engine";
import { pairingInputToTrf } from "../trf-writer";
import type {
  PairingEngine,
  PairingInput,
  PastGame,
  PairingOutput,
} from "../types";
import {
  mulberry32,
  generatePlayers,
  buildRatingMap,
  simulateResult,
  validateRoundOutput,
  roundsForPlayerCount,
  RATING_STYLES,
  RESULT_STYLES,
  type TournamentConfig,
  type RatingStyle,
  type ResultStyle,
} from "./_simulation-helpers";
import { checkPairingsAbsolute, type RuleViolation } from "./_pairing-rule-checker";

// ---------------------------------------------------------------------------
// Engine availability
// ---------------------------------------------------------------------------
function checkBbpAvailable(): boolean {
  const ext = process.platform === "win32" ? ".exe" : "";
  const binaryPath = process.env.BBP_PAIRINGS_PATH ?? join(process.cwd(), "bin", `bbpPairings${ext}`);
  try { accessSync(binaryPath); return true; } catch { return false; }
}
function checkJaVaFoAvailable(): boolean {
  const jarPath = process.env.JAVAFO_PATH ?? join(process.cwd(), "bin", "javafo.jar");
  try { accessSync(jarPath); } catch { return false; }
  try {
    execFileSync(process.env.JAVA_PATH ?? "java", ["-version"], {
      stdio: "pipe", timeout: 10_000,
    });
    return true;
  } catch { return false; }
}
const bothAvailable = checkBbpAvailable() && checkJaVaFoAvailable();

// ---------------------------------------------------------------------------
// Comparison helpers
// ---------------------------------------------------------------------------
type Pairing = { white: string; black: string };

function pairingKey(p: Pairing): string {
  return [p.white, p.black].sort().join("|");
}
function unorderedPairSet(pairings: Pairing[]): Set<string> {
  return new Set(pairings.map(pairingKey));
}

interface RoundDiff {
  /** Pairs (unordered) only one engine produced. */
  bbpOnly: string[];
  javafoOnly: string[];
  /** Pairs both produced but with colors swapped. */
  colorSwapped: string[];
  /** Bye assignments. */
  bbpBye?: string;
  javafoBye?: string;
  /** True if the unordered pair sets differ. */
  unorderedDiffer: boolean;
  /** True if any same pair has swapped colors (set equal but exact differs). */
  colorsDiffer: boolean;
}

function diffOutputs(
  bbp: PairingOutput,
  jav: PairingOutput,
  withdrawnIds: Set<string> = new Set()
): RoundDiff {
  const bbpSet = unorderedPairSet(bbp.pairings);
  const javSet = unorderedPairSet(jav.pairings);
  const bbpOnly = [...bbpSet].filter((k) => !javSet.has(k));
  const javafoOnly = [...javSet].filter((k) => !bbpSet.has(k));

  const colorSwapped: string[] = [];
  if (bbpOnly.length === 0 && javafoOnly.length === 0) {
    const javMap = new Map(jav.pairings.map((p) => [pairingKey(p), p]));
    for (const bp of bbp.pairings) {
      const jp = javMap.get(pairingKey(bp));
      if (jp && (jp.white !== bp.white || jp.black !== bp.black)) {
        colorSwapped.push(pairingKey(bp));
      }
    }
  }

  // Compare *real* byes only — withdrawn-stub byes come from parsePairingOutput
  // and are identical across engines by construction.
  const bbpRealByes = bbp.byes.filter((b) => !withdrawnIds.has(b.player)).map((b) => b.player).sort();
  const javRealByes = jav.byes.filter((b) => !withdrawnIds.has(b.player)).map((b) => b.player).sort();
  const byesDiffer = bbpRealByes.join(",") !== javRealByes.join(",");

  return {
    bbpOnly,
    javafoOnly,
    colorSwapped,
    bbpBye: bbpRealByes[0],
    javafoBye: javRealByes[0],
    unorderedDiffer: bbpOnly.length > 0 || javafoOnly.length > 0 || byesDiffer,
    colorsDiffer: colorSwapped.length > 0,
  };
}

// ---------------------------------------------------------------------------
// Mismatch dump dir
// ---------------------------------------------------------------------------
const DUMP_DIR = join(process.cwd(), "src/lib/pairing/__tests__/fixtures/engine-divergence");
function dumpDivergence(args: {
  config: TournamentConfig;
  round: number;
  trf: string;
  bbp: PairingOutput;
  jav: PairingOutput;
  diff: RoundDiff;
  bbpViolations: RuleViolation[];
  javViolations: RuleViolation[];
  classification: string;
}): string {
  mkdirSync(DUMP_DIR, { recursive: true });
  const file = join(
    DUMP_DIR,
    `seed-${args.config.seed}-r${args.round}-${args.config.playerCount}p-${args.config.ratingStyle}-${args.config.resultStyle}.txt`
  );
  const body = [
    `# Engine divergence`,
    `Classification: ${args.classification}`,
    `Config: ${JSON.stringify(args.config)}`,
    `Round: ${args.round}`,
    "",
    `## Diff (unordered)`,
    `bbp-only:    ${args.diff.bbpOnly.join(", ") || "(none)"}`,
    `javafo-only: ${args.diff.javafoOnly.join(", ") || "(none)"}`,
    `color-swap:  ${args.diff.colorSwapped.join(", ") || "(none)"}`,
    `bbp-bye:     ${args.diff.bbpBye ?? "(none)"}`,
    `javafo-bye:  ${args.diff.javafoBye ?? "(none)"}`,
    "",
    `## bbpPairings output`,
    ...args.bbp.pairings.map((p) => `${p.white} W vs ${p.black} B`),
    ...args.bbp.byes.map((b) => `${b.player} BYE`),
    "",
    `## JaVaFo output`,
    ...args.jav.pairings.map((p) => `${p.white} W vs ${p.black} B`),
    ...args.jav.byes.map((b) => `${b.player} BYE`),
    "",
    `## bbpPairings absolute-rule violations`,
    ...(args.bbpViolations.length === 0
      ? ["(none)"]
      : args.bbpViolations.map((v) => `[${v.code}] ${v.detail}`)),
    "",
    `## JaVaFo absolute-rule violations`,
    ...(args.javViolations.length === 0
      ? ["(none)"]
      : args.javViolations.map((v) => `[${v.code}] ${v.detail}`)),
    "",
    `## TRF input`,
    args.trf,
  ].join("\n");
  writeFileSync(file, body, { mode: 0o600 });
  return file;
}

interface MismatchReport {
  configIndex: number;
  seed: number;
  round: number;
  playerCount: number;
  classification:
    | "BBP_VIOLATES"
    | "JAVAFO_VIOLATES"
    | "BOTH_VIOLATE"
    | "SOFT_DIVERGENCE_COLORS"
    | "SOFT_DIVERGENCE_PAIRS";
  bbpViolations: RuleViolation[];
  javViolations: RuleViolation[];
  diff: RoundDiff;
  dumpFile: string;
}

// ---------------------------------------------------------------------------
// Round-by-round comparison
// ---------------------------------------------------------------------------
interface CompareOptions {
  /** Per round, probability of withdrawing one randomly-chosen active player. */
  withdrawalRate?: number;
}

async function compareTournament(
  bbp: PairingEngine,
  jav: PairingEngine,
  config: TournamentConfig,
  opts: CompareOptions = {}
): Promise<MismatchReport[]> {
  const rng = mulberry32(config.seed);
  const players = generatePlayers(config.playerCount, config.ratingStyle, rng);
  const ratingMap = buildRatingMap(players);
  const gameHistory: PastGame[][] = [];
  const reports: MismatchReport[] = [];

  for (let round = 1; round <= config.rounds; round++) {
    // Optionally withdraw a player before this round (must leave ≥4 active to
    // keep the pairing problem non-trivial). Withdrawn flag persists.
    if (opts.withdrawalRate && round > 1 && rng() < opts.withdrawalRate) {
      const active = players.filter((p) => !p.withdrawn);
      if (active.length > 4) {
        const target = active[Math.floor(rng() * active.length)];
        target.withdrawn = true;
      }
    }

    const input: PairingInput = { players, gameHistory };

    // Run both in parallel. They write to separate tmp files (random uuid),
    // so no contention.
    const [bbpOut, javOut] = await Promise.all([
      bbp.generatePairings(input),
      jav.generatePairings(input),
    ]);

    // Each engine independently must satisfy its own per-round invariants.
    validateRoundOutput(bbpOut, players, gameHistory, round);
    validateRoundOutput(javOut, players, gameHistory, round);

    const withdrawnIds = new Set(players.filter((p) => p.withdrawn).map((p) => p.id));
    const diff = diffOutputs(bbpOut, javOut, withdrawnIds);

    if (diff.unorderedDiffer || diff.colorsDiffer) {
      const bbpViolations = checkPairingsAbsolute(bbpOut, players, gameHistory);
      const javViolations = checkPairingsAbsolute(javOut, players, gameHistory);

      let classification: MismatchReport["classification"];
      if (bbpViolations.length > 0 && javViolations.length === 0) {
        classification = "BBP_VIOLATES";
      } else if (bbpViolations.length === 0 && javViolations.length > 0) {
        classification = "JAVAFO_VIOLATES";
      } else if (bbpViolations.length > 0 && javViolations.length > 0) {
        classification = "BOTH_VIOLATE";
      } else if (diff.unorderedDiffer) {
        classification = "SOFT_DIVERGENCE_PAIRS";
      } else {
        classification = "SOFT_DIVERGENCE_COLORS";
      }

      const trf = pairingInputToTrf(input, round);
      const dumpFile = dumpDivergence({
        config, round, trf, bbp: bbpOut, jav: javOut, diff,
        bbpViolations, javViolations, classification,
      });

      reports.push({
        configIndex: config.index,
        seed: config.seed,
        round,
        playerCount: config.playerCount,
        classification,
        bbpViolations,
        javViolations,
        diff,
        dumpFile,
      });
    }

    // Drive forward with bbp's pairings (canonical choice; both engines see
    // the same gameHistory next round either way).
    const roundGames: PastGame[] = [];
    for (const pairing of bbpOut.pairings) {
      const wr = ratingMap.get(pairing.white) ?? 1500;
      const br = ratingMap.get(pairing.black) ?? 1500;
      const result = simulateResult(wr, br, config.resultStyle, rng);
      roundGames.push({ white: pairing.white, black: pairing.black, result });
    }
    for (const bye of bbpOut.byes) {
      roundGames.push({ white: bye.player, black: "", result: 1 });
    }
    gameHistory.push(roundGames);
  }

  return reports;
}

// ---------------------------------------------------------------------------
// Configurations
// ---------------------------------------------------------------------------
const SMOKE_PLAYER_COUNTS = [8, 10, 12, 16, 20, 24];
const FULL_PLAYER_COUNTS = [8, 10, 12, 16, 20, 24, 32, 40, 50, 64];

function buildConfigs(playerCounts: number[]): TournamentConfig[] {
  const out: TournamentConfig[] = [];
  let i = 0;
  for (const pc of playerCounts) {
    for (const ratingStyle of RATING_STYLES) {
      for (const resultStyle of RESULT_STYLES) {
        const seed = (i + 1) * 31337;
        const rng = mulberry32(seed);
        out.push({
          index: i++,
          playerCount: pc,
          rounds: roundsForPlayerCount(pc, rng),
          ratingStyle: ratingStyle as RatingStyle,
          resultStyle: resultStyle as ResultStyle,
          seed,
        });
      }
    }
  }
  return out;
}

const SMOKE_CONFIGS = buildConfigs(SMOKE_PLAYER_COUNTS);
const FULL_CONFIGS = buildConfigs(FULL_PLAYER_COUNTS);

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------
describe.skipIf(!bothAvailable || !process.env.RUN_SLOW_TESTS)("Swiss engines cross-comparison [bbp vs JaVaFo]", () => {
  const bbp = new BbpPairingsEngine();
  const jav = new JaVaFoEngine();

  // Aggregate report across all configs in this run
  const allReports: MismatchReport[] = [];
  const summary: Array<{ configIndex: number; matched: boolean }> = [];

  const CONFIGS = process.env.RUN_FULL_COMPARE ? FULL_CONFIGS : SMOKE_CONFIGS;

  it.each(
    CONFIGS.map((c) => [
      `#${c.index}: seed=${c.seed} ${c.playerCount}p / ${c.rounds}r / ${c.ratingStyle} / ${c.resultStyle}`,
      c,
    ] as const)
  )("%s", async (_label, config) => {
    const reports = await compareTournament(bbp, jav, config, {});
    summary.push({ configIndex: config.index, matched: reports.length === 0 });
    allReports.push(...reports);

    const hardFaults = reports.filter(
      (r) => r.classification === "BBP_VIOLATES"
        || r.classification === "JAVAFO_VIOLATES"
        || r.classification === "BOTH_VIOLATE"
    );
    if (hardFaults.length > 0) {
      const lines = hardFaults.map(
        (r) =>
          `  [${r.classification}] round ${r.round}, see ${r.dumpFile}\n    bbp: ${r.bbpViolations.map((v) => v.code).join(",") || "ok"} | javafo: ${r.javViolations.map((v) => v.code).join(",") || "ok"}`
      );
      throw new Error(
        `${hardFaults.length} hard-rule violation(s) found:\n${lines.join("\n")}`
      );
    }
    // Soft divergences are surfaced as test annotations but not failures.
    const soft = reports.filter(
      (r) => r.classification === "SOFT_DIVERGENCE_COLORS"
        || r.classification === "SOFT_DIVERGENCE_PAIRS"
    );
    if (soft.length > 0 && process.env.LOG_SOFT_DIVERGENCE) {
      console.warn(
        `[soft divergence] config ${config.index} seed=${config.seed}: ${soft.length} round(s); see fixtures/engine-divergence/`
      );
    }
  }, 60_000);

  // ---- Withdrawal stress: ~25% chance per round (after R1) of withdrawing
  // one player. Stress-tests TRF "Z" handling and late-round odd-count
  // handling in both engines.
  //
  // Gated behind RUN_WITHDRAWAL_STRESS=1 because JaVaFo (bin/javafo.jar
  // version embedded) hangs on a non-trivial subset of withdrawal patterns
  // (~25-30% of seeds at 16-24 players when withdrawals fire mid-tournament).
  // bbpPairings handles every observed case in <100ms. We surface this as a
  // pre-existing JaVaFo limitation rather than a comparison failure — the
  // wrapper would just time out without producing pairings to compare. To
  // reproduce: RUN_WITHDRAWAL_STRESS=1 and grep the dump dir.
  describe.skipIf(!process.env.RUN_WITHDRAWAL_STRESS)("with mid-tournament withdrawals", () => {
    const WITHDRAW_CONFIGS = SMOKE_CONFIGS.filter(
      (c) => c.playerCount >= 12 && c.rounds >= 5
    );
    it.each(
      WITHDRAW_CONFIGS.map((c) => [
        `#${c.index}: seed=${c.seed} ${c.playerCount}p / ${c.rounds}r / ${c.ratingStyle} / ${c.resultStyle}`,
        c,
      ] as const)
    )("%s", async (_label, config) => {
      const reports = await compareTournament(bbp, jav, config, {
        withdrawalRate: 0.25,
      });
      const hardFaults = reports.filter(
        (r) => r.classification === "BBP_VIOLATES"
          || r.classification === "JAVAFO_VIOLATES"
          || r.classification === "BOTH_VIOLATE"
      );
      if (hardFaults.length > 0) {
        const lines = hardFaults.map(
          (r) =>
            `  [${r.classification}] round ${r.round}, see ${r.dumpFile}\n    bbp: ${r.bbpViolations.map((v) => v.code).join(",") || "ok"} | javafo: ${r.javViolations.map((v) => v.code).join(",") || "ok"}`
        );
        throw new Error(
          `${hardFaults.length} hard-rule violation(s) with withdrawals:\n${lines.join("\n")}`
        );
      }
    }, 60_000);
  });

  // ---- High-volume seed sweep: FUZZ_SEEDS=N runs N additional seeds per
  // small player count. Unlike the parametrized configs above, this is pure
  // random fuzzing — every seed produces a different config. Use to push
  // the engines into corner cases that the structured grid misses.
  const FUZZ_SEEDS = parseInt(process.env.FUZZ_SEEDS ?? "0", 10);
  describe.skipIf(FUZZ_SEEDS <= 0)(`high-volume seed sweep (${FUZZ_SEEDS} seeds)`, () => {
    const SWEEP_CONFIGS: TournamentConfig[] = [];
    const sweepRng = mulberry32(0xfaceB00C);
    for (let i = 0; i < FUZZ_SEEDS; i++) {
      const playerCount = [10, 12, 16, 18, 20][Math.floor(sweepRng() * 5)];
      const rs = RATING_STYLES[Math.floor(sweepRng() * RATING_STYLES.length)];
      const res = RESULT_STYLES[Math.floor(sweepRng() * RESULT_STYLES.length)];
      const seed = Math.floor(sweepRng() * 0x7fffffff);
      const cfgRng = mulberry32(seed);
      SWEEP_CONFIGS.push({
        index: 10_000 + i,
        playerCount,
        rounds: roundsForPlayerCount(playerCount, cfgRng),
        ratingStyle: rs,
        resultStyle: res,
        seed,
      });
    }
    it.each(
      SWEEP_CONFIGS.map((c) => [
        `seed=${c.seed} ${c.playerCount}p/${c.rounds}r ${c.ratingStyle}/${c.resultStyle}`,
        c,
      ] as const)
    )("%s", async (_label, config) => {
      const reports = await compareTournament(bbp, jav, config, {
        withdrawalRate: config.index % 4 === 0 ? 0.2 : 0,
      });
      const hardFaults = reports.filter(
        (r) => r.classification === "BBP_VIOLATES"
          || r.classification === "JAVAFO_VIOLATES"
          || r.classification === "BOTH_VIOLATE"
      );
      if (hardFaults.length > 0) {
        const lines = hardFaults.map(
          (r) =>
            `  [${r.classification}] round ${r.round}, see ${r.dumpFile}`
        );
        throw new Error(
          `${hardFaults.length} hard-rule violation(s) (sweep seed=${config.seed}):\n${lines.join("\n")}`
        );
      }
    }, 60_000);
  });
});

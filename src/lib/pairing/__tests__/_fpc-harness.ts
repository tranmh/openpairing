// FPC (FIDE Pairings Checker) verification harness — Workstream B of
// docs/plans/fide-endorsement.md.
//
// TWO reference checkers are supported (`FpcCheckerName`), so any engine's
// output can be verified by either reference implementation:
//
// 1. JaVaFo checker mode (`java -jar bin/javafo.jar <tournament.trfx> -c`,
//    AUM "Pairings Checker"). Re-pairs every round from the TRF and prints,
//    per round, a line `<basename>: Round #N`; for rounds where the
//    tournament's pairings differ from JaVaFo's reference pairing it appends
//    a diff block:
//
//     <basename>: Round #N
//     12 and 34 had inverted colors            (zero or more of these)
//       Checker pairings        Tournament pairings
//           9 -   1                  2 -   1   (only DIFFERING pairs listed,
//           2 -   3                  9 -   3    white - black)
//
//    Rounds that match produce no block. The exit code is 0 either way, so
//    the verdict must be parsed from stdout (parseCheckerOutput below).
//
// 2. bbpPairings native check mode (`bin/bbpPairings --dutch <file> -c
//    [-l [list-file]]`). Contract confirmed empirically (2026-07-29,
//    v6.0.0):
//    - stdout format is the SAME `<basename>: Round #N` + diff-block layout
//      as JaVaFo's, so parseCheckerOutput is shared verbatim.
//    - Exit code is 0 for clean AND divergent tournaments (verdict is
//      stdout-only, exactly like JaVaFo); a nonzero exit (e.g. 3) with a
//      stderr message means the TRF itself failed to parse.
//    - Color-only divergences are printed as a pair diff with swapped
//      numbers (`1 - 3` vs `3 - 1`), NOT as JaVaFo's "had inverted colors"
//      line — the parser's unordered-pair comparison classifies those as
//      colorOnly. (A bbp "PAB:" row was not observed; the parser tolerates
//      either way.)
//    - `-l <file>` writes a per-round check list (Pts/Pref/C2/C14/C16
//      columns) but changes neither stdout nor the exit code — not needed
//      for the verdict.
//    - BAKU: bbp honors the TRF26 `250` acceleration line directly in check
//      mode; feeding it the JaVaFo-style XXA history as well is an ERROR
//      ("Player 1 has more acceleration entries than the total number of
//      rounds"), so the harness strips XXA lines for the bbp checker.
//
// This harness drives a seeded simulated tournament through the PRODUCTION
// pairing path — buildPairingControls() with a FIDE-mode-conform config (no
// club protection, no forbidden pairs, acceleration NONE or BAKU) → engine
// (BbpPairingsEngine or JaVaFoEngine) → simulated results — then writes the
// complete final TRF(x) via the production trf-writer and hands it to the
// checker.
//
// Empirical engine findings baked into this harness (2026-07-29, javafo.jar
// v2.2 build 3222, bbpPairings v6.0.0):
//   - The TRF26 codes the production writer emits for acceleration (250) and
//     initial color (152) are honored by bbpPairings but IGNORED by JaVaFo
//     (JaVaFo's own TRFx dialect uses XXA / XXC instead — without XXC it even
//     picks the round-1 color BY LOT). The production trf-writer therefore
//     has a "javafo" dialect (see TrfDialect in trf-writer.ts) that appends
//     XXA/XXC, and javafo-engine.ts requests it — BAKU and initial color are
//     real on both engines and BAKU configs certify on both.
//   - The final checker TRF is written in the CHECKER's dialect: the JaVaFo
//     checker learns about acceleration through the XXA history; the bbp
//     checker reads the 250 code directly and hard-errors when XXA lines
//     coexist with it ("more acceleration entries than the total number of
//     rounds"), so javafo-dialect extension lines must never reach it
//     (runFpcTournament additionally strips XXA defensively).
//
// Vitest-free on purpose: scripts/fpc-verify.ts imports this via tsx.

import { execFileSync } from "node:child_process";
import { accessSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildPairingControls } from "../pairing-controls";
import { pairingInputToTrf, type TrfDialect } from "../trf-writer";
import { BbpPairingsEngine } from "../bbp-engine";
import { JaVaFoEngine } from "../javafo-engine";
import type {
  PairingEngine,
  PairingInput,
  PairingOutput,
  PairingPlayer,
  PastGame,
} from "../types";
import {
  mulberry32,
  generatePlayers,
  buildRatingMap,
  roundsForPlayerCount,
  sortPlayersForPairing,
  planLateEntries,
  pickWithdrawal,
  pickHalfPointBye,
  simulateResultWithForfeits,
  RATING_STYLES,
  RESULT_STYLES,
  type TournamentConfig,
} from "./_simulation-helpers";

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

export function javafoJarPath(): string {
  return process.env.JAVAFO_PATH ?? join(process.cwd(), "bin", "javafo.jar");
}

export function javafoAvailable(): boolean {
  try {
    accessSync(javafoJarPath());
  } catch {
    return false;
  }
  try {
    execFileSync(process.env.JAVA_PATH ?? "java", ["-version"], {
      stdio: "pipe",
      timeout: 10_000,
    });
    return true;
  } catch {
    return false;
  }
}

export function bbpBinaryPath(): string {
  const ext = process.platform === "win32" ? ".exe" : "";
  return (
    process.env.BBP_PAIRINGS_PATH ?? join(process.cwd(), "bin", `bbpPairings${ext}`)
  );
}

export function bbpAvailable(): boolean {
  try {
    accessSync(bbpBinaryPath());
    return true;
  } catch {
    return false;
  }
}

export type FpcEngineName = "bbp" | "javafo";
export type FpcCheckerName = "bbp" | "javafo";

export function checkerAvailable(checker: FpcCheckerName): boolean {
  return checker === "bbp" ? bbpAvailable() : javafoAvailable();
}

export function createFpcEngine(name: FpcEngineName): PairingEngine {
  return name === "bbp" ? new BbpPairingsEngine() : new JaVaFoEngine();
}

// ---------------------------------------------------------------------------
// Configuration matrix
// ---------------------------------------------------------------------------

export type FpcVariant =
  | "baseline"
  | "withdrawals"
  | "late-entries"
  | "half-point-byes"
  | "forfeits"
  | "baku";

export const FPC_VARIANTS: FpcVariant[] = [
  "baseline",
  "withdrawals",
  "late-entries",
  "half-point-byes",
  "forfeits",
  "baku",
];

/** Simulation-event intensity per variant. */
const VARIANT_PARAMS: Record<
  FpcVariant,
  { withdrawalRate: number; lateEntryCount: number; halfPointByeRate: number; forfeitRate: number; baku: boolean }
> = {
  baseline: { withdrawalRate: 0, lateEntryCount: 0, halfPointByeRate: 0, forfeitRate: 0, baku: false },
  withdrawals: { withdrawalRate: 0.2, lateEntryCount: 0, halfPointByeRate: 0, forfeitRate: 0, baku: false },
  "late-entries": { withdrawalRate: 0, lateEntryCount: 2, halfPointByeRate: 0, forfeitRate: 0, baku: false },
  "half-point-byes": { withdrawalRate: 0, lateEntryCount: 0, halfPointByeRate: 0.25, forfeitRate: 0, baku: false },
  forfeits: { withdrawalRate: 0, lateEntryCount: 0, halfPointByeRate: 0, forfeitRate: 0.1, baku: false },
  baku: { withdrawalRate: 0, lateEntryCount: 0, halfPointByeRate: 0, forfeitRate: 0, baku: true },
};

export interface FpcTournamentConfig extends TournamentConfig {
  variant: FpcVariant;
}

/** Full-matrix player counts per the plan (8–64 grid plus the large tail). */
export const FPC_PLAYER_COUNTS = [
  8, 10, 12, 16, 20, 24, 32, 40, 50, 64, 100, 150, 200, 300, 500,
];

/**
 * Build the certification matrix: playerCounts × ratingStyles × resultStyles
 * × variants × replicates. The defaults yield 15 × 3 × 3 × 6 × 6 = 4,860
 * configs (~5,000 per the plan). Fully derived from `seedStart` so every
 * failure is reproducible from its seed.
 */
export function buildFpcMatrix(opts?: {
  playerCounts?: number[];
  variants?: FpcVariant[];
  replicates?: number;
  seedStart?: number;
}): FpcTournamentConfig[] {
  const playerCounts = opts?.playerCounts ?? FPC_PLAYER_COUNTS;
  const variants = opts?.variants ?? FPC_VARIANTS;
  const replicates = opts?.replicates ?? 6;
  const seedStart = opts?.seedStart ?? 0;
  const out: FpcTournamentConfig[] = [];
  let i = 0;
  for (let rep = 0; rep < replicates; rep++) {
    for (const playerCount of playerCounts) {
      for (const ratingStyle of RATING_STYLES) {
        for (const resultStyle of RESULT_STYLES) {
          for (const variant of variants) {
            const seed = seedStart + (i + 1) * 9973;
            out.push({
              index: i++,
              playerCount,
              rounds: roundsForPlayerCount(playerCount, mulberry32(seed)),
              ratingStyle,
              resultStyle,
              seed,
              variant,
            });
          }
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Simulation through the production pairing path
// ---------------------------------------------------------------------------

export interface FpcSimulation {
  players: PairingPlayer[];
  gameHistory: PastGame[][];
  /** Final complete TRF(x) handed to the checker, written in the checker's
   *  dialect (javafo: incl. XXA/XXC extension lines; bbp: TRF26 only). */
  trf: string;
  /**
   * Set when the tournament ended early because a round had no legal pairing
   * under the absolute criteria (see the unpairable-round note in
   * simulateFideTournament). The TRF then covers rounds 1..unpairableAtRound-1.
   */
  unpairableAtRound?: number;
}

/**
 * Simulate one FIDE-mode tournament through the production pairing path and
 * return the complete final TRF, written in `finalTrfDialect` (the checker's
 * dialect — the production trf-writer emits the XXA/XXC extension lines for
 * "javafo"). Throws when the engine fails (e.g. the known JaVaFo
 * hang→timeout on some withdrawal patterns).
 */
export async function simulateFideTournament(
  engine: PairingEngine,
  config: FpcTournamentConfig,
  finalTrfDialect: TrfDialect = "bbp"
): Promise<FpcSimulation> {
  const params = VARIANT_PARAMS[config.variant];
  const rng = mulberry32(config.seed);
  // FIDE seeding: production preflight requires starting ranks to match a
  // rating sort; both engines take TRF order as the initial ranking.
  const players = sortPlayersForPairing(
    generatePlayers(config.playerCount, config.ratingStyle, rng)
  );
  const ratingMap = buildRatingMap(players);
  const entryRounds = planLateEntries(players, params.lateEntryCount, config.rounds, rng);
  const withdrawnIds = new Set<string>();
  const byeTaken = new Set<string>();
  const scores = new Map<string, number>(players.map((p) => [p.id, 0]));
  const gameHistory: PastGame[][] = [];

  // FIDE-mode-conform tournament config: Dutch, no club protection, no
  // forbidden pairs, acceleration NONE or BAKU — the exact shape FIDE mode
  // (Workstream A) locks in.
  const tournamentConfig = {
    accelerationType: params.baku ? "BAKU" : "NONE",
    initialColor: "WHITE",
    clubProtection: false,
    rounds: config.rounds,
    pairingAlgorithm: "DUTCH",
  };
  const playersWithClub = players.map((p) => ({ id: p.id, clubNumber: null }));
  let unpairableAtRound: number | undefined;

  for (let round = 1; round <= config.rounds; round++) {
    const isActive = (p: PairingPlayer) =>
      !withdrawnIds.has(p.id) && (entryRounds.get(p.id) ?? 1) <= round;

    // Mid-tournament withdrawal (permanent, from round 2 on).
    if (params.withdrawalRate > 0 && round > 1 && rng() < params.withdrawalRate) {
      const target = pickWithdrawal(players.filter(isActive), rng);
      if (target) withdrawnIds.add(target.id);
    }

    // Requested half-point bye for this round (one player, once per player).
    let byePlayerId: string | null = null;
    if (params.halfPointByeRate > 0 && rng() < params.halfPointByeRate) {
      const target = pickHalfPointBye(players.filter(isActive), byeTaken, rng);
      if (target) {
        byePlayerId = target.id;
        byeTaken.add(target.id);
      }
    }

    // Production shape: full roster each round, excluded players carry the
    // withdrawn flag (converter.ts does the same for inactive players).
    const effectivePlayers: PairingPlayer[] = players.map((p) =>
      !isActive(p) || p.id === byePlayerId ? { ...p, withdrawn: true } : { ...p }
    );

    const controls = buildPairingControls(
      tournamentConfig,
      playersWithClub,
      [],
      round,
      scores
    );
    const input: PairingInput = { players: effectivePlayers, gameHistory, controls };

    // A Swiss round can be genuinely UNPAIRABLE under the absolute criteria
    // (C.04.1.b no-rematch): e.g. seed 139622 (8p/5r, withdrawals) — two
    // withdrawals leave a 6-player field whose unplayed pairs admit only a
    // 2-board maximum matching, so 2 players are left over but only one PAB
    // is allowed. The engines report this differently (verified 2026-07-29):
    //   - bbpPairings exits 1 → bbp-engine throws "No valid pairing exists…";
    //   - JaVaFo prints "Pairing impossible under the current rules -
    //     intervene manually" to stderr but still writes a 0-board output
    //     file, which parsePairingOutput's unlisted-player fallback turns
    //     into an all-bye round — a malformed TRF the checker rejects hard.
    // A real arbiter would intervene/end the event here, so the simulation
    // ends the tournament and certifies the rounds that were actually paired
    // (the final TRF keeps XXR at the scheduled total, exactly like an
    // in-progress tournament, so re-checked rounds see the same last-round
    // horizon the engine saw at pairing time).
    let output: PairingOutput;
    try {
      output = await engine.generatePairings(input);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith("No valid pairing exists") ||
          err.message.startsWith("Pairing impossible"))
      ) {
        unpairableAtRound = round;
        break;
      }
      throw err;
    }
    const activeCount = effectivePlayers.filter((p) => !p.withdrawn).length;
    if (output.pairings.length === 0 && activeCount >= 2) {
      unpairableAtRound = round;
      break;
    }

    const roundGames: PastGame[] = [];
    for (const pairing of output.pairings) {
      const sim = simulateResultWithForfeits(
        ratingMap.get(pairing.white) ?? 1500,
        ratingMap.get(pairing.black) ?? 1500,
        config.resultStyle,
        params.forfeitRate,
        rng
      );
      roundGames.push({
        white: pairing.white,
        black: pairing.black,
        result: sim.result,
        ...(sim.blackScore !== undefined ? { blackScore: sim.blackScore } : {}),
      });
    }
    for (const bye of output.byes) {
      if (withdrawnIds.has(bye.player) || (entryRounds.get(bye.player) ?? 1) > round) {
        continue; // withdrawn-stub byes from parsePairingOutput — implicit "Z"
      }
      roundGames.push({ white: bye.player, black: "", result: 1 });
    }
    if (byePlayerId) {
      roundGames.push({ white: byePlayerId, black: "", result: 0.5 });
    }
    gameHistory.push(roundGames);

    for (const g of roundGames) {
      scores.set(g.white, (scores.get(g.white) ?? 0) + g.result);
      if (g.black) {
        scores.set(g.black, (scores.get(g.black) ?? 0) + (g.blackScore ?? 1 - g.result));
      }
    }
  }

  // Complete final TRF: all rounds played (incl. last-round results), XXR =
  // total scheduled rounds (from controls.totalRounds — playedRounds only
  // differs after an unpairable-round stop). Clear withdrawn flags — every
  // absence is already encoded in the per-round history ("Z" via the no-game
  // branch); a live withdrawn flag would make the writer append a duplicate
  // target-round entry.
  const playedRounds = gameHistory.length;
  const finalControls = buildPairingControls(
    tournamentConfig,
    playersWithClub,
    [],
    playedRounds,
    scores
  );
  const trf = pairingInputToTrf(
    {
      players: players.map((p) => ({ ...p, withdrawn: undefined })),
      gameHistory,
      controls: finalControls,
    },
    playedRounds,
    { dialect: finalTrfDialect }
  );
  return { players, gameHistory, trf, unpairableAtRound };
}

// ---------------------------------------------------------------------------
// Checker invocation + output parsing
// ---------------------------------------------------------------------------

export interface FpcRoundDivergence {
  round: number;
  /** Differing pairs only, "white-black" in TRF pairing numbers. */
  checkerPairs: string[];
  tournamentPairs: string[];
  /** "a/b" per "a and b had inverted colors" line. */
  invertedColors: string[];
  /** Pairing-allocated-bye divergence ("PAB: n" row in the diff block). */
  checkerPab?: string;
  tournamentPab?: string;
  /** Same unordered pairs + same PAB, colors differ only. */
  colorOnly: boolean;
}

/**
 * Run the requested reference checker over a TRF file and return raw stdout.
 * - javafo: `java -jar javafo.jar <file> -c`
 * - bbp:    `bbpPairings --dutch <file> -c`
 * Both emit the same stdout diff format (see header) and exit 0 whether the
 * pairings match or diverge; the 300s timeout guards the known JaVaFo hang
 * on some withdrawal patterns (and any bbp equivalent).
 */
export function runFpcChecker(
  trfPath: string,
  checker: FpcCheckerName = "javafo"
): string {
  const [cmd, args] =
    checker === "bbp"
      ? [bbpBinaryPath(), ["--dutch", trfPath, "-c"]]
      : [
          process.env.JAVA_PATH ?? "java",
          ["-jar", javafoJarPath(), trfPath, "-c"],
        ];
  return execFileSync(cmd, args, {
    encoding: "utf-8",
    timeout: 300_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * Parse checker stdout into per-round divergences. Rounds without a diff
 * block (and without inverted-colors lines) are clean and not returned.
 * Shared by both checkers — bbpPairings v6.0.0 emits the same layout
 * (empirically confirmed; bbp renders color-only divergences as swapped
 * pair numbers, which the unordered-pair comparison classifies colorOnly).
 */
export function parseCheckerOutput(raw: string): FpcRoundDivergence[] {
  const divergences: FpcRoundDivergence[] = [];
  let current: FpcRoundDivergence | null = null;
  let inDiffBlock = false;

  const ensureReported = (d: FpcRoundDivergence) => {
    if (!divergences.includes(d)) divergences.push(d);
  };

  for (const line of raw.split(/\r?\n/)) {
    const roundMatch = line.match(/: Round #(\d+)\s*$/);
    if (roundMatch) {
      current = {
        round: Number(roundMatch[1]),
        checkerPairs: [],
        tournamentPairs: [],
        invertedColors: [],
        colorOnly: false,
      };
      inDiffBlock = false;
      continue;
    }
    if (!current) continue;

    const inverted = line.match(/^\s*(\d+) and (\d+) had inverted colors/);
    if (inverted) {
      current.invertedColors.push(`${inverted[1]}/${inverted[2]}`);
      ensureReported(current);
      continue;
    }
    if (/Checker pairings\s+Tournament pairings/.test(line)) {
      inDiffBlock = true;
      ensureReported(current);
      continue;
    }
    if (inDiffBlock) {
      const pair = line.match(/^\s*(\d+)\s*-\s*(\d+)\s+(\d+)\s*-\s*(\d+)\s*$/);
      const pab = line.match(/^\s*PAB:\s*(\d+)\s+PAB:\s*(\d+)\s*$/);
      if (pair) {
        current.checkerPairs.push(`${pair[1]}-${pair[2]}`);
        current.tournamentPairs.push(`${pair[3]}-${pair[4]}`);
      } else if (pab) {
        current.checkerPab = pab[1];
        current.tournamentPab = pab[2];
      } else if (line.trim() === "") {
        inDiffBlock = false;
      }
    }
  }

  for (const d of divergences) {
    const unordered = (pairs: string[]) =>
      new Set(pairs.map((p) => p.split("-").sort().join("|")));
    const a = unordered(d.checkerPairs);
    const b = unordered(d.tournamentPairs);
    d.colorOnly =
      d.checkerPab === d.tournamentPab &&
      a.size === b.size &&
      [...a].every((k) => b.has(k));
  }
  return divergences;
}

// ---------------------------------------------------------------------------
// Top-level: one tournament end-to-end
// ---------------------------------------------------------------------------

export interface FpcResult {
  tournament: FpcTournamentConfig;
  engine: FpcEngineName;
  /** Reference checker that produced the verdict (default "javafo"). */
  checker: FpcCheckerName;
  roundsDiverged: FpcRoundDivergence[];
  /** Raw checker stdout. */
  raw: string;
  /** Final TRF handed to the checker. */
  trf: string;
  /** Simulation or checker failure (e.g. JaVaFo withdrawal-pattern timeout). */
  error?: string;
  /** Tournament ended early at this round — no legal pairing existed (see
   * simulateFideTournament); rounds 1..unpairableAtRound-1 were verified. */
  unpairableAtRound?: number;
  durationMs: number;
}

export async function runFpcTournament(
  engine: PairingEngine,
  engineName: FpcEngineName,
  config: FpcTournamentConfig,
  checker: FpcCheckerName = "javafo"
): Promise<FpcResult> {
  const started = Date.now();
  let trf = "";
  try {
    // Final TRF in the checker's dialect: XXA/XXC for the JaVaFo checker,
    // plain TRF26 for bbp (which honors the 250 line directly).
    const sim = await simulateFideTournament(engine, config, checker);
    trf = sim.trf;
    if (checker === "bbp") {
      // Defense in depth: the bbp checker ERRORS when JaVaFo-style XXA
      // history coexists with the 250 acceleration line (see header) —
      // strip any XXA lines even though the bbp dialect emits none.
      trf = trf
        .split("\n")
        .filter((l) => !l.startsWith("XXA"))
        .join("\n");
    }
    const dir = mkdtempSync(join(tmpdir(), "fpc-"));
    const trfPath = join(dir, "t.trfx");
    let raw: string;
    try {
      writeFileSync(trfPath, trf, { mode: 0o600 });
      raw = runFpcChecker(trfPath, checker);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return {
      tournament: config,
      engine: engineName,
      checker,
      roundsDiverged: parseCheckerOutput(raw),
      raw,
      trf,
      ...(sim.unpairableAtRound !== undefined
        ? { unpairableAtRound: sim.unpairableAtRound }
        : {}),
      durationMs: Date.now() - started,
    };
  } catch (err) {
    return {
      tournament: config,
      engine: engineName,
      checker,
      roundsDiverged: [],
      raw: "",
      trf,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - started,
    };
  }
}

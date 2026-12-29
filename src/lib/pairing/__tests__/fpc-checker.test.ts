// FPC (FIDE Pairings Checker) CI smoke slice — Workstream B of
// docs/plans/fide-endorsement.md.
//
// Verifies a small sample of simulated FIDE-mode tournaments with the two
// reference checkers — JaVaFo checker mode (`javafo.jar <trf> -c`) and
// bbpPairings native check mode (`bbpPairings --dutch <trf> -c`) — so
// regressions in trf-writer / pairing-controls / engine wiring surface
// between full certification runs (`npm run fpc:verify`). See
// _fpc-harness.ts for both checker contracts.
//
// Engine × checker matrix (docs/plans/fide-endorsement.md, Workstream B):
// - SELF-CONSISTENCY (engine == checker): the checker is the same
//   implementation, so its own pairings must reproduce 100% — any
//   divergence is a hard failure (broken TRF writing or config).
// - CROSS combos (engine != checker): divergences are the known
//   cross-implementation soft-divergence class (see swiss-engines-compare
//   .test.ts) — reported as diagnostics via console.warn + dump, not as
//   failures. Simulation/checker errors still fail.
//
// Gated behind RUN_SLOW_TESTS like the compare test (external JVM/binary per
// tournament; the JaVaFo daemon flakes when competing with other vitest
// workers' JVMs). Run: RUN_SLOW_TESTS=1 npx vitest run src/lib/pairing/__tests__/fpc-checker
//
// Withdrawal variants are deliberately NOT in this smoke slice: the embedded
// javafo.jar hangs on a subset of mid-tournament withdrawal patterns (known
// limitation, see swiss-engines-compare.test.ts) — they run in the script
// matrix where a timeout is recorded instead of failing CI.
//
// BAKU runs on BOTH engines: bbp honors the TRF26 250 acceleration line,
// and the JaVaFo engine gets the equivalent XXA history via the trf-writer's
// "javafo" dialect (JaVaFo ignores the 250 code — see _fpc-harness.ts
// header). The bbp checker reads 250 directly; the JaVaFo checker gets the
// XXA/XXC extension lines because the final TRF is written in the checker's
// dialect.

import { describe, it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { JaVaFoEngine } from "../javafo-engine";
import { BbpPairingsEngine } from "../bbp-engine";
import {
  javafoAvailable,
  bbpAvailable,
  runFpcTournament,
  type FpcResult,
  type FpcTournamentConfig,
  type FpcVariant,
} from "./_fpc-harness";
import { mulberry32, roundsForPlayerCount } from "./_simulation-helpers";

const javafoOk = javafoAvailable();
const bbpOk = bbpAvailable();

// ---------------------------------------------------------------------------
// Smoke configs: 5 player counts (odd counts exercise the pairing-allocated
// bye every round) × 4 FIDE-mode variants = 20 tournaments (25 with BAKU).
// ---------------------------------------------------------------------------
const SMOKE_PLAYER_COUNTS = [9, 12, 16, 21, 24];
const SMOKE_VARIANTS: FpcVariant[] = [
  "baseline",
  "late-entries",
  "half-point-byes",
  "forfeits",
];

function buildSmokeConfigs(variants: FpcVariant[]): FpcTournamentConfig[] {
  const out: FpcTournamentConfig[] = [];
  let i = 0;
  for (const playerCount of SMOKE_PLAYER_COUNTS) {
    for (const variant of variants) {
      const seed = (i + 1) * 104729;
      const styleRng = mulberry32(seed ^ 0x5f5e0ff);
      out.push({
        index: i++,
        playerCount,
        rounds: roundsForPlayerCount(playerCount, mulberry32(seed)),
        ratingStyle: (["spread", "clustered", "uniform"] as const)[
          Math.floor(styleRng() * 3)
        ],
        resultStyle: (["realistic", "decisive", "drawish"] as const)[
          Math.floor(styleRng() * 3)
        ],
        seed,
        variant,
      });
    }
  }
  return out;
}

const DUMP_DIR = join(
  process.cwd(),
  "src/lib/pairing/__tests__/fixtures/fpc-divergence"
);

function dump(result: FpcResult): string {
  mkdirSync(DUMP_DIR, { recursive: true });
  const c = result.tournament;
  const base = join(
    DUMP_DIR,
    `${result.engine}-x-${result.checker}-seed-${c.seed}-${c.variant}-${c.playerCount}p`
  );
  writeFileSync(`${base}.trfx`, result.trf, { mode: 0o600 });
  writeFileSync(
    `${base}.checker.txt`,
    `Config: ${JSON.stringify(c)}\nChecker: ${result.checker}\nError: ${result.error ?? "(none)"}\n\n${result.raw}`,
    { mode: 0o600 }
  );
  return base;
}

function label(c: FpcTournamentConfig): string {
  return `#${c.index}: seed=${c.seed} ${c.playerCount}p/${c.rounds}r ${c.variant} ${c.ratingStyle}/${c.resultStyle}`;
}

describe.skipIf(!process.env.RUN_SLOW_TESTS)(
  "FPC checker smoke [reference checkers over production pairing path]",
  () => {
    // ---- Self-consistency: JaVaFo engine × JaVaFo checker. Must reproduce
    // 100% — any diff means our TRF/controls wiring is broken. BAKU is
    // included: the javafo dialect delivers the acceleration via XXA lines.
    describe.skipIf(!javafoOk)("JaVaFo engine × JaVaFo checker (hard: zero divergences)", () => {
      const jav = new JaVaFoEngine();
      it.each(
        buildSmokeConfigs([...SMOKE_VARIANTS, "baku"]).map((c) => [label(c), c] as const)
      )("%s", async (_label, config) => {
        const result = await runFpcTournament(jav, "javafo", config, "javafo");
        if (result.error || result.roundsDiverged.length > 0) {
          const file = dump(result);
          expect.fail(
            result.error
              ? `simulation/checker error: ${result.error} (dump: ${file}.*)`
              : `${result.roundsDiverged.length} divergent round(s): ` +
                  result.roundsDiverged
                    .map((d) => `#${d.round}${d.colorOnly ? " colors-only" : ""}`)
                    .join(", ") +
                  ` (dump: ${file}.*)`
          );
        }
        expect(result.roundsDiverged).toEqual([]);
      }, 120_000);
    });

    // ---- Self-consistency: bbpPairings engine × bbpPairings checker. Same
    // hard requirement — the checker is the same implementation. BAKU is
    // included: bbp honors the 250 acceleration line in both modes.
    describe.skipIf(!bbpOk)("bbpPairings engine × bbpPairings checker (hard: zero divergences)", () => {
      const bbp = new BbpPairingsEngine();
      it.each(
        buildSmokeConfigs([...SMOKE_VARIANTS, "baku"]).map((c) => [label(c), c] as const)
      )("%s", async (_label, config) => {
        const result = await runFpcTournament(bbp, "bbp", config, "bbp");
        if (result.error || result.roundsDiverged.length > 0) {
          const file = dump(result);
          expect.fail(
            result.error
              ? `simulation/checker error: ${result.error} (dump: ${file}.*)`
              : `${result.roundsDiverged.length} divergent round(s): ` +
                  result.roundsDiverged
                    .map((d) => `#${d.round}${d.colorOnly ? " colors-only" : ""}`)
                    .join(", ") +
                  ` (dump: ${file}.*)`
          );
        }
        expect(result.roundsDiverged).toEqual([]);
      }, 120_000);
    });

    // ---- Cross combo: bbpPairings engine × JaVaFo checker. Divergences are
    // the known soft class (color preference / transposition order — same
    // treatment as swiss-engines-compare.test.ts): warn + dump, don't fail.
    // BAKU is included — bbp honors the 250 acceleration line, and the
    // harness gives the JaVaFo checker the matching XXA history.
    describe.skipIf(!bbpOk || !javafoOk)(
      "bbpPairings engine × JaVaFo checker (soft: divergences are diagnostics)",
      () => {
        const bbp = new BbpPairingsEngine();
        it.each(
          buildSmokeConfigs([...SMOKE_VARIANTS, "baku"]).map((c) => [label(c), c] as const)
        )("%s", async (_label, config) => {
          const result = await runFpcTournament(bbp, "bbp", config, "javafo");
          // Hard failures: the simulation or the checker itself broke.
          expect(result.error, `simulation/checker error: ${result.error}`).toBeUndefined();
          if (result.roundsDiverged.length > 0) {
            const file = dump(result);
            console.warn(
              `[fpc soft divergence] ${label(config)}: rounds ` +
                result.roundsDiverged
                  .map((d) => `#${d.round}${d.colorOnly ? " (colors only)" : ""}`)
                  .join(", ") +
                ` — bbp engine vs JaVaFo reference; see ${file}.*`
            );
          }
        }, 120_000);
      }
    );

    // ---- Cross combo: JaVaFo engine × bbpPairings checker. Same soft
    // treatment, small slice (baseline only) — it exists to let a failure be
    // attributed: fails own checker → real bug; passes own, fails other →
    // implementation divergence.
    describe.skipIf(!bbpOk || !javafoOk)(
      "JaVaFo engine × bbpPairings checker (soft: divergences are diagnostics)",
      () => {
        const jav = new JaVaFoEngine();
        it.each(
          buildSmokeConfigs(["baseline"]).map((c) => [label(c), c] as const)
        )("%s", async (_label, config) => {
          const result = await runFpcTournament(jav, "javafo", config, "bbp");
          expect(result.error, `simulation/checker error: ${result.error}`).toBeUndefined();
          if (result.roundsDiverged.length > 0) {
            const file = dump(result);
            console.warn(
              `[fpc soft divergence] ${label(config)}: rounds ` +
                result.roundsDiverged
                  .map((d) => `#${d.round}${d.colorOnly ? " (colors only)" : ""}`)
                  .join(", ") +
                ` — JaVaFo engine vs bbpPairings reference; see ${file}.*`
            );
          }
        }, 120_000);
      }
    );
  }
);

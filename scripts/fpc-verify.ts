// FPC certification harness — Workstream B of docs/plans/fide-endorsement.md.
//
// Runs the ~5,000-config simulation matrix through the production pairing
// path and verifies every tournament with a reference checker: JaVaFo in
// `-c` mode (installed via `npm run install-javafo`) or bbpPairings native
// check mode (`--dutch <file> -c`, installed via `npm run install-bbp`).
// See src/lib/pairing/__tests__/_fpc-harness.ts for both invocation/output
// contracts. Engine × checker semantics (see docs/plans/fide-endorsement.md):
// self-consistency combos (javafo×javafo, bbp×bbp) must be divergence-free;
// cross combos are soft-divergence diagnostics.
//
// Usage:
//   npm run fpc:verify -- [--engine javafo|bbp] [--checker javafo|bbp]
//                         [--count N] [--seed-start N] [--resume] [--out <dir>]
//
//   --engine      pairing engine to certify (default: javafo)
//   --checker     reference checker to verify with (default: javafo)
//   --count N     run only N configs, sampled evenly across the full matrix
//                 (omit for the full ~4,860-config certification run)
//   --seed-start  offset added to every derived seed (default 0) — rerun the
//                 matrix on fresh seeds without touching the code
//   --resume      continue from the checkpoint file in --out
//   --out         output dir for checkpoint/failures/summary
//                 (default scripts/proof/fpc/)
//
// Checkpoint (JSON) is written every 25 tournaments so a multi-hour run can
// resume after interruption. Every divergent or errored tournament dumps its
// final TRF and raw checker output under <out>/failures/.
//
// NOTE: must run with the "import" resolution condition because @echecs/trf
// is ESM-only — the package.json script `fpc:verify` passes
// `--conditions=import` to tsx.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  buildFpcMatrix,
  createFpcEngine,
  javafoAvailable,
  bbpAvailable,
  runFpcTournament,
  FPC_VARIANTS,
  type FpcCheckerName,
  type FpcEngineName,
  type FpcResult,
} from "../src/lib/pairing/__tests__/_fpc-harness";

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

interface CliOptions {
  engine: FpcEngineName;
  checker: FpcCheckerName;
  count?: number;
  seedStart: number;
  resume: boolean;
  out: string;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    engine: "javafo",
    checker: "javafo",
    seedStart: 0,
    resume: false,
    out: join("scripts", "proof", "fpc"),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--engine": {
        const v = argv[++i];
        if (v !== "bbp" && v !== "javafo") {
          throw new Error(`--engine must be bbp or javafo, got "${v}"`);
        }
        opts.engine = v;
        break;
      }
      case "--checker": {
        const v = argv[++i];
        if (v !== "bbp" && v !== "javafo") {
          throw new Error(`--checker must be bbp or javafo, got "${v}"`);
        }
        opts.checker = v;
        break;
      }
      case "--count":
        opts.count = Number(argv[++i]);
        if (!Number.isInteger(opts.count) || opts.count < 1) {
          throw new Error("--count must be a positive integer");
        }
        break;
      case "--seed-start":
        opts.seedStart = Number(argv[++i]);
        if (!Number.isInteger(opts.seedStart)) {
          throw new Error("--seed-start must be an integer");
        }
        break;
      case "--resume":
        opts.resume = true;
        break;
      case "--out":
        opts.out = argv[++i];
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Checkpoint
// ---------------------------------------------------------------------------

interface CheckpointEntry {
  index: number;
  seed: number;
  playerCount: number;
  rounds: number;
  variant: string;
  ratingStyle: string;
  resultStyle: string;
  divergedRounds: number;
  colorOnlyRounds: number;
  error?: string;
  durationMs: number;
}

interface Checkpoint {
  engine: FpcEngineName;
  /** Absent in pre-checker-matrix checkpoints, which were always javafo. */
  checker?: FpcCheckerName;
  seedStart: number;
  matrixSize: number;
  count?: number;
  startedAt: string;
  updatedAt: string;
  results: CheckpointEntry[];
}

// Keyed by engine AND checker so runs of different engine×checker combos
// never collide or falsely resume into each other.
function checkpointPath(opts: CliOptions): string {
  return join(opts.out, `checkpoint-${opts.engine}-x-${opts.checker}.json`);
}

function loadCheckpoint(opts: CliOptions): Checkpoint | null {
  const path = checkpointPath(opts);
  if (!existsSync(path)) return null;
  const cp = JSON.parse(readFileSync(path, "utf-8")) as Checkpoint;
  if (
    cp.engine !== opts.engine ||
    (cp.checker ?? "javafo") !== opts.checker ||
    cp.seedStart !== opts.seedStart ||
    cp.count !== opts.count
  ) {
    throw new Error(
      `Checkpoint ${path} was written by a run with different parameters ` +
        `(engine=${cp.engine} checker=${cp.checker ?? "javafo"} ` +
        `seedStart=${cp.seedStart} count=${cp.count ?? "full"}); ` +
        `delete it or match the parameters to resume.`
    );
  }
  return cp;
}

function saveCheckpoint(opts: CliOptions, cp: Checkpoint): void {
  cp.updatedAt = new Date().toISOString();
  writeFileSync(checkpointPath(opts), JSON.stringify(cp, null, 2));
}

// ---------------------------------------------------------------------------
// Failure dumps
// ---------------------------------------------------------------------------

function dumpFailure(opts: CliOptions, result: FpcResult): string {
  const dir = join(opts.out, "failures");
  mkdirSync(dir, { recursive: true });
  const c = result.tournament;
  const base = `${result.engine}-x-${result.checker}-seed${c.seed}-${c.variant}-${c.playerCount}p`;
  if (result.trf) writeFileSync(join(dir, `${base}.trfx`), result.trf);
  const report = [
    `# FPC failure`,
    `Engine: ${result.engine}`,
    `Checker: ${result.checker}`,
    `Config: ${JSON.stringify(c)}`,
    `Error: ${result.error ?? "(none — divergence)"}`,
    ``,
    `## Divergent rounds`,
    ...result.roundsDiverged.map(
      (d) =>
        `Round ${d.round}${d.colorOnly ? " (colors only)" : ""}: ` +
        `checker [${d.checkerPairs.join(", ")}] vs tournament [${d.tournamentPairs.join(", ")}]` +
        (d.checkerPab ? ` PAB: ${d.checkerPab} vs ${d.tournamentPab}` : "") +
        (d.invertedColors.length ? ` inverted colors: ${d.invertedColors.join(", ")}` : ""),
    ),
    ``,
    `## Raw checker output`,
    result.raw,
  ].join("\n");
  writeFileSync(join(dir, `${base}.checker.txt`), report);
  return join(dir, base);
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

function summarize(cp: Checkpoint, opts: CliOptions): void {
  type Bucket = { configs: number; clean: number; diverged: number; colorOnly: number; errors: number };
  const newBucket = (): Bucket => ({ configs: 0, clean: 0, diverged: 0, colorOnly: 0, errors: 0 });
  const byVariant = new Map<string, Bucket>();
  const total = newBucket();

  for (const r of cp.results) {
    const bucket = byVariant.get(r.variant) ?? newBucket();
    byVariant.set(r.variant, bucket);
    for (const b of [bucket, total]) {
      b.configs++;
      if (r.error) b.errors++;
      else if (r.divergedRounds === 0) b.clean++;
      else if (r.divergedRounds === r.colorOnlyRounds) b.colorOnly++;
      else b.diverged++;
    }
  }

  const summary = {
    engine: cp.engine,
    checker: cp.checker ?? "javafo",
    seedStart: cp.seedStart,
    matrixSize: cp.matrixSize,
    executed: cp.results.length,
    startedAt: cp.startedAt,
    finishedAt: new Date().toISOString(),
    total,
    byVariant: Object.fromEntries(byVariant),
    failures: cp.results.filter((r) => r.error || r.divergedRounds > 0),
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const summaryPath = join(
    opts.out,
    `summary-${cp.engine}-x-${cp.checker ?? "javafo"}-${stamp}.json`
  );
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2));

  const pad = (s: string | number, w: number) => String(s).padStart(w);
  console.log("\n=== FPC verification summary ===");
  console.log(
    `engine=${cp.engine} checker=${cp.checker ?? "javafo"} ` +
      `executed=${cp.results.length}/${cp.matrixSize}`
  );
  console.log(
    `${"variant".padEnd(16)}${pad("configs", 9)}${pad("clean", 8)}${pad("diverged", 10)}${pad("colorOnly", 11)}${pad("errors", 8)}`
  );
  for (const [variant, b] of [...byVariant.entries(), ["TOTAL", total] as const]) {
    console.log(
      `${variant.padEnd(16)}${pad(b.configs, 9)}${pad(b.clean, 8)}${pad(b.diverged, 10)}${pad(b.colorOnly, 11)}${pad(b.errors, 8)}`
    );
  }
  console.log(`\nSummary JSON: ${summaryPath}`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  opts.out = resolve(opts.out);
  mkdirSync(opts.out, { recursive: true });

  if ((opts.engine === "javafo" || opts.checker === "javafo") && !javafoAvailable()) {
    console.error(
      "JaVaFo not available — run `npm run install-javafo` and ensure `java` is on PATH."
    );
    process.exit(1);
  }
  if ((opts.engine === "bbp" || opts.checker === "bbp") && !bbpAvailable()) {
    console.error("bbpPairings binary not found — run `npm run install-bbp`.");
    process.exit(1);
  }

  let configs = buildFpcMatrix({ seedStart: opts.seedStart });
  const matrixSize = configs.length;
  if (opts.count !== undefined && opts.count < configs.length) {
    // Even sample across the matrix so a small run still covers player-count
    // diversity. Variants are the innermost matrix dimension and a plain
    // stride aliases over them, so snap each pick to its variant block and
    // rotate the variant explicitly with `i % FPC_VARIANTS.length`.
    const nVariants = FPC_VARIANTS.length;
    const sampled: typeof configs = [];
    const seen = new Set<number>();
    for (let i = 0; i < opts.count; i++) {
      const base = Math.floor((i * configs.length) / opts.count);
      const idx = Math.min(configs.length - 1, base - (base % nVariants) + (i % nVariants));
      if (!seen.has(idx)) {
        seen.add(idx);
        sampled.push(configs[idx]);
      }
    }
    configs = sampled;
  }

  // BAKU runs on BOTH engines: the trf-writer's "javafo" dialect delivers
  // the acceleration to JaVaFo via XXA lines (JaVaFo ignores the TRF26 250
  // code — see _fpc-harness.ts header), so no configs are skipped anymore.

  let cp: Checkpoint | null = opts.resume ? loadCheckpoint(opts) : null;
  if (!cp) {
    cp = {
      engine: opts.engine,
      checker: opts.checker,
      seedStart: opts.seedStart,
      matrixSize,
      count: opts.count,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      results: [],
    };
  }
  const done = new Set(cp.results.map((r) => r.index));
  if (done.size > 0) console.log(`Resuming: ${done.size} tournament(s) already completed.`);

  const engine = createFpcEngine(opts.engine);
  let sinceCheckpoint = 0;

  for (const config of configs) {
    if (done.has(config.index)) continue;
    const result = await runFpcTournament(engine, opts.engine, config, opts.checker);
    const colorOnlyRounds = result.roundsDiverged.filter((d) => d.colorOnly).length;
    const entry: CheckpointEntry = {
      index: config.index,
      seed: config.seed,
      playerCount: config.playerCount,
      rounds: config.rounds,
      variant: config.variant,
      ratingStyle: config.ratingStyle,
      resultStyle: config.resultStyle,
      divergedRounds: result.roundsDiverged.length,
      colorOnlyRounds,
      durationMs: result.durationMs,
      ...(result.error ? { error: result.error } : {}),
    };
    cp.results.push(entry);

    const status = result.error
      ? `ERROR ${result.error}`
      : result.roundsDiverged.length === 0
        ? "clean"
        : `DIVERGED rounds=[${result.roundsDiverged.map((d) => d.round + (d.colorOnly ? "c" : "")).join(",")}]`;
    console.log(
      `[${cp.results.length}/${configs.length}] #${config.index} seed=${config.seed} ` +
        `${config.playerCount}p/${config.rounds}r ${config.variant} ${config.ratingStyle}/${config.resultStyle} ` +
        `(${result.durationMs}ms) ${status}`
    );
    if (result.error || result.roundsDiverged.length > 0) {
      const dump = dumpFailure(opts, result);
      console.log(`  dumped: ${dump}.{trfx,checker.txt}`);
    }

    if (++sinceCheckpoint >= 25) {
      saveCheckpoint(opts, cp);
      sinceCheckpoint = 0;
    }
  }
  saveCheckpoint(opts, cp);
  summarize(cp, opts);

  const bad = cp.results.filter((r) => r.error || r.divergedRounds > 0).length;
  process.exit(bad > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

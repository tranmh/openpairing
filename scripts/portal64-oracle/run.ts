/**
 * Runs the Portal64 oracle (scripts/portal64-oracle/README.md) and records its
 * answers as the goldens the differential tests compare OpenPairing with.
 *
 *   npx tsx scripts/portal64-oracle/run.ts            # record the goldens
 *   npx tsx scripts/portal64-oracle/run.ts --check    # fail if a recorded golden is stale
 *   npx tsx scripts/portal64-oracle/run.ts --only pairing,marker
 *
 * PORTAL64_DIR (default: `portal64` beside the repository checkout) is the local Portal64
 * checkout; it is mounted read-only into the PHP container and never copied.
 * Needs docker: builds `openpairing-portal64-oracle:php7.4` (php:7.4-cli +
 * mysqli) and, for every oracle but `pairing` / `marker`, starts a throwaway MariaDB 10.6
 * (tmpfs, removed afterwards) on a private docker network.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  DEDUCTION_CONFIGS,
  GOLDENS,
  STANDINGS_CONFIGS,
  goldenInputs,
  inputsHash,
  deductionCases,
  lineupCases,
  markerCases,
  pairingCases,
  recordedInputs,
  relegationCases,
  seasons,
  squadCases,
  windowCases,
  type OracleName,
} from "./generate";

const ROOT = join(__dirname, "..", "..");
const HERE = __dirname;
const IMAGE = "openpairing-portal64-oracle:php7.4";
const MARIADB = "mariadb:10.6";
const PORTAL64_DIR = process.env.PORTAL64_DIR ?? join(ROOT, "..", "portal64");
/** The oracles that run against the throwaway MariaDB (Portal64's own database class). */
const NEEDS_DATABASE: ReadonlySet<string> = new Set(["standings", "lineup", "squad", "window", "relegation", "deduction"]);


function sh(cmd: string, args: string[], opts: { input?: string; quiet?: boolean } = {}): string {
  const r = spawnSync(cmd, args, {
    input: opts.input,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["pipe", "pipe", opts.quiet ? "pipe" : "inherit"],
  });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.slice(0, 4).join(" ")} … exited ${r.status}${r.stderr ? `: ${r.stderr}` : ""}`);
  }
  return r.stdout;
}

function portal64Commit(): string | null {
  try {
    return execFileSync("git", ["-C", PORTAL64_DIR, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

/**
 * The facts every golden carries: which Portal64, PHP and database produced
 * it, and the SHA-256 of the generated inputs it answers (`inputsSha256`,
 * checked by `portal64-golden-inputs.test.ts` in a plain `npm test`: a
 * changed generator without a re-recorded golden fails there). No date:
 * --check compares them.
 */
function meta(oracle: OracleName): Record<string, unknown> {
  return {
    oracle,
    source: "local Portal64 checkout (PORTAL64_DIR), loaded read-only at run time",
    portal64Commit: portal64Commit(),
    php: "7.4 (php:7.4-cli + mysqli)",
    database: NEEDS_DATABASE.has(oracle) ? "MariaDB 10.6, sql_mode ''" : null,
    generator: "scripts/portal64-oracle/generate.ts",
    inputsSha256: inputsHash(goldenInputs(oracle)),
  };
}

class Oracle {
  private network: string | null = null;
  private db: string | null = null;

  constructor() {
    if (!existsSync(join(PORTAL64_DIR, "portal64/includes/pairing.php"))) {
      throw new Error(`PORTAL64_DIR=${PORTAL64_DIR}: portal64/includes/pairing.php not found`);
    }
    sh("docker", ["build", "-q", "-t", IMAGE, HERE], { quiet: true });
  }

  startDatabase() {
    if (this.db) return;
    const id = `p64oracle-${process.pid}`;
    sh("docker", ["network", "create", id], { quiet: true });
    this.network = id;
    sh(
      "docker",
      [
        "run", "-d", "--rm", "--name", id, "--network", id, "--network-alias", "p64db",
        "--tmpfs", "/var/lib/mysql",
        "-e", "MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1", "-e", "MARIADB_DATABASE=portal64",
        MARIADB, "--sql-mode=",
      ],
      { quiet: true },
    );
    this.db = id;
    for (let i = 0; i < 120; i++) {
      const r = spawnSync("docker", ["exec", id, "mariadb", "-uroot", "-e", "SELECT 1", "portal64"], { stdio: "ignore" });
      if (r.status === 0) return;
      spawnSync("sleep", ["0.5"]);
    }
    throw new Error("MariaDB did not come up");
  }

  stop() {
    if (this.db) spawnSync("docker", ["rm", "-f", this.db], { stdio: "ignore" });
    if (this.network) spawnSync("docker", ["network", "rm", this.network], { stdio: "ignore" });
    this.db = null;
    this.network = null;
  }

  run<T>(command: Exclude<OracleName, "deduction">, input: unknown): T {
    const args = ["run", "--rm", "-i"];
    if (NEEDS_DATABASE.has(command)) {
      this.startDatabase();
      args.push("--network", this.network as string);
    }
    args.push(
      "-v", `${PORTAL64_DIR}:/p:ro`,
      "-v", `${join(HERE, "php")}:/oracle:ro`,
      IMAGE, "php", "/oracle/oracle.php", command,
    );
    return JSON.parse(sh("docker", args, { input: JSON.stringify(input) })) as T;
  }
}

// ------------------------------------------------------------- serializing

/** Pretty at the top, one line per case: diffs stay readable, files stay small. */
function serialize(doc: Record<string, unknown>, listKey: string): string {
  const lines: string[] = ["{"];
  const keys = Object.keys(doc);
  keys.forEach((k, i) => {
    const last = i === keys.length - 1 ? "" : ",";
    if (k === listKey) {
      const list = doc[k] as unknown[];
      lines.push(`  ${JSON.stringify(k)}: [`);
      list.forEach((item, j) => lines.push(`    ${JSON.stringify(item)}${j === list.length - 1 ? "" : ","}`));
      lines.push(`  ]${last}`);
    } else {
      lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(doc[k])}${last}`);
    }
  });
  lines.push("}");
  return lines.join("\n") + "\n";
}

// ----------------------------------------------------------------- oracles

interface Built {
  doc: Record<string, unknown>;
  listKey: string;
}

function buildPairing(o: Oracle): Built {
  const cases = pairingCases();
  const { cases: out } = o.run<{ cases: { id: string; numberOfRounds: number; doubleRound: boolean; rounds: (string[] | null)[] }[] }>(
    "pairing",
    { cases },
  );
  return {
    listKey: "cases",
    doc: {
      meta: meta("pairing"),
      cases: cases.map((c, i) => {
        const { id, ...output } = out[i];
        if (id !== c.id) throw new Error(`pairing: ${id} ≠ ${c.id}`);
        return { id, input: { teams: c.teams, mode: c.mode }, output };
      }),
    },
  };
}

function buildMarker(o: Oracle): Built {
  const cases = markerCases();
  const { cases: out } = o.run<{ cases: { id: string; rows: { rang: number; marks: string[] }[] }[] }>("marker", { cases });
  return {
    listKey: "cases",
    doc: {
      meta: meta("marker"),
      cases: cases.map((c, i) => {
        if (out[i].id !== c.id) throw new Error(`marker: ${out[i].id} ≠ ${c.id}`);
        // One entry per table row, top to bottom: its marks joined by a space ("" = none).
        const marks = out[i].rows.map((r) => r.marks.join(" "));
        return { id: c.id, input: { groups: c.groups, up: c.up, down: c.down }, output: { marks } };
      }),
    },
  };
}

interface RawRow {
  team: number;
  rank: number;
  mp: number;
  bp: number;
  bu: number | null;
  buS: number | null;
  so: number | null;
  wins: number;
  played: number;
  withdrawn: boolean;
  marks: string[];
  deduction: number;
}

/**
 * The standings golden, compacted: the values Portal64 computes once per
 * season (match points, Buchholz, Sonneborn-Berger, wins, games, the
 * forfeit deduction) are stored once (`teams`, by team number); each sort
 * configuration stores its table in order as [team, rank, board points,
 * marks] (board points can differ by configuration: the deduction for
 * won-by-forfeit matches depends on the order).
 */
function buildStandings(o: Oracle): Built {
  const all = seasons();
  const out: { id: string; input: unknown; output: unknown }[] = [];
  const batch = 20;
  for (let i = 0; i < all.length; i += batch) {
    const chunk = all.slice(i, i + batch);
    const res = o.run<{ seasons: { id: string; tables: Record<string, RawRow[]> }[] }>("standings", {
      seasons: chunk,
      configs: STANDINGS_CONFIGS,
    });
    res.seasons.forEach((s, j) => {
      const season = chunk[j];
      if (s.id !== season.id) throw new Error(`standings: ${s.id} ≠ ${season.id}`);
      const first = s.tables[STANDINGS_CONFIGS[0].name];
      const teams: Record<string, [number, number | null, number | null, number | null, number, number, number, boolean]> = {};
      for (const r of first) teams[r.team] = [r.mp, r.bu, r.buS, r.so, r.wins, r.played, r.deduction, r.withdrawn];
      const tables: Record<string, [number, number, number, string[]][]> = {};
      for (const c of STANDINGS_CONFIGS) {
        tables[c.name] = s.tables[c.name].map((r) => {
          const t = teams[r.team];
          const same = [r.mp, r.bu, r.buS, r.so, r.wins, r.played, r.deduction, r.withdrawn];
          if (JSON.stringify(same) !== JSON.stringify(t)) {
            throw new Error(`standings ${s.id}/${c.name}: team ${r.team}'s per-season values differ between configurations`);
          }
          return [r.team, r.rank, r.bp, r.marks];
        });
      }
      out.push({ id: s.id, input: season, output: { teams, tables } });
    });
    process.stderr.write(`standings: ${Math.min(i + batch, all.length)}/${all.length}\n`);
  }
  return {
    listKey: "seasons",
    doc: {
      meta: meta("standings"),
      configs: STANDINGS_CONFIGS,
      teamValues: ["mp", "bu", "buS", "so", "wins", "played", "deduction", "withdrawn"],
      tableRow: ["team", "rank", "bp", "marks"],
      seasons: out,
    },
  };
}

function buildLineup(o: Oracle): Built {
  const cases = lineupCases();
  const { cases: out } = o.run<{ cases: { id: string; violations: unknown[] }[] }>("lineup", { cases });
  return {
    listKey: "cases",
    doc: {
      meta: meta("lineup"),
      cases: cases.map((c, i) => {
        if (out[i].id !== c.id) throw new Error(`lineup: ${out[i].id} ≠ ${c.id}`);
        return { id: c.id, input: c, output: { violations: out[i].violations } };
      }),
    },
  };
}

/** A golden of `{ id, input, output }` per case: Portal64's answer is the oracle's line for the case, without its id. */
function buildCases<I extends { id: string }>(name: "squad" | "window" | "relegation", cases: () => I[]): (o: Oracle) => Built {
  return (o) => {
    const input = cases();
    const { cases: out } = o.run<{ cases: ({ id: string } & Record<string, unknown>)[] }>(name, { cases: input });
    return {
      listKey: "cases",
      doc: {
        meta: meta(name),
        cases: input.map((c, i) => {
          const { id, ...output } = out[i];
          if (id !== c.id) throw new Error(`${name}: ${id} ≠ ${c.id}`);
          return { id, input: c, output };
        }),
      },
    };
  };
}

/**
 * The § 15 (6) golden: the deduction seasons through the standings oracle
 * under one sort configuration (`DEDUCTION_CONFIGS`); per season its table as
 * [team, rank, board points after the deduction, deduction possible, marks].
 */
function buildDeduction(o: Oracle): Built {
  const all = deductionCases();
  const out: { id: string; input: unknown; output: unknown }[] = [];
  for (let i = 0; i < all.length; i += 20) {
    const chunk = all.slice(i, i + 20);
    const res = o.run<{ seasons: { id: string; tables: Record<string, RawRow[]> }[] }>("standings", { seasons: chunk, configs: DEDUCTION_CONFIGS });
    res.seasons.forEach((s, j) => {
      if (s.id !== chunk[j].id) throw new Error(`deduction: ${s.id} ≠ ${chunk[j].id}`);
      const rows = s.tables[DEDUCTION_CONFIGS[0].name].map((r) => [r.team, r.rank, r.bp, r.deduction, r.marks]);
      out.push({ id: s.id, input: chunk[j], output: { rows } });
    });
  }
  return { listKey: "cases", doc: { meta: meta("deduction"), configs: DEDUCTION_CONFIGS, cases: out } };
}

const BUILDERS: Record<OracleName, (o: Oracle) => Built> = {
  pairing: buildPairing,
  marker: buildMarker,
  standings: buildStandings,
  lineup: buildLineup,
  squad: buildCases("squad", squadCases),
  window: buildCases("window", windowCases),
  relegation: buildCases("relegation", relegationCases),
  deduction: buildDeduction,
};

export function main(argv: string[]): number {
  const check = argv.includes("--check");
  const onlyArg = argv.find((a, i) => argv[i - 1] === "--only");
  const only = (onlyArg ? onlyArg.split(",") : Object.keys(GOLDENS)) as OracleName[];
  const oracle = new Oracle();
  let stale = 0;
  try {
    for (const name of only) {
      if (!(name in BUILDERS)) throw new Error(`unknown oracle ${name}`);
      const { doc, listKey } = BUILDERS[name](oracle);
      // The golden records exactly the inputs its hash names.
      const recorded = inputsHash(recordedInputs(doc as Parameters<typeof recordedInputs>[0]));
      if (recorded !== (doc.meta as { inputsSha256: string }).inputsSha256) {
        throw new Error(`${name}: the recorded inputs differ from generate.ts's (${recorded})`);
      }
      const text = serialize(doc, listKey);
      const path = GOLDENS[name];
      if (check) {
        const recorded = existsSync(path) ? readFileSync(path, "utf8") : "";
        if (recorded === text) {
          console.log(`${name}: recorded golden is current (${path.replace(ROOT + "/", "")})`);
        } else {
          stale++;
          const a = recorded.split("\n");
          const b = text.split("\n");
          const at = a.findIndex((line, i) => line !== b[i]);
          console.error(`${name}: recorded golden is STALE (${path.replace(ROOT + "/", "")}), first difference at line ${at + 1}`);
          console.error(`  recorded: ${(a[at] ?? "<missing>").slice(0, 300)}`);
          console.error(`  oracle:   ${(b[at] ?? "<missing>").slice(0, 300)}`);
        }
      } else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
        console.log(`${name}: wrote ${path.replace(ROOT + "/", "")}`);
      }
    }
  } finally {
    oracle.stop();
  }
  return stale === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exit(main(process.argv.slice(2)));
}

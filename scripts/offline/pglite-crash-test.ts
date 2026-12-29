/**
 * Crash safety of the offline database (docs/plans/offline-single-binary.md,
 * finding 10): SIGKILL a process that writes to PGlite at random moments,
 * reopen the data directory, and check that it opens, that every commit the
 * child reported is there and that no transaction is there in part.
 *
 *   npx tsx scripts/offline/pglite-crash-test.ts [--kills 40] [--dir <path>] [--keep]
 *
 * Not part of `npm test` (≈ 2 minutes). The database is opened exactly as the
 * offline profile opens it (`openPGlite`: fsync on, real fsync in the file
 * system), the migrations are the repository's (`applyMigrations`).
 *
 * Two kinds of victims, alternating:
 * - writer: an endless loop of multi-statement transactions (a row in `a`,
 *   500 rows in `bulk`, a row in `b`, the counter `+1`), a CHECKPOINT every
 *   25 commits; prints `B <seq>` before BEGIN and `C <seq>` after COMMIT
 *   returned. Killed 0.3–2.5 s after its start, so some kills land during
 *   start-up / crash recovery, most inside a transaction. The same directory
 *   is reused, crash after crash.
 * - migrate: applies every migration of prisma/migrations to a fresh
 *   directory and is killed part-way (0–0.6 s after it opened the
 *   database). The reopen must run the rest without error and leave every
 *   migration recorded and finished.
 *
 * What it proves: a killed process loses nothing it committed. What it
 * cannot prove: a power cut or an operating-system crash (the page cache is
 * lost too). That depends on fsync reaching the disk; see the plan's
 * "Phase 1 review fixes", finding 10.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyMigrations, readMigrationsDir } from "../../src/lib/offline/migrate";
import { openPGlite, pgliteMigrationExecutor } from "../../src/lib/offline/pglite";

const MIGRATIONS = path.join(__dirname, "..", "..", "prisma", "migrations");
const BULK = 500;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

// ---------- child ----------

async function writer(dir: string): Promise<void> {
  const pg = await openPGlite(dir);
  await pg.exec(`
    CREATE TABLE IF NOT EXISTS a (seq int PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS b (seq int PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS bulk (seq int NOT NULL, k int NOT NULL, pad text NOT NULL);
    CREATE TABLE IF NOT EXISTS counter (id int PRIMARY KEY, n int NOT NULL);
    INSERT INTO counter VALUES (1, 0) ON CONFLICT DO NOTHING;
  `);
  let seq = (await pg.query<{ m: number }>("SELECT coalesce(max(seq), 0)::int AS m FROM a")).rows[0].m;
  process.stdout.write("READY\n");
  for (;;) {
    seq += 1;
    process.stdout.write(`B ${seq}\n`);
    await pg.transaction(async (tx) => {
      await tx.query("INSERT INTO a VALUES ($1)", [seq]);
      await tx.query(`INSERT INTO bulk SELECT $1, k, repeat('x', 200) FROM generate_series(1, ${BULK}) k`, [seq]);
      await tx.query("UPDATE counter SET n = n + 1 WHERE id = 1");
      await tx.query("INSERT INTO b VALUES ($1)", [seq]);
    });
    process.stdout.write(`C ${seq}\n`);
    if (seq % 25 === 0) await pg.exec("CHECKPOINT");
  }
}

async function migrate(dir: string): Promise<void> {
  const pg = await openPGlite(dir);
  process.stdout.write("READY\n");
  const r = await applyMigrations(pgliteMigrationExecutor(pg), await readMigrationsDir(MIGRATIONS));
  process.stdout.write(`DONE ${r.applied.length}\n`);
  await pg.close();
}

// ---------- parent ----------

interface Outcome {
  lines: string[];
  killedAfterMs: number;
  exitedByItself: boolean;
}

/** Kills the child `minMs`–`maxMs` after its start, or after its READY line when `fromReady`. */
function runVictim(
  mode: "writer" | "migrate",
  dir: string,
  minMs: number,
  maxMs: number,
  fromReady = false,
): Promise<Outcome> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...process.execArgv, __filename, "--child", mode, dir], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    let buffer = "";
    const lines: string[] = [];
    const delay = minMs + Math.floor(Math.random() * (maxMs - minMs));
    let killed = false;
    let timer: NodeJS.Timeout | undefined;
    const arm = () => {
      timer ??= setTimeout(() => {
        killed = true;
        child.kill("SIGKILL");
      }, delay);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      const parts = buffer.split("\n");
      buffer = parts.pop() ?? "";
      lines.push(...parts);
      if (fromReady && parts.includes("READY")) arm();
    });
    if (!fromReady) arm();
    child.on("error", reject);
    child.on("exit", () => {
      clearTimeout(timer);
      if (buffer) lines.push(buffer);
      resolve({ lines, killedAfterMs: delay, exitedByItself: !killed });
    });
  });
}

async function verifyWriter(dir: string, reported: Set<number>): Promise<{ rows: number; unreported: number[] }> {
  const pg = await openPGlite(dir);
  try {
    const created = (await pg.query<{ t: string | null }>("SELECT to_regclass('counter')::text AS t")).rows[0].t;
    if (created === null) {
      // Killed before its first transaction committed the schema.
      if (reported.size > 0) throw new Error("schema missing after reported commits");
      return { rows: 0, unreported: [] };
    }
    const nums = async (sql: string) => (await pg.query<{ seq: number }>(sql)).rows.map((r) => r.seq);
    const a = new Set(await nums("SELECT seq FROM a"));
    const b = new Set(await nums("SELECT seq FROM b"));
    const missing = [...reported].filter((s) => !a.has(s));
    if (missing.length > 0) throw new Error(`reported commits missing: ${missing.slice(0, 10).join(", ")}`);
    const aNotB = [...a].filter((s) => !b.has(s));
    const bNotA = [...b].filter((s) => !a.has(s));
    if (aNotB.length || bNotA.length) throw new Error(`half transaction: a\\b=${aNotB} b\\a=${bNotA}`);
    const badBulk = (
      await pg.query<{ seq: number; n: number }>(
        `SELECT seq, count(*)::int AS n FROM bulk GROUP BY seq HAVING count(*) <> ${BULK}
         UNION ALL SELECT seq, 0 FROM a WHERE seq NOT IN (SELECT seq FROM bulk)
         UNION ALL SELECT DISTINCT seq, -1 FROM bulk WHERE seq NOT IN (SELECT seq FROM a)`,
      )
    ).rows;
    if (badBulk.length) throw new Error(`half transaction in bulk: ${JSON.stringify(badBulk.slice(0, 5))}`);
    const n = (await pg.query<{ n: number }>("SELECT n FROM counter WHERE id = 1")).rows[0]?.n ?? 0;
    if (n !== a.size) throw new Error(`counter ${n} != rows ${a.size}`);
    return { rows: a.size, unreported: [...a].filter((s) => !reported.has(s)) };
  } finally {
    await pg.close();
  }
}

async function verifyMigrations(dir: string, expected: number): Promise<number> {
  const pg = await openPGlite(dir);
  try {
    const r = await applyMigrations(pgliteMigrationExecutor(pg), await readMigrationsDir(MIGRATIONS));
    const { rows } = await pg.query<{ n: number; unfinished: number }>(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE finished_at IS NULL)::int AS unfinished FROM "_prisma_migrations"`,
    );
    if (rows[0].n !== expected || rows[0].unfinished !== 0) {
      throw new Error(`migrations: ${rows[0].n} recorded, ${rows[0].unfinished} unfinished, ${expected} expected`);
    }
    return expected - r.applied.length;
  } finally {
    await pg.close();
  }
}

async function main(): Promise<void> {
  const kills = Number(arg("--kills") ?? 40);
  const base = arg("--dir") ?? mkdtempSync(path.join(os.tmpdir(), "op-crash-"));
  mkdirSync(base, { recursive: true });
  const writerDir = path.join(base, "writer");
  const expectedMigrations = (await readMigrationsDir(MIGRATIONS)).length;
  const reported = new Set<number>();
  // Committed, but the kill came before the "C" line: at most one per kill.
  const unreportedSeen = new Set<number>();
  const stats = { writerKills: 0, insideTx: 0, duringStart: 0, migrateKills: 0, migrateCompleted: 0 };
  console.log(`crash test: ${kills} kills, data in ${base}`);
  try {
    for (let i = 1; i <= kills; i++) {
      if (i % 4 === 0) {
        const dir = path.join(base, `migrate-${i}`);
        const out = await runVictim("migrate", dir, 0, 600, true);
        const before = out.exitedByItself ? expectedMigrations : await verifyMigrations(dir, expectedMigrations);
        if (out.exitedByItself) stats.migrateCompleted += 1;
        else stats.migrateKills += 1;
        console.log(
          `#${i} migrate: ${out.exitedByItself ? "finished before the kill" : `killed ${out.killedAfterMs} ms into the run`}, ` +
            `${before}/${expectedMigrations} applied before the reopen, the rest applied by it`,
        );
        rmSync(dir, { recursive: true, force: true });
        continue;
      }
      const out = await runVictim("writer", writerDir, 300, 2500);
      if (out.exitedByItself) throw new Error(`writer exited by itself: ${out.lines.slice(-5).join(" | ")}`);
      for (const l of out.lines) if (l.startsWith("C ")) reported.add(Number(l.slice(2)));
      const last = out.lines.at(-1) ?? "";
      stats.writerKills += 1;
      if (!out.lines.includes("READY")) stats.duringStart += 1;
      else if (last.startsWith("B ")) stats.insideTx += 1;
      const v = await verifyWriter(writerDir, reported);
      const newUnreported = v.unreported.filter((s) => !unreportedSeen.has(s));
      if (newUnreported.length > 1) throw new Error(`${newUnreported.length} commits without a report after one kill (at most 1)`);
      for (const s of newUnreported) unreportedSeen.add(s);
      console.log(
        `#${i} writer: killed after ${out.killedAfterMs} ms (${!out.lines.includes("READY") ? "during start-up" : last.startsWith("B ") ? "inside a transaction" : "between transactions"}), ` +
          `${v.rows} transactions present, all ${reported.size} reported ones among them`,
      );
    }
    console.log(
      `PASS: ${stats.writerKills} writer kills (${stats.insideTx} inside a transaction, ${stats.duringStart} during start-up / recovery), ` +
        `${stats.migrateKills} kills during a migration run (${stats.migrateCompleted} runs finished first); ` +
        `${reported.size} reported commits all present, no partial transaction`,
    );
  } finally {
    if (!process.argv.includes("--keep") && existsSync(base) && !arg("--dir")) rmSync(base, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--child") {
  const [mode, dir] = [process.argv[3], process.argv[4]];
  (mode === "writer" ? writer(dir) : migrate(dir)).catch((e) => {
    console.error(e);
    process.exit(2);
  });
} else {
  main().catch((e) => {
    console.error(`FAIL: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}

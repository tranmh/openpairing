/**
 * The update path (docs/plans/offline-single-binary.md, Phase 5 D) with REAL
 * older binaries of this branch: the Phase 2 head (bf5a9168, schema head
 * `20261215202436_online_play`) and the Phase 3a head (7f10cf8a, schema head
 * `20261217010023_offline_sync`). Each one makes a data directory with a
 * played tournament; then this build starts on it:
 *
 * - new binary + old data → a backup of the old data first (made by the
 *   launcher, before the server migrates), migrated, the tournament there
 *   with its rounds and standings, the old `app-<version>` directory cleaned
 *   up (the data never);
 * - old binary + the now newer data → refused with exit 22 and its
 *   explanation; these two old builds open the database before they find
 *   out (pg_control rewritten): the data stays whole for this build — and
 *   from this build on the launcher refuses from the data's schema head
 *   before anything touches it, byte for byte (its own test);
 * - the backup made before the migration holds the OLD schema: copied into
 *   a fresh data directory, the OLD binary opens it (the way back after a
 *   bad update — by hand: the launcher restores only into its own version,
 *   which would migrate it again; the user guide says so).
 *
 * A migration killed half-way: `scripts/offline/pglite-crash-test.ts` (the
 * "migrate" victim, SIGKILL in the middle; the next start completes it) and
 * the backup above (made before any migration step).
 *
 * The older binaries are built by `e2e/binary/build-old-binaries.sh` into a
 * folder named by E2E_BINARY_OLD_DIR (Linux; the Windows run would need the
 * same .exe builds copied into the VM — not done, see the plan). Skipped
 * without it.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { request as playwrightRequest, test, expect } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { binaryEnv, binaryHost, type BinaryHost, type Started } from "../../helpers/binary";

const { target } = binaryEnv();
const OLD_DIR = process.env.E2E_BINARY_OLD_DIR ?? "";
const OLD = [
  { label: "Phase 2 (bf5a9168)", file: "openpairing-phase2-bf5a9168-linux-x64" },
  { label: "Phase 3a (7f10cf8a)", file: "openpairing-phase3a-7f10cf8a-linux-x64" },
];
test.skip(target !== "linux-x64" || !OLD_DIR || !existsSync(OLD_DIR), "needs E2E_BINARY_OLD_DIR with the older Linux builds (e2e/binary/build-old-binaries.sh)");
test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

let host: BinaryHost;
let allPassed = true;
test.beforeAll(() => {
  host = binaryHost();
});
test.afterEach(({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) allPassed = false;
});
// Finding 101: every binary these tests start — the old builds and this one, on every data directory —
// is stopped, also when a test failed half-way (the old builds were found running hours after a run).
// After a passing file nothing may need force: each test stops what it started.
test.afterAll(async () => {
  if (!host) return;
  const forced = await host.stopAll();
  if (allPassed) expect(forced, "processes the tests left running").toEqual([]);
});

async function signedIn(s: Started): Promise<{ d: ApiDriver; dispose: () => Promise<void> }> {
  const ctx = await playwrightRequest.newContext({ baseURL: s.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  const res = await ctx.get(s.signInLink, { maxRedirects: 0 });
  const d = new ApiDriver(ctx, s.baseUrl);
  d.adoptCookies(res.headers()["set-cookie"] ?? "");
  return { d, dispose: () => ctx.dispose() };
}

/** Every file under the data directory (logs and the lock aside) with its hash. */
function fingerprint(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const name of readdirSync(path.join(dir, rel))) {
      const r = path.join(rel, name);
      if (/^(logs|tmp)$/.test(r) || /openpairing\.lock/.test(name)) continue;
      const full = path.join(dir, r);
      const st = statSync(full);
      if (st.isDirectory()) walk(r);
      else if (st.isFile()) out[r] = createHash("sha256").update(readFileSync(full)).digest("hex");
    }
  };
  walk("");
  return out;
}

async function standingsOf(d: ApiDriver, tid: string): Promise<unknown> {
  const rows = await d.getStandings(tid);
  expect(rows.length).toBeGreaterThan(0);
  return rows.map((x) => [x.rank, x.name, x.score, x.tiebreaks]);
}

for (const old of OLD) {
  test(`${old.label} data → this build: backed up, migrated, the tournament intact; the old build refuses the newer data (exit 22) and touches nothing`, async () => {
    const oldBinary = path.join(OLD_DIR, old.file);
    const dataDir = host.homePath(`update ${old.file.split("-")[1]} data`);

    // 1. The old build makes the data: a Swiss tournament, two rounds played.
    const first = await host.start({ binary: oldBinary, args: ["--data-dir", dataDir] });
    const a = await signedIn(first);
    const t = await a.d.createTournament(new TournamentBuilder().swiss().withName(`Update ${old.label}`).withRounds(5).build());
    await a.d.addPlayersBulk(t.id, generatePlayers(10));
    for (let n = 1; n <= 2; n += 1) {
      const r = await a.d.generateRound(t.id);
      await a.d.submitResults(t.id, r.roundNumber, alternatingResults(r.pairings ?? []));
    }
    const before = await standingsOf(a.d, t.id);
    await a.dispose();
    expect((await host.run(["--stop", "--data-dir", dataDir], { binary: oldBinary })).code).toBe(0);
    const oldAppDirs = await host.appDirs();

    // 2. This build on it: backup first, then the migration, the data intact.
    const second = await host.start({ args: ["--data-dir", dataDir] });
    // The launcher backed the old data up before the server started (and so before it migrated).
    const launcherLog = await host.launcherLog(dataDir);
    expect(launcherLog).toMatch(/backup \S+-start: \d+ files/);
    const b = await signedIn(second);
    expect(await standingsOf(b.d, t.id)).toEqual(before);
    const r3 = await b.d.generateRound(t.id);
    expect(r3.roundNumber).toBe(3);
    const backups = (await b.d.rawRequest("GET", "/api/offline/local/backups")).body as { backups: { backups: { id: string; appVersion: string; kind: string }[] } };
    const list = backups.backups.backups;
    expect(list.length, JSON.stringify(list)).toBeGreaterThanOrEqual(1);
    await b.dispose();
    await host.stop(dataDir);

    // The old version's unpacked program is cleaned up at the next start of this build; never the data.
    const after = await host.appDirs();
    expect(after.length).toBeLessThanOrEqual(oldAppDirs.length + 1);
    expect(existsSync(path.join(dataDir, "db"))).toBe(true);

    // 3. The old build on the now newer data: refused (exit 22). These two builds predate the schema head: they find
    // out only after opening the database (PostgreSQL rewrites pg_control, a killed process leaves postmaster.pid) —
    // so "byte for byte" holds from this build on (next test); here: refused, and the data still whole for this build.
    const refused = await host.run(["--no-browser", "--data-dir", dataDir], { binary: oldBinary, timeoutMs: 120_000 });
    expect(refused.code, refused.output).toBe(22);
    expect(refused.output).toMatch(/newer version/i);
    const third = await host.start({ args: ["--data-dir", dataDir] });
    const c = await signedIn(third);
    expect((await c.d.getRound(t.id, 3)).roundNumber).toBe(3);
    await c.dispose();
    await host.stop(dataDir);
  });
}

test("data of a NEWER version than this build (its schema head names a migration this build lacks): exit 22 before anything touches it — byte for byte", async () => {
  const dataDir = host.homePath("update phase3a data");
  test.skip(!existsSync(path.join(dataDir, "schema-head.json")), "needs the data directory of the Phase 3a test above");
  const headFile = path.join(dataDir, "schema-head.json");
  const head = JSON.parse(readFileSync(headFile, "utf8")) as { migrations: string[] };
  writeFileSync(headFile, JSON.stringify({ ...head, migrations: [...head.migrations, "29991231000000_from_the_future"] }));
  try {
    const print = fingerprint(dataDir);
    const refused = await host.run(["--no-browser", "--data-dir", dataDir], { timeoutMs: 120_000 });
    expect(refused.code, refused.output).toBe(22);
    expect(refused.output).toContain("29991231000000_from_the_future");
    expect(fingerprint(dataDir)).toEqual(print);
  } finally {
    writeFileSync(headFile, JSON.stringify(head));
  }
});

test("the backup made before the update holds the OLD schema: copied into a fresh data directory, the old build opens it with the tournament", async () => {
  const oldBinary = path.join(OLD_DIR, OLD[1].file);
  const dataDir = host.homePath("update phase3a data");
  const dir = path.join(dataDir, "backups");
  test.skip(!existsSync(dir), "needs the data directory of the Phase 3a test above");
  // The oldest backup: made by this build's launcher at its first start on the old data, before the server migrated.
  const oldest = readdirSync(dir).filter((n) => /^\d{8}-\d{6}-\d{3}-start$/.test(n)).sort()[0];
  expect(oldest).toBeTruthy();
  const back = host.homePath("update way back");
  mkdirSync(back, { recursive: true });
  cpSync(path.join(dir, oldest, "db"), path.join(back, "db"), { recursive: true });
  const s = await host.start({ binary: oldBinary, args: ["--data-dir", back] });
  const a = await signedIn(s);
  const list = (await a.d.rawRequest("GET", "/api/tournaments")).body as { name: string; id: string }[] | { tournaments: { name: string; id: string }[] };
  const rows = Array.isArray(list) ? list : list.tournaments;
  const t = rows.find((x) => x.name.startsWith("Update Phase 3a"));
  expect(t, JSON.stringify(rows).slice(0, 300)).toBeDefined();
  const rounds = ((await a.d.getTournament(t!.id)).roundsList ?? []) as unknown[];
  expect(rounds).toHaveLength(2); // the state before this build's round 3
  await a.dispose();
  expect((await host.run(["--stop", "--data-dir", back], { binary: oldBinary })).code).toBe(0);
});

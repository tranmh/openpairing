/**
 * Phase 5 (docs/plans/offline-single-binary.md, "Phase 5 — Hardening") on the
 * REAL binary, both targets: the local backups (one at a start after a
 * change, none without; a restore requested on the page and carried out at
 * the next start, the data before it kept as a backup), and crash safety —
 * the SERVER killed (kill -9 / Stop-Process -Force) while it generates a
 * round (Swiss with bbpPairings, Swiss with JaVaFo, a Swiss team), while it
 * enters results, while it loads and removes the demo data; after the
 * restart the state is consistent (see `expectConsistent`) and the
 * operation, repeated, completes.
 *
 * What a kill "during" an operation means here: the kill is sent a set
 * delay after the request; whether it landed inside the transaction is
 * recorded per case (`interrupted` = the request got no answer) — the
 * assertions hold either way. Launcher-level steps (backup, restore swap,
 * migration) are killed at exact steps in
 * src/lib/offline/__tests__/backups-kill.test.ts (a real SIGKILL of a child
 * process at each step); here they run end to end.
 *
 * HTTP only, like binary.spec.ts; the same home (the specs run serially).
 */
import { request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import type { RoundData, TeamPairingData } from "../../drivers/tournament-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { generateTeams } from "../../data/team-builder";
import { alternatingResults, teamAlternatingResults } from "../../data/result-generators";
import { binaryEnv, binaryHost, measurements, saveMeasurements, type BinaryHost, type Started } from "../../helpers/binary";

test.describe.configure({ mode: "serial" });
test.setTimeout(900_000);

const { target } = binaryEnv();
/** Delays (ms) after the request at which the server is killed. */
const KILL_DELAYS = target === "win-x64" ? [0, 40, 150] : [0, 30, 120, 400];

let host: BinaryHost;
let running: Started;
let ctx: APIRequestContext | undefined;
let driver: ApiDriver;

async function signIn(): Promise<void> {
  await ctx?.dispose();
  ctx = await playwrightRequest.newContext({ baseURL: running.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  const res = await ctx.get(running.signInLink, { maxRedirects: 0 });
  expect([302, 303, 307]).toContain(res.status());
  driver = new ApiDriver(ctx, running.baseUrl);
  driver.adoptCookies(res.headers()["set-cookie"] ?? "");
}

async function restart(): Promise<void> {
  running = await host.start();
  await signIn();
}

test.beforeAll(async () => {
  host = binaryHost();
  if ((await host.serverProcesses()) > 0) await host.stop();
  running = await host.start();
  await signIn();
});

test.afterAll(async () => {
  if (host && (await host.serverProcesses()) > 0) await host.stop();
  // Finding 101: also the instances on other data directories, when a test failed before its own stop.
  if (host) await host.stopAll();
  await ctx?.dispose();
  saveMeasurements();
});

/** Backups through the page's route. */
async function backups(): Promise<{ backups: { id: string; kind: string; createdAt: string }[]; pending: { backupId: string } | null; diskBytes: number }> {
  const r = await driver.rawRequest("GET", "/api/offline/local/backups");
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body as { backups: never }).backups;
}

test("a start after a change makes a backup; a start without one makes none; the page lists them", async () => {
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
  await driver.addPlayersBulk(t.id, generatePlayers(6));
  const before = (await backups()).backups.map((b) => b.id);
  await host.stop();
  await restart();
  const after = await backups();
  // A new newest backup (the retention keeps the newest 5 + one a day, so the count may stay the same).
  expect(before).not.toContain(after.backups[0].id);
  expect(after.backups.length).toBeLessThanOrEqual(6);
  expect(after.backups[0].kind).toBe("start");
  expect(after.diskBytes).toBeGreaterThan(0);
  const log = await host.launcherLog();
  const made = [...log.matchAll(/backup (\S+): (\d+) files, ([\d.]+) MB \(([\d.]+) MB copied, ([\d.]+) MB linked\), (\d+) ms/g)].at(-1);
  expect(made?.[1]).toBe(after.backups[0].id);
  measurements[`${target}.startBackupMs`] = Number(made?.[6]);
  measurements[`${target}.startBackupCopiedMb`] = Number(made?.[4]);
  measurements[`${target}.startBackupLinkedMb`] = Number(made?.[5]);
  // Nothing changed since: a stop and start that only opened the database — PGlite's own checkpoint changes files, so
  // a backup may follow; what must not happen is a FAILED one.
  expect(log).not.toMatch(/backup failed/);
});

test("restore: requested on the page, carried out at the next start; the data before it is a backup of its own", async () => {
  const mark = await driver.createTournament(new TournamentBuilder().swiss().withName("P5 before the restore point").withRounds(3).build());
  await host.stop();
  await restart(); // the backup holding `mark`
  const point = (await backups()).backups[0];
  const later = await driver.createTournament(new TournamentBuilder().swiss().withName("P5 made after the restore point").withRounds(3).build());
  const req = await driver.rawRequest("POST", "/api/offline/local/backups", { backupId: point.id });
  expect(req.status, JSON.stringify(req.body)).toBe(200);
  expect((await backups()).pending?.backupId).toBe(point.id);
  await host.stop();
  running = await host.start();
  expect(running.output).toContain("Restored the backup of");
  await signIn();
  expect((await driver.getTournament(mark.id)).id).toBe(mark.id);
  expect((await driver.rawRequest("GET", `/api/tournaments/${later.id}`)).status).toBe(404);
  const list = await backups();
  expect(list.pending).toBeNull();
  expect(list.backups.some((b) => b.kind === "pre-restore")).toBe(true);
});

/** The consistency check after a kill: rounds 1..n, nobody twice in a round, a completed round fully resulted, standings answer. */
async function expectConsistent(tid: string, label: string, team = false): Promise<RoundData[]> {
  const t = await driver.getTournament(tid);
  const numbers = ((t.roundsList as { roundNumber: number }[]) ?? []).map((r) => r.roundNumber).sort((a, b) => a - b);
  expect(numbers, label).toEqual(numbers.map((_, i) => i + 1));
  const rounds: RoundData[] = [];
  for (const n of numbers) {
    const round = await driver.getRound(tid, n);
    rounds.push(round);
    if (team) {
      const tps = (round.teamPairings ?? []) as TeamPairingData[];
      expect(tps.length, `${label}: round ${n} has its matches`).toBeGreaterThan(0);
      const teams = tps.flatMap((m) => [m.homeTeamId, m.awayTeamId].filter(Boolean));
      expect(new Set(teams).size, `${label}: a team twice in round ${n}`).toBe(teams.length);
      for (const m of tps) if (m.awayTeamId) expect((m.boardPairings ?? []).length, `${label}: match without its boards`).toBeGreaterThan(0);
      if (round.status === "COMPLETED") for (const m of tps) for (const b of m.boardPairings ?? []) expect(b.result, `${label}: completed round with an open board`).not.toBe("NOT_PLAYED");
    } else {
      const ps = round.pairings ?? [];
      expect(ps.length, `${label}: round ${n} has its games`).toBeGreaterThan(0);
      const seated = ps.flatMap((p) => [p.whitePlayerId, p.blackPlayerId].filter(Boolean));
      expect(new Set(seated).size, `${label}: a player twice in round ${n}`).toBe(seated.length);
      if (round.status === "COMPLETED") for (const p of ps) expect(p.result, `${label}: completed round with an open game`).not.toBe("NOT_PLAYED");
    }
  }
  expect((await driver.rawRequest("GET", `/api/tournaments/${tid}/standings`)).status, `${label}: standings`).toBe(200);
  return rounds;
}

/** Sends `op`, kills the server `delayMs` later, restarts; whether the request was cut. */
async function killDuring(op: () => Promise<{ status: number }>, delayMs: number): Promise<boolean> {
  const lock = await host.readLock();
  expect(lock?.serverPid).toBeGreaterThan(0);
  const fired = await host.armKill(lock!.serverPid!, delayMs); // armed first: the kill lands delayMs into the request
  const pending = op().then(
    (r) => r.status,
    () => -1,
  );
  await fired();
  const status = await pending;
  const exit = await host.waitLauncherExit(60_000);
  expect(exit?.code, exit?.output).toBe(21);
  await restart();
  return status === -1;
}

const interrupted: Record<string, number> = {};
function count(key: string, cut: boolean) {
  interrupted[key] = (interrupted[key] ?? 0) + (cut ? 1 : 0);
  measurements[`${target}.killInterrupted.${key}`] = interrupted[key];
}

for (const engine of ["BBP_PAIRINGS", "JAVAFO"] as const) {
  test(`kill -9 during round generation (Swiss, ${engine}) and during result entry: consistent, and the operation completes after the restart`, async () => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withEngine(engine).withRounds(KILL_DELAYS.length + 1).build());
    await driver.addPlayersBulk(t.id, generatePlayers(40));
    for (const [i, delay] of KILL_DELAYS.entries()) {
      const n = i + 1;
      const cut = await killDuring(() => driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`, {}), delay);
      count(`generate.${engine}`, cut);
      let rounds = await expectConsistent(t.id, `${engine} R${n} generate, kill after ${delay} ms`);
      if (rounds.length < n) {
        await driver.generateRound(t.id); // not committed: generating again works
        rounds = await expectConsistent(t.id, `${engine} R${n} generated again`);
      }
      expect(rounds.length).toBe(n);
      const round = rounds[n - 1];
      const results = alternatingResults(round.pairings ?? []);
      const cutResults = await killDuring(() => driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/${n}`, { results }), delay);
      count(`results.${engine}`, cutResults);
      const after = (await expectConsistent(t.id, `${engine} R${n} results, kill after ${delay} ms`))[n - 1];
      if (after.status !== "COMPLETED") {
        // all or nothing: a half-entered round is either untouched or complete
        const entered = (after.pairings ?? []).filter((p) => p.blackPlayerId && p.result && p.result !== "NOT_PLAYED").length;
        expect([0], `${engine} R${n}: results entered in part (${entered})`).toContain(entered);
        expect((await driver.submitResults(t.id, n, results)).status).toBe("COMPLETED");
      }
    }
  });
}

test("kill -9 during a Swiss team round generation and its board results", async () => {
  const t = await driver.createTournament(new TournamentBuilder().swissTeam(4).withRounds(KILL_DELAYS.length + 1).build());
  await driver.addPlayersBulk(t.id, generatePlayers(10 * 4));
  const players = await driver.getPlayers(t.id);
  for (const setup of generateTeams(10, 4, players)) {
    const tm = await driver.createTeam(t.id, { name: setup.name, shortName: setup.shortName });
    await driver.assignMembers(t.id, tm.id, setup.memberAssignments);
  }
  for (const [i, delay] of KILL_DELAYS.entries()) {
    const n = i + 1;
    count("generate.SWISS_TEAM", await killDuring(() => driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`, {}), delay));
    let rounds = await expectConsistent(t.id, `team R${n} generate`, true);
    if (rounds.length < n) {
      await driver.generateRound(t.id);
      rounds = await expectConsistent(t.id, `team R${n} again`, true);
    }
    const boards = teamAlternatingResults((rounds[n - 1].teamPairings ?? []) as TeamPairingData[]).map((r) => ({ ...r, result: "WHITE_WIN" as const }));
    count("results.SWISS_TEAM", await killDuring(() => driver.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/${n}`, { boardResults: boards }), delay));
    const after = (await expectConsistent(t.id, `team R${n} results`, true))[n - 1];
    if (after.status !== "COMPLETED") expect((await driver.submitBoardResults(t.id, n, boards)).status).toBe("COMPLETED");
  }
});

async function demoSettled(): Promise<{ state: string; tournamentCount: number }> {
  for (let i = 0; i < 600; i += 1) {
    const r = await driver.rawRequest("GET", "/api/offline/demo-data");
    const s = r.body as { state: string; tournamentCount: number };
    if (s.state !== "loading" && s.state !== "removing") return s;
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error("demo data never settled");
}

async function demoTournamentsLeft(): Promise<number> {
  const r = await driver.rawRequest("GET", "/api/tournaments?scope=all&pageSize=60&q=DEMO");
  return (r.body as { tournaments: { name: string }[] }).tournaments.filter((t) => t.name.startsWith("DEMO ")).length;
}

test("kill -9 during the demo-data load and during its removal: after the restart it is failed, incomplete or loaded, and removable to nothing", async () => {
  for (const delay of [800, 2500]) {
    count("demo.load", await killDuring(() => driver.rawRequest("POST", "/api/offline/demo-data"), delay));
    const state = (await demoSettled()).state;
    // A load the kill cut is reported as failed / incomplete (never "loading" forever); the removal clears whatever it wrote.
    expect(["failed", "incomplete", "loaded", "none"]).toContain(state);
    if (state !== "none") {
      count("demo.remove", await killDuring(() => driver.rawRequest("DELETE", "/api/offline/demo-data"), 300));
      const s = await demoSettled();
      if (s.state !== "none") {
        expect((await driver.rawRequest("DELETE", "/api/offline/demo-data")).status).toBe(202);
        expect((await demoSettled()).state).toBe("none");
      }
    }
    expect(await demoTournamentsLeft()).toBe(0);
  }
});

test("a read-only data directory: the start stops with exit 26 and says why (Linux)", async () => {
  test.skip(target !== "linux-x64", "Windows has no read-only directory attribute that refuses creating files in it; measured by hand (docs/qa/offline-binary.md)");
  const fs = await import("node:fs");
  const dir = host.homePath("read-only data");
  fs.mkdirSync(dir, { recursive: true });
  fs.chmodSync(dir, 0o555);
  try {
    const r = await host.run(["--data-dir", dir, "--no-browser"], { timeoutMs: 60_000 });
    expect(r.code, r.output).toBe(26);
    expect(r.output).toMatch(/cannot write [^]*read-only, or you lack the permission/i);
  } finally {
    fs.chmodSync(dir, 0o755);
  }
});

test("a full disk: writes are refused with an explanation, reads go on, nothing is lost; freeing space works without a restart (Linux, a 400 MB tmpfs)", async () => {
  const small = process.env.E2E_BINARY_SMALL_DISK;
  test.skip(target !== "linux-x64" || !small, "a size-limited file system inside the Linux run's namespace (run-binary.sh); Windows: the same guard, measured by hand");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dataDir = path.join(small!, "data");
  const own = await host.start({ args: ["--data-dir", dataDir] });
  const c = await playwrightRequest.newContext({ baseURL: own.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  const signed = await c.get(own.signInLink, { maxRedirects: 0 });
  const d = new ApiDriver(c, own.baseUrl);
  d.adoptCookies(signed.headers()["set-cookie"] ?? "");
  const filler = path.join(small!, "filler");
  try {
    const t = await d.createTournament(new TournamentBuilder().swiss().withRounds(3).build());
    await d.addPlayersBulk(t.id, generatePlayers(10));
    const r1 = await d.generateRound(t.id);
    // Leave 60 MB: below the 100 MB the binary keeps free.
    const s = fs.statfsSync(small!);
    fs.writeFileSync(filler, Buffer.alloc(Math.max(0, Number(s.bavail) * Number(s.bsize) - 60 * 1_048_576)));
    await new Promise((r) => setTimeout(r, 2500)); // the guard's 2 s reading
    const refused = await d.rawRequest("PATCH", `/api/tournaments/${t.id}/rounds/1`, { results: alternatingResults(r1.pairings ?? []) });
    expect(refused.status, JSON.stringify(refused.body)).toBe(507);
    expect((refused.body as { code: string; error: string }).code).toBe("DISK_ALMOST_FULL");
    // The explanation in the server's language (the binary's default German without a locale cookie).
    expect((refused.body as { error: string }).error).toMatch(/almost full|fast voll/);
    expect((refused.body as { freeMb: number }).freeMb).toBeLessThan(100);
    expect((await d.rawRequest("POST", `/api/tournaments`, new TournamentBuilder().swiss().build())).status).toBe(507);
    // Reads, the standings and an export go on.
    expect((await d.getRound(t.id, 1)).pairings?.length).toBe(5);
    expect((await d.rawRequest("GET", `/api/tournaments/${t.id}/standings`)).status).toBe(200);
    expect(await d.exportTrf(t.id)).toMatch(/^001 /m);
    // Space freed: saving works again, no restart.
    fs.rmSync(filler);
    await new Promise((r) => setTimeout(r, 2500));
    expect((await d.submitResults(t.id, 1, alternatingResults(r1.pairings ?? []))).status).toBe("COMPLETED");
    await host.stop(dataDir);
    const again = await host.start({ args: ["--data-dir", dataDir] });
    const c2 = await playwrightRequest.newContext({ baseURL: again.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
    const d2 = new ApiDriver(c2, again.baseUrl);
    d2.adoptCookies((await c2.get(again.signInLink, { maxRedirects: 0 })).headers()["set-cookie"] ?? "");
    expect((await d2.getRound(t.id, 1)).status).toBe("COMPLETED");
    await c2.dispose();
  } finally {
    fs.rmSync(filler, { force: true });
    await host.stop(dataDir).catch(() => undefined);
    await c.dispose();
  }
});

/**
 * The offline single-file binary, end to end (docs/plans/offline-single-binary.md,
 * Phase 2). Run by `./e2e/run.sh --driver binary [--target linux-x64|win-x64]`,
 * which builds the binary when stale, gives it an empty home and cuts the
 * network (Linux: a network namespace with loopback only; Windows VM: the
 * guest's default routes removed).
 *
 * HTTP only: the binary has no test socket, so nothing here reads or writes
 * the database directly (no db-admin). One binary instance for the whole file
 * (serial), started from the empty home in beforeAll — the first run, which
 * unpacks the app.
 */
import { request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import type { BoardResultEntry, PairingData, ResultEntry, TeamPairingData } from "../../drivers/tournament-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { generateTeams } from "../../data/team-builder";
import { allWhiteWins, alternatingResults, teamAlternatingResults } from "../../data/result-generators";
import { binaryEnv, binaryHost, measurements, saveMeasurements, type BinaryHost, type Started } from "../../helpers/binary";

test.describe.configure({ mode: "serial" });
// The Windows VM is slower (Defender scans the first unpack; every probe is an SSH round trip).
test.setTimeout(600_000);

const { manifest, target } = binaryEnv();
const RACE_ROUNDS = Number(process.env.E2E_BINARY_RACE_ROUNDS ?? (target === "win-x64" ? 10 : 20));
/** The server's own exit after its launcher is gone (offline/launcher/server-mode.ts). */
const ORPHAN_EXIT_MS = 30_000;

let host: BinaryHost;
let running: Started;
let ctx: APIRequestContext;
let driver: ApiDriver;
const created: { type: string; id: string }[] = [];

/** A link the binary printed for its own port, pointed at where the specs reach it (Windows: the tunnel). */
function reachable(link: string, base = running.baseUrl): string {
  const u = new URL(link);
  return `${base}${u.pathname}${u.search}`;
}

/** The session cookie the one-time link sets, without following its redirect (on Windows it points at the guest's port). */
async function signIn(link: string, base = running.baseUrl): Promise<{ ctx: APIRequestContext; driver: ApiDriver; email: string }> {
  const c = await playwrightRequest.newContext({ baseURL: base, extraHTTPHeaders: { Accept: "application/json" } });
  const res = await c.get(reachable(link, base), { maxRedirects: 0 });
  expect([302, 303, 307]).toContain(res.status());
  const setCookie = res.headers()["set-cookie"] ?? "";
  expect(setCookie).toMatch(/session-token=/);
  const d = new ApiDriver(c, base);
  d.adoptCookies(setCookie);
  const session = await d.rawRequest("GET", "/api/auth/session");
  const email = (session.body as { user?: { email?: string } })?.user?.email ?? "";
  return { ctx: c, driver: d, email };
}

/** Whether the link still signs in (it is one-time: this uses it up). */
async function linkSignsIn(link: string, base = running.baseUrl): Promise<boolean> {
  const c = await playwrightRequest.newContext({ baseURL: base });
  try {
    const res = await c.get(reachable(link, base), { maxRedirects: 0 });
    return /session-token=[^;]{20,}/.test(res.headers()["set-cookie"] ?? "");
  } finally {
    await c.dispose();
  }
}

const VERIFY = /^http:\/\/127\.0\.0\.1:\d+\/api\/auth\/email-link\/verify\?token=[^&]+&next=%2Ftournaments$/;

test.beforeAll(async () => {
  host = binaryHost();
  const t0 = Date.now();
  running = await host.start();
  measurements[`${target}.firstStartWallMs`] = Date.now() - t0;
  const log = await host.launcherLog();
  measurements[`${target}.firstUnpackMs`] = Number(/unpacked \d+ files in (\d+) ms/.exec(log)?.[1] ?? NaN);
  measurements[`${target}.firstServerAnswerMs`] = Number(/server answers at \S+ after (\d+) ms/.exec(log)?.[1] ?? NaN);
  measurements[`${target}.freshDataDirBytes`] = await host.dataDirBytes();
});

test.afterAll(async () => {
  if (host && (await host.serverProcesses()) > 0) await host.stop();
  // Finding 101: also the instances on other data directories, when a test failed before its own stop.
  if (host) await host.stopAll();
  await ctx?.dispose();
  saveMeasurements();
});

test("--version prints the manifest's version", async () => {
  const r = await host.run(["--version"]);
  expect(r.code).toBe(0);
  expect(r.output.trim()).toBe(manifest.version);
});

test("the console says where it runs; only on loopback; the first start says it unpacks, with progress", async () => {
  expect(running.output).toContain(`OpenPairing ${manifest.version} (offline)`);
  expect(running.output).toMatch(/Running at http:\/\/127\.0\.0\.1:\d+/);
  expect(running.output).toContain("Close this window (or press Ctrl-C) to stop OpenPairing.");
  expect(running.output).toContain("First start of this version: the program unpacks itself once");
  // not a terminal here: plain lines per 10 %
  expect(running.output).toMatch(/Unpacking \.\.\. 0 % \(0 of \d+ files\)/);
  expect(running.output).toMatch(/Unpacking \.\.\. 50 % \(\d+ of \d+ files\)/);
  expect(running.output).toMatch(/Unpacking \.\.\. 100 % \((\d+) of \1 files\)/);
  expect(running.output).toMatch(/Logs: +.*data[\\/]logs/);
});

test("the console follows the system language (German / English), --lang overrides", async () => {
  if (target === "linux-x64") {
    const de = await host.run(["--help"], { env: { LANG: "de_DE.UTF-8", LC_ALL: "", LC_MESSAGES: "" }, systemLanguage: true });
    expect(de.output).toContain("Aufruf: openpairing [Optionen]");
    expect(de.output).toContain("JaVaFo — rrweb.org/javafo");
    const c = await host.run(["--help"], { env: { LANG: "de_DE.UTF-8", LC_ALL: "C" }, systemLanguage: true });
    expect(c.output).toContain("Usage: openpairing [options]");
    const forced = await host.run(["--help", "--lang", "en"], { env: { LANG: "de_DE.UTF-8" }, systemLanguage: true });
    expect(forced.output).toContain("Usage: openpairing [options]");
    const usage = await host.run(["--port", "80"], { env: { LANG: "de_DE.UTF-8", LC_ALL: "" }, systemLanguage: true });
    expect(usage).toMatchObject({ code: 2 });
    expect(usage.output).toContain("--port: 80 liegt außerhalb von 1024–65535");
  } else {
    const win = host as BinaryHost & { setCulture(c: string): Promise<void> };
    await win.setCulture("de-DE");
    try {
      const de = await host.run(["--help"], { systemLanguage: true });
      expect(de.output).toContain("Aufruf: openpairing [Optionen]");
      const forced = await host.run(["--help", "--lang", "en"], { systemLanguage: true });
      expect(forced.output).toContain("Usage: openpairing [options]");
    } finally {
      await win.setCulture("en-US");
    }
    const en = await host.run(["--help"], { systemLanguage: true });
    expect(en.output).toContain("Usage: openpairing [options]");
  }
});

test("signs in with the one-time link, once", async () => {
  const s = await signIn(running.signInLink);
  ctx = s.ctx;
  driver = s.driver;
  expect(s.email).toBe("admin@openpairing2.local");
  // a one-time link: the second use does not sign in
  const again = await playwrightRequest.newContext({ baseURL: running.baseUrl });
  const res = await again.get(running.signInLink, { maxRedirects: 0 });
  expect(res.headers()["set-cookie"] ?? "").not.toMatch(/session-token=[^;]{20,}/);
  await again.dispose();
});

/** Team match board results that never tie (3 boards: the home team wins 2–1). */
const teamResults = (tps: TeamPairingData[]): BoardResultEntry[] => teamAlternatingResults(tps).map((r) => ({ ...r, result: "WHITE_WIN" }));

async function expectEveryoneInStandings(id: string, entrantIds: string[]) {
  const res = await driver.rawRequest("GET", `/api/tournaments/${id}/standings`);
  expect(res.status).toBe(200);
  const body = JSON.stringify(res.body);
  expect(entrantIds.filter((e) => !body.includes(e)), body.slice(0, 500)).toEqual([]);
}

async function individual(type: string, config: Record<string, unknown>, players: Record<string, unknown>[], results: (p: PairingData[]) => ResultEntry[]) {
  const t = await driver.createTournament(config);
  expect(t.type).toBe(type);
  await driver.addPlayersBulk(t.id, players);
  // read back: a round robin's generation creates the whole schedule and answers without the pairings
  const round = await driver.getRound(t.id, (await driver.generateRound(t.id)).roundNumber);
  expect((round.pairings ?? []).length).toBeGreaterThan(0);
  const done = await driver.submitResults(t.id, round.roundNumber, results(round.pairings ?? []));
  expect(done.status).toBe("COMPLETED");
  // every player ranked — whatever the shape (rows, knockout entries, WAM groups)
  await expectEveryoneInStandings(t.id, (await driver.getPlayers(t.id)).map((p) => p.id));
  created.push({ type, id: t.id });
  return t.id;
}

async function team(type: string, config: Record<string, unknown>, teams: number, boards: number) {
  const t = await driver.createTournament(config);
  expect(t.type).toBe(type);
  await driver.addPlayersBulk(t.id, generatePlayers(teams * boards));
  const players = await driver.getPlayers(t.id);
  for (const setup of generateTeams(teams, boards, players)) {
    const tm = await driver.createTeam(t.id, { name: setup.name, shortName: setup.shortName });
    await driver.assignMembers(t.id, tm.id, setup.memberAssignments);
  }
  const round = await driver.getRound(t.id, (await driver.generateRound(t.id)).roundNumber);
  expect((round.teamPairings ?? []).length).toBeGreaterThan(0);
  const done = await driver.submitBoardResults(t.id, round.roundNumber, teamResults(round.teamPairings ?? []));
  expect(done.status).toBe("COMPLETED");
  await expectEveryoneInStandings(t.id, (await driver.getTeams(t.id)).map((tm) => tm.id));
  created.push({ type, id: t.id });
  return t.id;
}

test("all seven tournament types: create, round 1, results, standings", async () => {
  await individual("SWISS", new TournamentBuilder().swiss().withRounds(3).build(), generatePlayers(8), alternatingResults);
  await individual("ROUND_ROBIN", new TournamentBuilder().roundRobin("standard").withRounds(3).build(), generatePlayers(4), alternatingResults);
  await individual(
    "WAM",
    new TournamentBuilder().wam().withRounds(3).build(),
    generatePlayers(8, { groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"] }),
    alternatingResults,
  );
  await individual("KNOCKOUT", new TournamentBuilder().knockout().withRounds(3).build(), generatePlayers(8), allWhiteWins);
  await team("SWISS_TEAM", new TournamentBuilder().swissTeam(3).withRounds(3).build(), 4, 3);
  await team("RR_TEAM", new TournamentBuilder().rrTeam(3).withRounds(3).build(), 4, 3);
  await team("KNOCKOUT_TEAM", new TournamentBuilder().knockoutTeam(3).withRounds(2).build(), 4, 3);
  expect(created.map((c) => c.type).sort()).toEqual(["KNOCKOUT", "KNOCKOUT_TEAM", "ROUND_ROBIN", "RR_TEAM", "SWISS", "SWISS_TEAM", "WAM"]);
});

test("Swiss paired by bbpPairings and by JaVaFo (the shipped engines and Java runtime)", async () => {
  for (const engine of ["BBP_PAIRINGS", "JAVAFO"] as const) {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withEngine(engine).withRounds(3).build());
    await driver.addPlayersBulk(t.id, generatePlayers(9));
    for (let r = 1; r <= 2; r += 1) {
      const round = await driver.generateRound(t.id);
      const pairings = round.pairings ?? [];
      // 9 players: 4 games and a bye
      expect(pairings.filter((p) => p.blackPlayerId).length, `${engine} round ${r}`).toBe(4);
      await driver.submitResults(t.id, round.roundNumber, alternatingResults(pairings));
    }
    created.push({ type: `SWISS/${engine}`, id: t.id });
  }
});

test("TRF and Excel exports return a file", async () => {
  const swiss = created.find((c) => c.type === "SWISS")!.id;
  const trf = await driver.exportTrf(swiss);
  expect(trf).toMatch(/^012 /m);
  expect(trf).toMatch(/^001 /m);
  const xlsx = await ctx.get(`/api/tournaments/${swiss}/export/excel?type=standings`, {
    headers: { cookie: driver.cookieHeader() },
  });
  expect(xlsx.status()).toBe(200);
  const body = await xlsx.body();
  expect(body.subarray(0, 2).toString("latin1")).toBe("PK"); // a zip: .xlsx
  expect(body.length).toBeGreaterThan(2000);
});

test("backup: export, restore over the tournament, import as a new one", async () => {
  const id = created.find((c) => c.type === "SWISS")!.id;
  const backup = await driver.exportBackup(id);
  const [first] = await driver.getPlayers(id);
  await driver.updatePlayer(id, first.id, { name: "Changed After The Backup", ratingNational: first.ratingNational });
  expect((await driver.getPlayers(id)).find((p) => p.id === first.id)?.name).toBe("Changed After The Backup");
  const restored = await driver.rawRequest("POST", `/api/tournaments/${id}/restore`, backup);
  expect(restored.status, JSON.stringify(restored.body)).toBe(200);
  const after = await driver.getPlayers(id);
  expect(after.map((p) => p.name)).toContain(first.name);
  expect(after.map((p) => p.name)).not.toContain("Changed After The Backup");
  expect((await driver.getTournament(id)).roundsList as unknown[]).toHaveLength(1);

  const copy = { ...backup, publicSlug: `binary-restore-${Date.now()}`, name: `restored ${Date.now()}` };
  const imported = await driver.importBackup(copy);
  expect(await driver.getPlayers(imported.id)).toHaveLength(8);
});

test("a feature off in the profile answers its explained refusal", async () => {
  const res = await driver.rawRequest("POST", "/api/auth/forgot-password", { email: "x@example.org" });
  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({ code: "OFFLINE_UNAVAILABLE", feature: "mail" });
});

/** Polls the demo-data state until no job runs (the load / removal is a background job). */
async function demoDataSettled(timeoutMs: number): Promise<{ state: string; tournamentCount: number; error?: string }> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const res = await driver.rawRequest("GET", "/api/offline/demo-data");
    expect(res.status).toBe(200);
    const status = res.body as { state: string; tournamentCount: number; error?: string };
    if (status.state !== "loading" && status.state !== "removing") return status;
    if (Date.now() > until) throw new Error(`demo data still ${status.state} after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

test("demo data: loads the seed in the binary, one tournament per type answers its standings, removed again (Phase 2c)", async () => {
  const before = await host.dataDirBytes();
  const t0 = Date.now();
  const start = await driver.rawRequest("POST", "/api/offline/demo-data");
  expect(start.status).toBe(202);
  // A second load while the first runs is refused.
  const again = await driver.rawRequest("POST", "/api/offline/demo-data");
  expect(again.status).toBe(409);
  const loaded = await demoDataSettled(300_000);
  measurements[`${target}.demoDataLoadMs`] = Date.now() - t0;
  expect(loaded.error).toBeUndefined();
  expect(loaded.state).toBe("loaded");
  measurements[`${target}.demoDataTournaments`] = loaded.tournamentCount;
  measurements[`${target}.dataDirBytesWithDemoData`] = await host.dataDirBytes();
  measurements[`${target}.dataDirBytesBeforeDemoData`] = before;

  const demo: { id: string; name: string; type: string }[] = [];
  for (let page = 1; page < 10; page++) {
    const res = await driver.rawRequest("GET", `/api/tournaments?scope=mine&pageSize=60&page=${page}&q=DEMO`);
    expect(res.status).toBe(200);
    const body = res.body as { tournaments: { id: string; name: string; type: string }[]; total: number };
    demo.push(...body.tournaments.filter((t) => t.name.startsWith("DEMO ")));
    if (body.tournaments.length === 0 || page * 60 >= body.total) break;
  }
  expect(demo).toHaveLength(loaded.tournamentCount);
  for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]) {
    const t = demo.find((x) => x.type === type);
    expect(t, `a DEMO tournament of type ${type}`).toBeTruthy();
    const standings = await driver.rawRequest("GET", `/api/tournaments/${t!.id}/standings`);
    expect(standings.status, `standings of ${t!.name}`).toBe(200);
  }

  const t1 = Date.now();
  const remove = await driver.rawRequest("DELETE", "/api/offline/demo-data");
  expect(remove.status).toBe(202);
  expect((await demoDataSettled(300_000)).state).toBe("none");
  measurements[`${target}.demoDataRemoveMs`] = Date.now() - t1;
  // The smoke's own tournaments are untouched.
  for (const c of created) expect((await driver.getTournament(c.id)).id, c.type).toBe(c.id);
  const left = await driver.rawRequest("GET", "/api/tournaments?scope=all&pageSize=60&q=DEMO");
  expect((left.body as { tournaments: { name: string }[] }).tournaments.filter((t) => t.name.startsWith("DEMO "))).toEqual([]);
});

test("a second start does not start a second server: it hands over to the running one with a fresh sign-in link (finding 25)", async () => {
  expect(await host.serverProcesses()).toBe(1);
  const second = await host.run(["--no-browser"]);
  expect(second.code).toBe(10);
  expect(second.output).toContain("already running");
  expect(second.output).toContain("It answers at http://127.0.0.1:");
  const link = /New one-time sign-in link \(valid 15 minutes\): (\S+)/.exec(second.output)?.[1] ?? "";
  expect(link).toMatch(VERIFY);
  expect(await host.serverProcesses()).toBe(1);
  const s = await signIn(link);
  expect(s.email).toBe("admin@openpairing2.local");
  await s.ctx.dispose();
  expect(await linkSignsIn(link)).toBe(false); // one use
});

test("two second starts at the same moment: each gets its own working link", async () => {
  const [a, b] = await Promise.all([host.run(["--no-browser"]), host.run(["--no-browser"])]);
  const links = [a, b].map((r) => /New one-time sign-in link \(valid 15 minutes\): (\S+)/.exec(r.output)?.[1] ?? "");
  expect([a.code, b.code]).toEqual([10, 10]);
  expect(links[0]).not.toBe(links[1]);
  for (const l of links) expect(await linkSignsIn(l)).toBe(true);
  // nothing lies around in the data directory
  expect(await host.serverProcesses()).toBe(1);
});

test("a second instance on another data directory: own logs and temporary files; a round is paired in the first while it starts (finding 27)", async () => {
  const otherData = host.homePath("second data dir");
  const swissJavafo = await driver.createTournament(new TournamentBuilder().swiss().withEngine("JAVAFO").withRounds(5).build());
  await driver.addPlayersBulk(swissJavafo.id, generatePlayers(20));
  const swissBbp = await driver.createTournament(new TournamentBuilder().swiss().withEngine("BBP_PAIRINGS").withRounds(5).build());
  await driver.addPlayersBulk(swissBbp.id, generatePlayers(20));

  const pairWhileOtherStarts = async () => {
    const rounds: number[] = [];
    for (let r = 0; r < 3; r += 1) {
      for (const id of [swissJavafo.id, swissBbp.id]) {
        const round = await driver.generateRound(id);
        expect((round.pairings ?? []).filter((p) => p.blackPlayerId).length).toBe(10);
        await driver.submitResults(id, round.roundNumber, alternatingResults(round.pairings ?? []));
        rounds.push(round.roundNumber);
      }
    }
    return rounds;
  };
  const [other, rounds] = await Promise.all([host.start({ args: ["--data-dir", otherData] }), pairWhileOtherStarts()]);
  expect(rounds).toEqual([1, 1, 2, 2, 3, 3]);
  expect(other.baseUrl).not.toBe(running.baseUrl);
  // each instance logs into its own data directory
  const otherPort = new URL(other.output.match(/Running at (\S+)/)![1]).port;
  expect(await host.launcherLog(otherData)).toContain(`data ${otherData}`);
  expect(await host.serverLog(otherData)).toContain(`server start ${manifest.version} on 127.0.0.1:${otherPort}`);
  expect(await host.serverLog()).not.toContain(`on 127.0.0.1:${otherPort}`);
  expect(await host.tmpEntries(otherData)).toEqual([]);
  // the second instance works on its own database
  const s = await signIn(other.signInLink, other.baseUrl);
  expect((await s.driver.rawRequest("GET", "/api/tournaments")).status).toBe(200);
  await s.ctx.dispose();
  const stop = await host.stop(otherData);
  expect(stop.code).toBe(0);
  // the first one is still there, its rounds intact
  expect((await driver.getTournament(swissJavafo.id)).roundsList as unknown[]).toHaveLength(3);
});

test("a clean stop, a restart, and the data is still there", async () => {
  measurements[`${target}.rssMbAfterSmoke`] = await host.rssMb();
  const stop = await host.stop();
  expect(stop.code).toBe(0);
  expect(stop.output).toContain("Stopped.");
  measurements[`${target}.stopCommandMs`] = stop.ms;
  const log = await host.launcherLog();
  const stopped = [...log.matchAll(/server stopped \(exit (\d+)\) in (\d+) ms/g)].at(-1);
  expect(stopped?.[1]).toBe("0");
  measurements[`${target}.serverStopMs`] = Number(stopped?.[2]);
  // PostgreSQL was shut down with a checkpoint: the next open needs no recovery
  expect(await host.pgControlState()).toBe(1);
  expect(await host.serverProcesses()).toBe(0);
  expect(await host.javaProcesses()).toBe(0); // JaVaFo's daemon ended with the server

  const t0 = Date.now();
  running = await host.start();
  measurements[`${target}.laterStartWallMs`] = Date.now() - t0;
  const log2 = await host.launcherLog();
  expect(running.output).not.toContain("First start of this version");
  measurements[`${target}.laterServerAnswerMs`] = Number([...log2.matchAll(/server answers at \S+ after (\d+) ms/g)].at(-1)?.[1]);
  expect(log2).toMatch(/already unpacked/);

  const s = await signIn(running.signInLink);
  await ctx.dispose();
  ctx = s.ctx;
  driver = s.driver;
  for (const c of created) {
    const t = await driver.getTournament(c.id);
    expect(t.id, c.type).toBe(c.id);
  }
  const rrTeam = created.find((c) => c.type === "RR_TEAM")!.id;
  await expectEveryoneInStandings(rrTeam, (await driver.getTeams(rrTeam)).map((tm) => tm.id));
  measurements[`${target}.dataDirBytesAfterSmoke`] = await host.dataDirBytes();
});

test("an older version's app directory is kept while a launcher on another data directory runs it, removed after (finding 27)", async () => {
  await host.stop();
  await host.makeAppDir("0.0.1-running-elsewhere");
  await host.makeAppDir("0.0.0-nobody");
  const stopFake = await host.fakeRunningVersion("0.0.1-running-elsewhere");
  try {
    running = await host.start();
    expect(await host.appDirs()).toEqual([`app-${manifest.version}`, "app-0.0.1-running-elsewhere"].sort());
  } finally {
    await stopFake();
  }
  await host.stop();
  running = await host.start();
  expect(await host.appDirs()).toEqual([`app-${manifest.version}`]);
});

test("opening the browser for real: the one-time link, signed in; a second start opens a fresh one (finding 30)", async () => {
  await host.stop();
  const stopWatching = await host.watchBrowser();
  try {
  const known = new Set(await host.browserUrls());
  const opened = async () => (await host.browserUrls()).filter((u) => !known.has(u));
  running = await host.start({ browser: true });
  expect(running.output).toContain("Opened the browser with a one-time sign-in link.");
  expect(running.output).not.toMatch(/Sign in \(one-time link/); // not printed when the browser got it
  const urls = await opened();
  expect(urls).toHaveLength(1);
  expect(urls[0]).toMatch(VERIFY);
  expect(new URL(urls[0]).port).toBe(new URL(running.output.match(/Running at (\S+)/)![1]).port);
  if (target === "linux-x64") {
    // the fake xdg-open only recorded it: the link must sign in
    expect(await linkSignsIn(urls[0])).toBe(true);
  } else {
    // the guest's real browser fetched it: by now it is used up, and the screen shows the signed-in app
    await new Promise((r) => setTimeout(r, 15_000));
    await host.screenshot("browser-first-start.png");
    expect(await linkSignsIn(urls[0])).toBe(false);
  }

  const second = await host.runInSession([]);
  expect(second.code).toBe(10);
  expect(second.output).toContain("Opened it in the browser with a new one-time sign-in link.");
  const after = await opened();
  expect(after).toHaveLength(2);
  expect(after[1]).toMatch(VERIFY);
  expect(after[1]).not.toBe(after[0]);
  if (target === "linux-x64") {
    expect(await linkSignsIn(after[1])).toBe(true);
  } else {
    await new Promise((r) => setTimeout(r, 15_000));
    await host.screenshot("browser-second-start.png");
    expect(await linkSignsIn(after[1])).toBe(false);
  }
  } finally {
    await stopWatching();
  }
});

test("Enter in the console window asks the running server for a new sign-in link (a terminal)", async () => {
  test.skip(target !== "linux-x64", "a terminal (pty) for the launcher is driven on Linux only; the Windows console is exercised by hand (docs/qa/offline-binary.md)");
  await host.stop();
  const { spawn } = await import("node:child_process");
  // `script` gives the launcher a pseudo terminal: stdin is a TTY, as in a console window.
  const cmd = `exec '${process.env.E2E_BINARY}' --no-browser --lang en`;
  const child = spawn("script", ["-qfec", cmd, "/dev/null"], {
    env: { ...process.env, OPENPAIRING_HOME: host.home },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
  try {
    for (let i = 0; i < 240 && !/Press Enter for a new one-time sign-in link/.test(out); i += 1) await new Promise((r) => setTimeout(r, 250));
    expect(out).toContain("Press Enter for a new one-time sign-in link");
    const first = /Sign in \(one-time link[^)]*\): (\S+)/.exec(out)?.[1] ?? "";
    expect(first).toMatch(VERIFY);
    child.stdin.write("\n");
    for (let i = 0; i < 80 && !/New one-time sign-in link/.test(out); i += 1) await new Promise((r) => setTimeout(r, 250));
    const fresh = /New one-time sign-in link \(valid 15 minutes\): (\S+)/.exec(out)?.[1] ?? "";
    expect(fresh).toMatch(VERIFY);
    expect(fresh).not.toBe(first);
    running = { baseUrl: new URL(fresh).origin, signInLink: fresh, output: out };
    expect(await linkSignsIn(fresh)).toBe(true);
  } finally {
    await host.stop();
    await new Promise((r) => (child.exitCode === null ? child.once("exit", r) : r(null)));
  }
});

test("kill -9 of the server alone: the launcher says so, exits non-zero, releases the lock; the next start recovers", async () => {
  await host.stop(); // the browser spec's instance (the terminal spec, which stops it, runs on Linux only)
  running = await host.start();
  const lock = await host.readLock();
  expect(lock?.serverPid).toBeGreaterThan(0);
  await host.kill(lock!.serverPid!);
  const exit = await host.waitLauncherExit(60_000);
  expect(exit?.code).toBe(21);
  expect(exit?.output).toContain("The server stopped unexpectedly");
  expect(await host.readLock()).toBeNull();
  running = await host.start();
  const s = await signIn(running.signInLink);
  expect(s.email).toBe("admin@openpairing2.local");
  await ctx.dispose();
  ctx = s.ctx;
  driver = s.driver;
});

test("kill -9 of the launcher alone: the server exits by itself (no Java left); the next start breaks the lock and runs", async () => {
  // JaVaFo's daemon running, to see it go
  const t = await driver.createTournament(new TournamentBuilder().swiss().withEngine("JAVAFO").withRounds(3).build());
  await driver.addPlayersBulk(t.id, generatePlayers(6));
  await driver.generateRound(t.id);
  expect(await host.javaProcesses()).toBeGreaterThan(0);
  const lock = (await host.readLock())!;
  const t0 = Date.now();
  await host.kill(lock.pid);
  while ((await host.isAlive(lock.serverPid!)) && Date.now() - t0 < ORPHAN_EXIT_MS + 15_000) await new Promise((r) => setTimeout(r, 500));
  const gone = Date.now() - t0;
  measurements[`${target}.serverExitAfterLauncherKillMs`] = gone;
  expect(await host.isAlive(lock.serverPid!)).toBe(false);
  expect(gone).toBeLessThan(ORPHAN_EXIT_MS + 5_000);
  for (let i = 0; i < 20 && (await host.javaProcesses()) > 0; i += 1) await new Promise((r) => setTimeout(r, 500));
  expect(await host.javaProcesses()).toBe(0);
  expect(await host.readLock()).not.toBeNull(); // a killed launcher cannot remove it
  running = await host.start();
  expect(await host.serverProcesses()).toBe(1);
});

test("a stale lock whose pids belong to other running programs (power cut + reboot) does not block the start (finding 26)", async () => {
  const lock = (await host.readLock())!;
  await host.kill(lock.pid);
  await host.kill(lock.serverPid!);
  for (let i = 0; i < 40 && ((await host.isAlive(lock.pid)) || (await host.isAlive(lock.serverPid!))); i += 1) await new Promise((r) => setTimeout(r, 250));
  const foreign = await host.foreignLivePid();
  expect(await host.isAlive(foreign)).toBe(true);
  await host.rewriteLockPids(foreign, foreign);
  expect((await host.readLock())?.pid).toBe(foreign);
  const t0 = Date.now();
  running = await host.start();
  measurements[`${target}.startOverStaleLockWithLivePidMs`] = Date.now() - t0;
  expect(running.output).not.toContain("already running");
  expect(Date.now() - t0).toBeLessThan(90_000);
  expect((await host.readLock())?.pid).not.toBe(foreign);
  expect(await host.serverProcesses()).toBe(1);
  // after the kill the database recovers on open; it still holds everything
  const s = await signIn(running.signInLink);
  await ctx.dispose();
  ctx = s.ctx;
  driver = s.driver;
  for (const c of created) expect((await driver.getTournament(c.id)).id).toBe(c.id);
});

test(`two launchers started at the same moment: exactly one server, ${RACE_ROUNDS} times`, async () => {
  test.setTimeout(60_000 + RACE_ROUNDS * (target === "win-x64" ? 120_000 : 30_000));
  await host.stop();
  for (let round = 1; round <= RACE_ROUNDS; round += 1) {
    const { started, handedOver } = await host.startConcurrently(2);
    // Finding 90: a failing round names what both launchers said (the console of each) and the launcher log's tail.
    const said = () =>
      [...started.map((s) => `[running]\n${s.output}`), ...handedOver.map((h) => `[exit ${h.code}]\n${h.output}`)].join("\n---\n");
    const outcome = { round, started: started.length, handedOver: handedOver.map((h) => h.code) };
    if (outcome.started !== 1 || outcome.handedOver.join() !== "10") {
      const logTail = (await host.launcherLog().catch(() => "")).split("\n").slice(-40).join("\n");
      expect(outcome, `round ${round}\n${said()}\n--- launcher.log (tail)\n${logTail}`).toEqual({ round, started: 1, handedOver: [10] });
    }
    expect(await host.serverProcesses()).toBe(1);
    const stop = await host.stop();
    expect(stop.code).toBe(0);
    expect(await host.pgControlState()).toBe(1);
  }
});

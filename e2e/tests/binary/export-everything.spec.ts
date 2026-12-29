/**
 * "Export everything" (docs/plans/offline-single-binary.md, Phase 5 A), the
 * way out of the binary: the REAL binary exports one zip (every tournament's
 * backup JSON, the events, the manifest with the demo flags) — then every
 * tournament file is imported on a HOSTED server through the existing
 * import route, and the hosted copy answers the same standings, rounds and
 * TRF (modulo ids) as the binary's. Run in the sync pass of
 * `./e2e/run.sh --driver binary` (a hosted server on this PC); skipped
 * elsewhere.
 */
import JSZip from "jszip";
import { request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { generateTeams } from "../../data/team-builder";
import { alternatingResults, teamAlternatingResults } from "../../data/result-generators";
import { createUserDirectly } from "../../helpers/db-admin";
import { uniqueEmail } from "../../helpers/unique-id";
import { binaryHost, type BinaryHost, type Started } from "../../helpers/binary";

const HOSTED = process.env.E2E_BINARY_SYNC_HOSTED_URL ?? "";
test.skip(!HOSTED, "needs a hosted server: the sync pass of ./e2e/run.sh --driver binary");
test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

let host: BinaryHost;
let running: Started;
let offlineCtx: APIRequestContext;
let offline: ApiDriver;
let hostedCtx: APIRequestContext;
let hosted: ApiDriver;

test.beforeAll(async () => {
  host = binaryHost();
  if ((await host.serverProcesses()) > 0) await host.stop();
  running = await host.start();
  offlineCtx = await playwrightRequest.newContext({ baseURL: running.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  const res = await offlineCtx.get(running.signInLink, { maxRedirects: 0 });
  offline = new ApiDriver(offlineCtx, running.baseUrl);
  offline.adoptCookies(res.headers()["set-cookie"] ?? "");
  const email = uniqueEmail("binary-export");
  await createUserDirectly({ email, name: "Binary Export Arbiter", password: "Export-e2e-1234", role: "ARBITER" });
  hostedCtx = await playwrightRequest.newContext({ baseURL: HOSTED, extraHTTPHeaders: { Accept: "application/json" } });
  hosted = new ApiDriver(hostedCtx, HOSTED);
  await hosted.login(email, "Export-e2e-1234");
});

test.afterAll(async () => {
  if (host && (await host.serverProcesses()) > 0) await host.stop();
  await offlineCtx?.dispose();
  await hostedCtx?.dispose();
});

/** Standings without ids: rank, name, points and tiebreaks per row. */
async function standingsShape(d: ApiDriver, tid: string): Promise<string> {
  const rows = await d.getStandings(tid);
  expect(rows.length).toBeGreaterThan(0);
  return JSON.stringify(rows.map((x) => [x.rank, x.name, x.score, x.tiebreaks]));
}

test("export everything from the binary → import every tournament on the hosted site: the same tournaments", async () => {
  const swiss = await offline.createTournament(new TournamentBuilder().swiss().withName("P5 export Swiss").withRounds(3).build());
  await offline.addPlayersBulk(swiss.id, generatePlayers(8));
  for (let n = 1; n <= 2; n += 1) {
    const round = await offline.generateRound(swiss.id);
    await offline.submitResults(swiss.id, round.roundNumber, alternatingResults(round.pairings ?? []));
  }
  const team = await offline.createTournament(new TournamentBuilder().swissTeam(3).withName("P5 export team").withRounds(3).build());
  await offline.addPlayersBulk(team.id, generatePlayers(12));
  const players = await offline.getPlayers(team.id);
  for (const s of generateTeams(4, 3, players)) {
    const tm = await offline.createTeam(team.id, { name: s.name, shortName: s.shortName });
    await offline.assignMembers(team.id, tm.id, s.memberAssignments);
  }
  const tr = await offline.generateRound(team.id);
  await offline.submitBoardResults(team.id, tr.roundNumber, teamAlternatingResults(tr.teamPairings ?? []).map((r) => ({ ...r, result: "WHITE_WIN" as const })));

  const res = await offlineCtx.get("/api/offline/local/export-everything", { headers: { cookie: offline.cookieHeader() } });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/zip");
  const zip = await JSZip.loadAsync(await res.body(), { checkCRC32: true });
  const manifest = JSON.parse(await zip.file("manifest.json")!.async("string")) as { kind: string; tournaments: { file: string; id: string; name: string; demo: boolean }[] };
  expect(manifest.kind).toBe("openpairing-export-everything");
  expect(zip.file("events.json")).toBeTruthy();
  const offlineTournaments = (await offline.rawRequest("GET", "/api/tournaments?scope=all&pageSize=60")).body as { total: number };
  expect(manifest.tournaments.length).toBe(offlineTournaments.total);

  for (const source of [swiss, team]) {
    const entry = manifest.tournaments.find((t) => t.id === source.id)!;
    expect(entry.demo).toBe(false);
    const backup = JSON.parse(await zip.file(entry.file)!.async("string")) as Record<string, unknown>;
    const imported = await hosted.importBackup(backup);
    expect(imported.id).toBeTruthy();
    expect(await standingsShape(hosted, imported.id)).toBe(await standingsShape(offline, source.id));
    const rounds = async (d: ApiDriver, id: string) => ((await d.getTournament(id)).roundsList as { roundNumber: number; status: string }[]).map((r) => `${r.roundNumber}:${r.status}`);
    expect(await rounds(hosted, imported.id)).toEqual(await rounds(offline, source.id));
    if (source === swiss) {
      const trf = (s: string) => s.split("\n").filter((l) => /^001 /.test(l)).join("\n");
      expect(trf(await hosted.exportTrf(imported.id))).toBe(trf(await offline.exportTrf(source.id)));
    }
  }
});

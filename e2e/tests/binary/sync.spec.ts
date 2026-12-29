/**
 * The REAL offline binary synced with a hosted server on this PC
 * (docs/plans/offline-single-binary.md, Phase 3b, E). Run by
 * `./e2e/run.sh --driver binary` (Linux) as a second Playwright pass after the
 * no-network specs: e2e/binary/run-binary.sh starts a throwaway PostgreSQL and
 * a hosted server on the host's loopback (e2e/sync/hosted-server.sh) and runs
 * this file WITHOUT the network namespace (the binary must reach the host's
 * loopback; the no-network specs keep theirs) on a fresh home.
 *
 * Skipped without `E2E_BINARY_SYNC_HOSTED_URL` (the no-network pass). On the
 * Windows VM (`--target win-x64`, finding 76) the guest reaches the host only at
 * 10.0.2.2, which is not loopback, so the sync client wants https: run-binary.sh
 * puts a TLS front with a throwaway test CA before the hosted server
 * (e2e/binary/tls-front.mjs) and the binary trusts it through
 * NODE_EXTRA_CA_CERTS; `E2E_BINARY_SYNC_CONNECT_URL` is that address.
 *
 * Over HTTP (no browser): connect with a token, take a tournament offline,
 * play two rounds in the binary, upload, check in; the hosted server shows them.
 */
import { request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { createUserDirectly } from "../../helpers/db-admin";
import { mintApiToken } from "../../helpers/api-token";
import { uniqueEmail, uniqueId } from "../../helpers/unique-id";
import { binaryHost, type BinaryHost, type Started } from "../../helpers/binary";

const HOSTED = process.env.E2E_BINARY_SYNC_HOSTED_URL ?? "";
/** The address the BINARY connects to: the same server; on the Windows VM its TLS front at https://10.0.2.2 (finding 76). */
const CONNECT = process.env.E2E_BINARY_SYNC_CONNECT_URL ?? HOSTED;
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
  running = await host.start();
  offlineCtx = await playwrightRequest.newContext({ baseURL: running.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  const res = await offlineCtx.get(running.signInLink, { maxRedirects: 0 });
  expect([302, 303, 307]).toContain(res.status());
  offline = new ApiDriver(offlineCtx, running.baseUrl);
  offline.adoptCookies(res.headers()["set-cookie"] ?? "");

  const email = uniqueEmail("binary-sync");
  await createUserDirectly({ email, name: "Binary Sync Arbiter", password: "Sync-e2e-1234", role: "ARBITER" });
  hostedCtx = await playwrightRequest.newContext({ baseURL: HOSTED, extraHTTPHeaders: { Accept: "application/json" } });
  hosted = new ApiDriver(hostedCtx, HOSTED);
  await hosted.login(email, "Sync-e2e-1234");
});

test.afterAll(async () => {
  if (host && (await host.serverProcesses()) > 0) await host.stop();
  await offlineCtx?.dispose();
  await hostedCtx?.dispose();
});

async function action(body: { action: string; kind: "tournament" | "event"; id: string }) {
  const res = await offline.rawRequest("POST", "/api/offline/local/sync", body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

test("the binary takes a hosted tournament offline, plays, uploads and checks it in", async () => {
  const token = (await mintApiToken(hosted, { name: "binary", scope: "READ_WRITE" })).token;
  const connected = await offline.rawRequest("PUT", "/api/offline/local/connection", { baseUrl: CONNECT, token });
  expect(connected.status, JSON.stringify(connected.body)).toBe(200);
  expect(connected.body).toMatchObject({ connection: { account: { name: "Binary Sync Arbiter" } }, compatible: true });

  const t = await hosted.createTournament(new TournamentBuilder().swiss().withName(`Binary Sync ${uniqueId()}`).withRounds(5).build());
  await hosted.addPlayersBulk(t.id, generatePlayers(8));
  await action({ action: "takeOffline", kind: "tournament", id: t.id });
  expect((await hosted.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(409);

  for (let n = 1; n <= 2; n++) {
    const round = await offline.generateRound(t.id);
    await offline.submitResults(t.id, round.roundNumber, alternatingResults(round.pairings ?? []));
  }
  await action({ action: "push", kind: "tournament", id: t.id });
  await action({ action: "checkin", kind: "tournament", id: t.id });

  const online = await hosted.getStandings(t.id);
  const local = await offline.getStandings(t.id);
  const key = (rows: { name?: string; points?: number }[]) => rows.map((r) => `${r.name}:${r.points}`).join("|");
  expect(key(online)).toBe(key(local));
  expect((await hosted.rawRequest("POST", `/api/tournaments/${t.id}/rounds`)).status).toBe(201);
});

test("Phase 5 B: the binary's server killed during an upload — after the restart the upload runs again and both sides agree", async () => {
  const t = await hosted.createTournament(new TournamentBuilder().swiss().withName(`Binary Sync kill ${uniqueId()}`).withRounds(6).build());
  await hosted.addPlayersBulk(t.id, generatePlayers(30));
  await action({ action: "takeOffline", kind: "tournament", id: t.id });
  const delays = host.target === "win-x64" ? [0, 150, 600] : [0, 40, 150, 500];
  const cut: boolean[] = [];
  for (const [i, delay] of delays.entries()) {
    const round = await offline.generateRound(t.id);
    await offline.submitResults(t.id, round.roundNumber, alternatingResults(round.pairings ?? []));
    const lock = await host.readLock();
    const fired = await host.armKill(lock!.serverPid!, delay);
    const pending = offline.rawRequest("POST", "/api/offline/local/sync", { action: "push", kind: "tournament", id: t.id }).then(
      (r) => r.status,
      () => -1,
    );
    await fired();
    cut.push((await pending) !== 200);
    expect((await host.waitLauncherExit(60_000))?.code).toBe(21);
    running = await host.start();
    const res = await offlineCtx.get(running.signInLink, { maxRedirects: 0 });
    offline = new ApiDriver(offlineCtx, running.baseUrl);
    offline.adoptCookies(res.headers()["set-cookie"] ?? "");
    // The upload again: idempotent whether the cut one reached the server or not.
    await action({ action: "push", kind: "tournament", id: t.id });
    const online = (await hosted.rawRequest("GET", `/api/tournaments/${t.id}`)).body as { roundsList?: { roundNumber: number; status: string }[] };
    expect((online.roundsList ?? []).map((r) => `${r.roundNumber}:${r.status}`)).toEqual(
      Array.from({ length: i + 1 }, (_, k) => `${k + 1}:COMPLETED`),
    );
  }
  test.info().annotations.push({ type: "push-kill", description: `cut ${cut.filter(Boolean).length} of ${cut.length} uploads` });
  await action({ action: "checkin", kind: "tournament", id: t.id });
  const key = (rows: { name?: string; score?: number }[]) => rows.map((r) => `${r.name}:${r.score}`).join("|");
  expect(key(await hosted.getStandings(t.id))).toBe(key(await offline.getStandings(t.id)));
});

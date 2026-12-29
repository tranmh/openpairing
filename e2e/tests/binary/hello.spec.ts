/**
 * The REAL binary's daily hello (docs/plans/offline-single-binary.md, Phase
 * 3c), in the sync pass of `./e2e/run.sh --driver binary` (network not cut;
 * a hosted server and its throwaway PostgreSQL on this PC). Nothing here
 * reaches anything but this PC: every server the binary is pointed at is
 * started by the run or by this spec.
 *
 * 1. `--no-hello`, pointed at a local server that counts connections and
 *    never answers: not one connection in 20 s (the first check is at 10 s).
 * 2. hello on, the same black-holed server: the start takes no longer than
 *    with the hello off (the hello is scheduled, not awaited), exactly one
 *    connection, and no second one after its 5 s limit (back-off persisted).
 * 3. hello on, pointed at the hosted server: switched on again on the page
 *    (which clears the back-off and says hello at once), the hosted
 *    database has the installation (version, system); a restart sends no
 *    second hello the same day (its `lastSeenAt` does not move).
 *
 * On the Windows VM the guest reaches this PC at 10.0.2.2, not loopback, so
 * the hello goes over https: the black hole is a plain TCP listener (the TLS
 * handshake never completes — the same "accepts, never answers" case), the
 * hosted server is reached through the run's TLS front.
 */
import { createServer, type Server, type Socket } from "node:net";
import { request as playwrightRequest, test, expect } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { offlineHellosSinceDirect } from "../../helpers/db-admin";
import { binaryHost, measurements, saveMeasurements, type BinaryHost } from "../../helpers/binary";

const HOSTED = process.env.E2E_BINARY_SYNC_HOSTED_URL ?? "";
const CONNECT = process.env.E2E_BINARY_SYNC_CONNECT_URL ?? HOSTED;
const WINDOWS = process.env.E2E_BINARY_TARGET === "win-x64";
test.skip(!HOSTED, "needs the sync pass of ./e2e/run.sh --driver binary (a hosted server on this PC)");
test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

/** Accepts TCP connections, counts them, never answers. */
class BlackHole {
  server: Server = createServer((s) => {
    this.sockets.push(s);
    s.on("error", () => undefined);
  });
  sockets: Socket[] = [];
  port = 0;
  listen = () => new Promise<void>((r) => this.server.listen(0, "127.0.0.1", () => ((this.port = (this.server.address() as { port: number }).port), r())));
  close = () => new Promise<void>((r) => (this.sockets.forEach((s) => s.destroy()), this.server.close(() => r())));
  /** The address the binary uses. */
  get url() {
    return WINDOWS ? `https://10.0.2.2:${this.port}` : `http://127.0.0.1:${this.port}`;
  }
}

let host: BinaryHost;
const hole = new BlackHole();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const target = () => host.target;

test.beforeAll(async () => {
  host = binaryHost();
  await hole.listen();
});
test.afterAll(async () => {
  if (host && (await host.serverProcesses()) > 0) await host.stop();
  await hole.close();
  saveMeasurements();
});

test("--no-hello: not one connection", async () => {
  // A first start of a fresh home unpacks the app: start once, so the baseline below is a warm start like the next.
  await host.start({ args: ["--no-hello"], env: { OPENPAIRING_HELLO: "", OPENPAIRING_SERVER_URL: hole.url } });
  await host.stop();
  const t0 = Date.now();
  await host.start({ args: ["--no-hello"], env: { OPENPAIRING_HELLO: "", OPENPAIRING_SERVER_URL: hole.url } });
  measurements[`${target()}.startMsHelloOff`] = Date.now() - t0;
  await sleep(20_000);
  expect(hole.sockets.length).toBe(0);
  await host.stop();
});

test("hello on, a black-holed server: the start is not delayed, one connection, no retry storm", async () => {
  const t0 = Date.now();
  await host.start({ env: { OPENPAIRING_HELLO: "", OPENPAIRING_SERVER_URL: hole.url } });
  const ms = Date.now() - t0;
  measurements[`${target()}.startMsHelloBlackHoled`] = ms;
  const baseline = measurements[`${target()}.startMsHelloOff`] as number;
  // The hello is scheduled 10 s after the start, never awaited: the start's own variance only.
  expect(ms).toBeLessThan(baseline + 5_000);
  await expect.poll(() => hole.sockets.length, { timeout: 30_000, intervals: [1_000] }).toBe(1);
  await sleep(10_000); // past the 5 s limit of that hello
  expect(hole.sockets.length).toBe(1);
  await host.stop();
});

test("hello on, the hosted server: stored once (installation, version, system); a restart says nothing more today", async () => {
  const since = new Date(Date.now() - 1_000);
  const running = await host.start({ env: { OPENPAIRING_HELLO: "", OPENPAIRING_SERVER_URL: CONNECT } });
  const ctx = await playwrightRequest.newContext({ baseURL: running.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  try {
    const res = await ctx.get(running.signInLink, { maxRedirects: 0 });
    const local = new ApiDriver(ctx, running.baseUrl);
    local.adoptCookies(res.headers()["set-cookie"] ?? "");
    // The black hole above left a back-off of an hour; switching on (again) on the page clears it and says hello now.
    const t0 = Date.now();
    const put = await local.rawRequest("PUT", "/api/offline/local/hello", { enabled: true });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(Date.now() - t0, "the switch answers without waiting for the hello").toBeLessThan(3_000);
    await expect.poll(async () => (await offlineHellosSinceDirect(since)).length, { timeout: 30_000, intervals: [500] }).toBe(1);
    measurements[`${target()}.helloStoredAfterMs`] = Date.now() - t0;
    const [row] = await offlineHellosSinceDirect(since);
    expect(row).toMatchObject({ helloCount: 1, os: target() });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    const got = await local.rawRequest("GET", "/api/offline/local/hello");
    expect((got.body as { hello: { lastSuccessAt: string | null } }).hello.lastSuccessAt).not.toBeNull();

    await host.stop();
    await host.start({ env: { OPENPAIRING_HELLO: "", OPENPAIRING_SERVER_URL: CONNECT } });
    await sleep(20_000);
    const [again] = await offlineHellosSinceDirect(since);
    expect(new Date(again.lastSeenAt).getTime(), "no second hello the same day").toBe(new Date(row.lastSeenAt).getTime());
  } finally {
    await ctx.dispose();
    await host.stop();
  }
});

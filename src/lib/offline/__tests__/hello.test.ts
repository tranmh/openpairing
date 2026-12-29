/**
 * The daily hello of the offline app (Phase 3c) against real local HTTP
 * servers that count their connections: off → not one connection; on → one
 * hello with exactly the four fields; not again within the day; a failure
 * backs off (stored before the request); a server that accepts the
 * connection and never answers costs at most the time limit, and the start
 * schedules the hello without waiting for it.
 */
import { createServer, type Server } from "node:http";
import { createServer as createNetServer, type Server as NetServer, type Socket } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  HELLO_BACKOFF_MS,
  HELLO_INTERVAL_MS,
  helloIfDue,
  helloServer,
  helloView,
  isNewerVersion,
  readHelloState,
  safeDownloadUrl,
  startHello,
  stopHello,
  updateHelloState,
  HELLO_DEFAULTS,
} from "../hello";

const INSTALLATION = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d";

/** The local database's AppSetting rows, in memory. */
function memoryClient() {
  const rows = new Map<string, string>();
  return {
    rows,
    appSetting: {
      findUnique: async ({ where }: { where: { key: string } }) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key)!, updatedAt: new Date() } : null),
      upsert: async ({ where, create, update }: { where: { key: string }; create: { value: string }; update: { value: string } }) => {
        rows.set(where.key, rows.has(where.key) ? update.value : create.value);
        return { key: where.key, value: rows.get(where.key)!, updatedAt: new Date() };
      },
    },
  } as never as Parameters<typeof readHelloState>[0] & { rows: Map<string, string> };
}

/** A stand-in for openpairing.org on loopback: counts connections, records the hellos. */
class StandIn {
  server: Server;
  connections = 0;
  hellos: unknown[] = [];
  status = 200;
  port = 0;
  constructor() {
    this.server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.url === "/api/offline/hello" && req.method === "POST") this.hellos.push(JSON.parse(body));
        res.writeHead(this.status, { "content-type": "application/json" }).end(JSON.stringify({ latestVersion: "9.9.9-abc1234", downloadUrl: "/download" }));
      });
    });
    this.server.on("connection", () => this.connections++);
  }
  listen = () => new Promise<void>((r) => this.server.listen(0, "127.0.0.1", () => ((this.port = (this.server.address() as { port: number }).port), r())));
  close = () => new Promise<void>((r) => (this.server.closeAllConnections(), this.server.close(() => r())));
  get url() {
    return `http://127.0.0.1:${this.port}`;
  }
}

/** Accepts the TCP connection and never answers. */
class BlackHole {
  server: NetServer;
  sockets: Socket[] = [];
  port = 0;
  constructor() {
    this.server = createNetServer((s) => {
      this.sockets.push(s);
      s.on("error", () => undefined);
    });
  }
  listen = () => new Promise<void>((r) => this.server.listen(0, "127.0.0.1", () => ((this.port = (this.server.address() as { port: number }).port), r())));
  close = () => new Promise<void>((r) => (this.sockets.forEach((s) => s.destroy()), this.server.close(() => r())));
}

const standIn = new StandIn();
const hole = new BlackHole();
beforeAll(async () => {
  await standIn.listen();
  await hole.listen();
});
afterAll(async () => {
  await standIn.close();
  await hole.close();
});
afterEach(() => {
  stopHello();
  standIn.connections = 0;
  standIn.hellos = [];
  standIn.status = 200;
  vi.useRealTimers();
});

const env = (url: string, extra: Record<string, string> = {}) => ({ VITEST: "true", OPENPAIRING_SERVER_URL: url, OPENPAIRING_VERSION: "0.3.0-aaaaaaa", ...extra });

describe("helloServer: never the production server in a test run", () => {
  it("the test run's own environment resolves to no server at all", () => {
    expect(process.env.OPENPAIRING_HELLO).toBe("off");
    expect(helloServer(process.env, null)).toBeNull();
  });
  it("in a test run, the build's default (openpairing.org) and any other remote server resolve to null", () => {
    expect(helloServer({ VITEST: "true" }, null)).toBeNull();
    expect(helloServer({ NODE_ENV: "test" }, "https://openpairing.org")).toBeNull();
    expect(helloServer({ OPENPAIRING_TEST_RUN: "1", OPENPAIRING_SERVER_URL: "https://example.org" }, null)).toBeNull();
    expect(helloServer({ VITEST: "true", OPENPAIRING_SERVER_URL: "http://127.0.0.1:9" }, null)).toBe("http://127.0.0.1:9");
  });
  it("outside a test run: connected server, else the variable, else the build's default; off by the variable", () => {
    expect(helloServer({}, null)).toBe("https://openpairing.org");
    expect(helloServer({ OPENPAIRING_SERVER_URL: "https://club.example" }, null)).toBe("https://club.example");
    expect(helloServer({ OPENPAIRING_SERVER_URL: "https://club.example" }, "https://other.example")).toBe("https://other.example");
    expect(helloServer({ OPENPAIRING_SERVER_URL: "http://club.example" }, null)).toBeNull(); // plain http only on loopback
    for (const off of ["off", "0", "false", "NO"]) expect(helloServer({ OPENPAIRING_HELLO: off }, null)).toBeNull();
  });
});

describe("safeDownloadUrl", () => {
  it("resolves against the server, http(s) only", () => {
    expect(safeDownloadUrl("/download", "https://club.example")).toBe("https://club.example/download");
    expect(safeDownloadUrl("https://other.example/x", "https://club.example")).toBe("https://other.example/x");
    expect(safeDownloadUrl("javascript:alert(1)", "https://club.example")).toBeNull();
    expect(safeDownloadUrl("data:text/html,x", "https://club.example")).toBeNull();
    expect(safeDownloadUrl(null, "https://club.example")).toBeNull();
  });
});

describe("isNewerVersion", () => {
  it.each([
    ["0.3.1-abc", "0.3.0-def", true],
    ["0.10.0-abc", "0.9.9-def", true],
    ["0.3.0-abc", "0.3.1-def", false],
    ["0.3.0-def", "0.3.0-abc", true], // same core, another build: the server's current one
    ["0.3.0-abc", "0.3.0-abc", false],
    ["0.3.0-abc", "dev", false],
    [null, "0.3.0", false],
    ["garbage", "0.3.0", false],
  ])("%s over %s → %s", (latest, current, expected) => {
    expect(isNewerVersion(latest, current)).toBe(expected);
  });
});

describe("helloIfDue against a local stand-in", () => {
  it("switched off on the page: not one connection", async () => {
    const client = memoryClient();
    await updateHelloState(client, { enabled: false });
    expect(await helloIfDue({ client, env: env(standIn.url), connectedUrl: async () => null, installationId: () => INSTALLATION })).toBe("off");
    expect(standIn.connections).toBe(0);
  });

  it("switched off by the launcher (OPENPAIRING_HELLO=off): not one connection, and nothing scheduled", async () => {
    const client = memoryClient();
    expect(await helloIfDue({ client, env: env(standIn.url, { OPENPAIRING_HELLO: "off" }), connectedUrl: async () => null })).toBe("off");
    vi.useFakeTimers();
    startHello(async () => ({ client, env: env(standIn.url, { OPENPAIRING_HELLO: "off" }), connectedUrl: async () => null }), env(standIn.url, { OPENPAIRING_HELLO: "off" }));
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    vi.useRealTimers();
    expect(standIn.connections).toBe(0);
  });

  it("on: one hello with exactly installation, version, system, language; the answer's release is kept; not again the same day", async () => {
    const client = memoryClient();
    const now = new Date("2026-12-17T10:00:00Z");
    const deps = { client, env: env(standIn.url, { LANG: "fr_FR.UTF-8" }), connectedUrl: async () => null, installationId: () => INSTALLATION, now: () => now };
    expect(await helloIfDue(deps)).toBe("sent");
    expect(standIn.hellos).toEqual([{ installationId: INSTALLATION, appVersion: "0.3.0-aaaaaaa", os: expect.stringMatching(/^(linux|win)-x64$/), locale: "fr" }]);
    const state = await readHelloState(client);
    expect(state).toMatchObject({ failures: 0, latestVersion: "9.9.9-abc1234", downloadUrl: `${standIn.url}/download`, lastSuccessAt: now.toISOString() });
    expect(Date.parse(state.nextAttemptAt!)).toBe(now.getTime() + HELLO_INTERVAL_MS);
    expect(helloView(state, deps.env).update).toEqual({ version: "9.9.9-abc1234", downloadUrl: `${standIn.url}/download` });

    expect(await helloIfDue({ ...deps, now: () => new Date(now.getTime() + 23 * 60 * 60_000) })).toBe("not-due");
    expect(standIn.hellos).toHaveLength(1);
    expect(await helloIfDue({ ...deps, now: () => new Date(now.getTime() + HELLO_INTERVAL_MS + 1) })).toBe("sent");
    expect(standIn.hellos).toHaveLength(2);
  });

  it("the connected server wins over the default", async () => {
    const client = memoryClient();
    expect(await helloIfDue({ client, env: env("http://127.0.0.1:1"), connectedUrl: async () => standIn.url, installationId: () => INSTALLATION })).toBe("sent");
    expect(standIn.hellos).toHaveLength(1);
  });

  it("a refusing server: failed, back-off stored (1 h, then 2 h), no retry in between", async () => {
    const client = memoryClient();
    standIn.status = 503;
    const now = new Date("2026-12-17T10:00:00Z");
    const deps = { client, env: env(standIn.url), connectedUrl: async () => null, installationId: () => INSTALLATION, now: () => now };
    expect(await helloIfDue(deps)).toBe("failed");
    let state = await readHelloState(client);
    expect(state.failures).toBe(1);
    expect(Date.parse(state.nextAttemptAt!)).toBe(now.getTime() + HELLO_BACKOFF_MS);
    expect(await helloIfDue({ ...deps, now: () => new Date(now.getTime() + HELLO_BACKOFF_MS - 1) })).toBe("not-due");
    const later = new Date(now.getTime() + HELLO_BACKOFF_MS);
    expect(await helloIfDue({ ...deps, now: () => later })).toBe("failed");
    state = await readHelloState(client);
    expect(Date.parse(state.nextAttemptAt!)).toBe(later.getTime() + 2 * HELLO_BACKOFF_MS);
    expect(standIn.hellos).toHaveLength(2);
  });

  it("a redirect is not followed (counts as a failure)", async () => {
    const client = memoryClient();
    const post = async () => ({ status: 302, text: "" });
    expect(await helloIfDue({ client, env: env(standIn.url), connectedUrl: async () => null, installationId: () => INSTALLATION, post })).toBe("failed");
  });

  it("a server that accepts the connection and never answers: given up after the time limit, back-off stored", async () => {
    const client = memoryClient();
    const t0 = Date.now();
    const outcome = await helloIfDue({ client, env: env(`http://127.0.0.1:${hole.port}`), connectedUrl: async () => null, installationId: () => INSTALLATION, timeoutMs: 300 });
    const ms = Date.now() - t0;
    expect(outcome).toBe("failed");
    expect(ms).toBeLessThan(2_000);
    // Exactly one connection, also after the abort (fetch / undici opened a second, empty one there).
    await new Promise((r) => setTimeout(r, 500));
    expect(hole.sockets.length).toBe(1);
    expect((await readHelloState(client)).failures).toBe(1);
  });

  it("startHello returns at once and does not wait for the hello (black-holed server)", async () => {
    const client = memoryClient();
    const t0 = performance.now();
    startHello(async () => ({ client, env: env(`http://127.0.0.1:${hole.port}`), connectedUrl: async () => null }), env(`http://127.0.0.1:${hole.port}`));
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it("the update hint is dismissed per version", () => {
    const state = { ...HELLO_DEFAULTS, latestVersion: "0.4.0-x", dismissedVersion: "0.4.0-x" };
    expect(helloView(state, { OPENPAIRING_VERSION: "0.3.0-y" }).update).toBeNull();
    expect(helloView({ ...state, latestVersion: "0.5.0-z" }, { OPENPAIRING_VERSION: "0.3.0-y" }).update).toEqual({ version: "0.5.0-z", downloadUrl: null });
  });
});

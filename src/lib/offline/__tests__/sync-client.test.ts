/**
 * The binary's HTTP client to openpairing.org (src/lib/offline/sync-client.ts,
 * Phase 3b, A.2): URL rules, headers, retries with the same push id,
 * redirects, size caps, gzip, answer validation, error mapping — against a
 * fake fetch (no network).
 */
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  describeSyncError,
  GZIP_MIN_BYTES,
  normalizeServerUrl,
  SMALL_ANSWER_MAX_BYTES,
  SyncClient,
  SyncClientError,
} from "../sync-client";

const INFO = { installationId: "0b8f1f8e-4a52-4c1e-9d55-6f6d2a1e0c11", appVersion: "1.2.3", os: "linux-x64" as const };
const TOKEN = "opk_secretsecretsecret";
const VERSIONS = { backupVersion: "5", migrationHead: "20260101000000_x" };
const ID = "c" + "a".repeat(24);

type Call = { url: string; init: RequestInit };

function fakeFetch(answers: (Response | Error | ((call: Call) => Response))[]) {
  const calls: Call[] = [];
  const impl = vi.fn(async (url: URL | string, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    const next = answers.shift();
    if (!next) throw new Error("no more answers");
    if (next instanceof Error) throw next;
    return typeof next === "function" ? next(call) : next;
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const client = (answers: Parameters<typeof fakeFetch>[0], baseUrl = "https://openpairing.example") => {
  const f = fakeFetch(answers);
  const sleeps: number[] = [];
  const c = new SyncClient({ baseUrl, token: TOKEN, info: INFO, fetchImpl: f.impl, sleepImpl: async (ms) => void sleeps.push(ms) });
  return { c, calls: f.calls, sleeps };
};

const serverInfo = {
  account: { id: "u1", name: "Arbiter", email: "a@example.org", role: "ARBITER" },
  canManageTournaments: true,
  serverVersion: VERSIONS,
  release: null,
  checkouts: [],
};

const pushAnswer = { syncRevision: 4, checkedIn: false, registrations: [], teamRegistrations: [] };

describe("normalizeServerUrl", () => {
  it.each([
    ["https://openpairing.org/", "https://openpairing.org"],
    ["  https://example.org/base//  ", "https://example.org/base"],
    ["http://localhost:3610", "http://localhost:3610"],
    ["http://127.0.0.1:3610/", "http://127.0.0.1:3610"],
    ["http://[::1]:3610", "http://[::1]:3610"],
  ])("%s → %s", (input, out) => expect(normalizeServerUrl(input)).toBe(out));

  it.each(["http://openpairing.org", "http://192.168.1.5:3000", "ftp://x.org", "https://u:p@x.org", "https://x.org/?a=1", "https://x.org/#f", "not a url", "file:///etc/passwd"])(
    "refuses %s",
    (input) => {
      expect(() => normalizeServerUrl(input)).toThrow(SyncClientError);
    },
  );
});

describe("SyncClient requests", () => {
  it("sends the token, the installation and the versions; validates the answer", async () => {
    const { c, calls } = client([json(serverInfo)]);
    const info = await c.serverInfo();
    expect(info.account.name).toBe("Arbiter");
    const h = calls[0].init.headers as Record<string, string>;
    expect(calls[0].url).toBe("https://openpairing.example/api/offline/server");
    expect(h.authorization).toBe(`Bearer ${TOKEN}`);
    expect(h["x-openpairing-installation"]).toBe(INFO.installationId);
    expect(h["x-openpairing-app-version"]).toBe("1.2.3");
    expect(h["x-openpairing-os"]).toBe("linux-x64");
    expect(calls[0].init.redirect).toBe("manual");
  });

  it("every body carries client { versions, appVersion, installationId, os }", async () => {
    const { c, calls } = client([json(pushAnswer)]);
    await c.push(ID, { payload: { a: 1 }, baseRevision: 3, pushId: "p1", versions: VERSIONS, checkin: false });
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.client).toEqual({ ...VERSIONS, appVersion: "1.2.3", installationId: INFO.installationId, os: "linux-x64" });
    expect(body.pushId).toBe("p1");
    expect(calls[0].url).toBe(`https://openpairing.example/api/tournaments/${ID}/offline/push`);
  });

  it("check-in goes to /checkin", async () => {
    const { c, calls } = client([json({ ...pushAnswer, checkedIn: true })]);
    await c.push(ID, { payload: {}, baseRevision: 3, pushId: "p1", versions: VERSIONS, checkin: true });
    expect(calls[0].url).toMatch(/\/offline\/checkin$/);
  });

  it("gzips a large body and says so", async () => {
    const { c, calls } = client([json(pushAnswer)]);
    const payload = { rows: "x".repeat(GZIP_MIN_BYTES) };
    await c.push(ID, { payload, baseRevision: 1, pushId: "p", versions: VERSIONS, checkin: false });
    const h = calls[0].init.headers as Record<string, string>;
    expect(h["content-encoding"]).toBe("gzip");
    const sent = JSON.parse(gunzipSync(calls[0].init.body as Buffer).toString("utf8"));
    expect(sent.payload).toEqual(payload);
  });

  it("does not gzip a small body", async () => {
    const { c, calls } = client([json(pushAnswer)]);
    await c.push(ID, { payload: {}, baseRevision: 1, pushId: "p", versions: VERSIONS, checkin: false });
    expect((calls[0].init.headers as Record<string, string>)["content-encoding"]).toBeUndefined();
  });

  it("retries an idempotent push on a network error and a 503 with the SAME push id", async () => {
    const { c, calls, sleeps } = client([new TypeError("fetch failed"), json({ error: "busy" }, 503), json(pushAnswer)]);
    const a = await c.push(ID, { payload: {}, baseRevision: 1, pushId: "same", versions: VERSIONS, checkin: false });
    expect(a.syncRevision).toBe(4);
    expect(calls.map((x) => JSON.parse(String(x.init.body)).pushId)).toEqual(["same", "same", "same"]);
    expect(sleeps).toEqual([500, 1500]);
  });

  it("does not retry a refusal with a code, nor a non-idempotent checkout", async () => {
    const r1 = client([json({ error: "x", code: "SYNC_REVISION_MISMATCH" }, 409)]);
    await expect(r1.c.push(ID, { payload: {}, baseRevision: 1, pushId: "p", versions: VERSIONS, checkin: false })).rejects.toMatchObject({ kind: "http", code: "SYNC_REVISION_MISMATCH" });
    expect(r1.calls).toHaveLength(1);
    const r2 = client([new TypeError("fetch failed")]);
    await expect(r2.c.checkout("tournament", ID, "laptop", VERSIONS)).rejects.toMatchObject({ kind: "network" });
    expect(r2.calls).toHaveLength(1);
  });

  it("gives up after the last retry", async () => {
    const { c, calls } = client([json({}, 502), json({}, 502), json({}, 502), json({}, 502)]);
    await expect(c.serverInfo()).rejects.toMatchObject({ kind: "http", status: 502 });
    expect(calls).toHaveLength(4);
  });

  it("follows a same-origin redirect of a GET, refuses another origin", async () => {
    const same = client([new Response(null, { status: 302, headers: { location: "/api/offline/server2" } }), json(serverInfo)]);
    await same.c.serverInfo();
    expect(same.calls[1].url).toBe("https://openpairing.example/api/offline/server2");
    const other = client([new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } })]);
    await expect(other.c.serverInfo()).rejects.toMatchObject({ kind: "redirect" });
    expect(other.calls).toHaveLength(1);
  });

  it("refuses a 302 of a POST (the body would be dropped)", async () => {
    const { c } = client([new Response(null, { status: 302, headers: { location: "/elsewhere" } })]);
    await expect(c.checkout("tournament", ID, "laptop", VERSIONS)).rejects.toMatchObject({ kind: "redirect" });
  });

  it("caps the answer size (declared and streamed)", async () => {
    const big = "x".repeat(SMALL_ANSWER_MAX_BYTES + 10);
    const declared = client([new Response(big, { status: 200, headers: { "content-length": String(big.length) } })]);
    await expect(declared.c.ratingLists()).rejects.toMatchObject({ kind: "too-large" });
    const streamed = client([new Response(new Blob([big]).stream(), { status: 200 })]);
    await expect(streamed.c.ratingLists()).rejects.toMatchObject({ kind: "too-large" });
  });

  it("refuses an answer of the wrong shape or not JSON", async () => {
    const wrong = client([json({ account: "me" })]);
    await expect(wrong.c.serverInfo()).rejects.toMatchObject({ kind: "invalid-response" });
    const html = client([new Response("<html>login</html>", { status: 200 })]);
    await expect(html.c.serverInfo()).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("a timeout aborts the request", async () => {
    vi.useFakeTimers();
    try {
      const impl = vi.fn((_url: URL | string, init?: RequestInit) => new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
      const c = new SyncClient({ baseUrl: "https://x.example", token: TOKEN, info: INFO, fetchImpl: impl as unknown as typeof fetch, sleepImpl: async () => undefined });
      const p = c.raw("GET", "/api/offline/server", { timeoutMs: 50 });
      const check = expect(p).rejects.toMatchObject({ kind: "timeout" });
      await vi.advanceTimersByTimeAsync(60);
      await check;
    } finally {
      vi.useRealTimers();
    }
  });

  it("never puts the token into an error message", async () => {
    const cases = [json({ error: "nope" }, 401), new TypeError("fetch failed"), json({ x: 1 })];
    for (const a of cases) {
      const { c } = client([a, a, a, a]);
      const err = (await c.serverInfo().then(() => null, (e: unknown) => e)) as SyncClientError;
      expect(String(err.message)).not.toContain(TOKEN);
      expect(JSON.stringify(err)).not.toContain(TOKEN);
    }
  });
});

describe("describeSyncError", () => {
  const http = (status: number, code?: string, serverMessage?: string) => new SyncClientError("http", "m", { status, code, serverMessage });
  it.each([
    [http(401), "TOKEN_INVALID"],
    [http(403), "FORBIDDEN"],
    [http(404), "SYNC_DISABLED"],
    [http(429), "RATE_LIMITED"],
    [http(500), "SERVER_ERROR"],
    [http(400), "PAYLOAD_INVALID"],
    [http(409, "CHECKOUT_RELEASED"), "CHECKOUT_RELEASED"],
    [new SyncClientError("network", "m"), "NETWORK"],
    [new SyncClientError("timeout", "m"), "TIMEOUT"],
    [new SyncClientError("redirect", "m"), "REDIRECT"],
    [new SyncClientError("too-large", "m"), "TOO_LARGE"],
    [new SyncClientError("invalid-response", "m"), "INVALID_RESPONSE"],
    [new SyncClientError("insecure-url", "m"), "INSECURE_URL"],
    [new Error("x"), "INTERNAL"],
  ])("%#", (err, code) => expect(describeSyncError(err).code).toBe(code));

  it("keeps the server's explanation", () => {
    expect(describeSyncError(http(409, "SYNC_FIDE_MODE", "FIDE mode …"))).toEqual({ code: "SYNC_FIDE_MODE", serverMessage: "FIDE mode …", status: 409 });
  });
});

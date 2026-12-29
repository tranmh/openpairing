/**
 * POST /api/offline/hello (Phase 3c): the bounds of a public route — 404 in
 * the offline profile, body cap, strict validation, rate limit by address,
 * 204 with nothing stored while the statistics are off, the same answer for a
 * known and an unknown installation, the new-installation cap per address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
const resolveSetting = vi.fn();
const executeRaw = vi.fn();
const queryRaw = vi.fn();
const read = vi.fn();
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a) }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));
vi.mock("@/lib/db", () => ({ db: { $executeRaw: (...a: unknown[]) => executeRaw(...a), $queryRaw: (...a: unknown[]) => queryRaw(...a) } }));
vi.mock("@/lib/offline/downloads/read", () => ({ readDownloadManifest: () => read() }));

import { POST } from "../route";
import { resetInstallationBounds, NEW_INSTALLATIONS_PER_IP_PER_DAY } from "@/lib/offline/stats";

const ID = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d";
const good = { installationId: ID, appVersion: "0.3.0-abc1234", os: "win-x64", locale: "de" };
const post = (body: unknown, ip = "203.0.113.7") =>
  POST(new Request("http://localhost/api/offline/hello", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: typeof body === "string" ? body : JSON.stringify(body) }), { params: Promise.resolve({}) });

beforeEach(() => {
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  resolveSetting.mockResolvedValue(true);
  queryRaw.mockResolvedValue([{ inserted: true, counted: true }]);
  executeRaw.mockResolvedValue(1);
  read.mockResolvedValue({ state: "available", manifest: { version: "0.4.0-def5678" } });
  resetInstallationBounds();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("POST /api/offline/hello", () => {
  it("answers the current release; the address is never in the rate-limit key", async () => {
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ latestVersion: "0.4.0-def5678", downloadUrl: "/download" });
    const key = consumeRateLimit.mock.calls[0][0] as string;
    expect(key.startsWith("offline-hello:")).toBe(true);
    expect(key).not.toContain("203.0.113.7");
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("the same answer for a known installation (no oracle)", async () => {
    const a = await (await post(good)).json();
    queryRaw.mockResolvedValue([{ inserted: false, counted: false }]);
    const b = await (await post(good)).json();
    expect(b).toEqual(a);
  });

  it("no manifest: latestVersion null", async () => {
    read.mockResolvedValue({ state: "unavailable", reason: "not-configured" });
    expect(await (await post(good)).json()).toEqual({ latestVersion: null, downloadUrl: null });
  });

  it.each([
    ["extra field", { ...good, email: "a@b.c" }],
    ["bad id", { ...good, installationId: "not-an-id" }],
    ["bad os", { ...good, os: "mac-arm64" }],
    ["unknown locale", { ...good, locale: "xx" }],
    ["long version", { ...good, appVersion: "1".repeat(65) }],
    ["version with a slash", { ...good, appVersion: "1.0/../x" }],
    ["not JSON", "{oops"],
  ])("400 for %s, nothing stored", async (_n, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(queryRaw).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("413 for a body over 1 KiB", async () => {
    const res = await post({ ...good, pad: "x".repeat(2000) });
    expect(res.status).toBe(413);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("429 with retry-after when the address used up its hellos", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 61_000 });
    const res = await post(good);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("61");
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("statistics off: 204, nothing stored", async () => {
    resolveSetting.mockImplementation(async (k: string) => k !== "offline.statsEnabled");
    const res = await post(good);
    expect(res.status).toBe(204);
    expect(queryRaw).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("a failing store never fails the answer", async () => {
    queryRaw.mockRejectedValue(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(warn).toHaveBeenCalled();
  });

  it(`after ${NEW_INSTALLATIONS_PER_IP_PER_DAY} new installations from one address, unknown ones are only updated (not created)`, async () => {
    for (let i = 0; i < NEW_INSTALLATIONS_PER_IP_PER_DAY; i++) await post(good);
    queryRaw.mockClear();
    executeRaw.mockClear();
    queryRaw.mockResolvedValue([]);
    const res = await post(good);
    expect(res.status).toBe(200);
    // The capped path is an UPDATE only: the SQL has no INSERT.
    const sql = [...queryRaw.mock.calls, ...executeRaw.mock.calls].map((c) => (c[0] as TemplateStringsArray).join("?")).join("\n");
    expect(sql).not.toMatch(/INSERT INTO "OfflineInstallation"/);
    // Another address still may.
    queryRaw.mockClear();
    queryRaw.mockResolvedValue([{ inserted: true, counted: true }]);
    await post(good, "198.51.100.9");
    expect((queryRaw.mock.calls[0][0] as TemplateStringsArray).join("?")).toMatch(/INSERT INTO "OfflineInstallation"/);
  });

  it("404 in the offline profile", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("DATABASE_URL", "");
    const res = await post(good);
    expect(res.status).toBe(404);
    expect(consumeRateLimit).not.toHaveBeenCalled();
  });
});

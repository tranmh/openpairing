/**
 * GET /download/file/<name> (Phase 3c): count a started download, 302 to the
 * file under /downloads/. Only names of the current manifest (no open
 * redirect, no path traversal), resumes and robots not counted, no-store,
 * statistics off → redirect without counting, 404 in the offline profile.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.fn();
const executeRaw = vi.fn();
const resolveSetting = vi.fn();
vi.mock("@/lib/offline/downloads/read", () => ({ readDownloadManifest: () => read() }));
vi.mock("@/lib/db", () => ({ db: { $executeRaw: (...a: unknown[]) => executeRaw(...a) } }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));

import { GET } from "../route";

const WIN = "OpenPairing-0.4.0-def5678-win-x64.exe";
const LINUX = "openpairing-0.4.0-def5678-linux-x64.tar.gz";
const manifest = {
  version: "0.4.0-def5678",
  files: [
    { target: "win-x64", name: WIN },
    { target: "linux-x64", name: LINUX },
  ],
};
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const get = (name: string, headers: Record<string, string> = { "user-agent": BROWSER }) =>
  GET(new Request(`http://localhost/download/file/${encodeURIComponent(name)}`, { headers }), { params: Promise.resolve({ name }) });

/** The (version, os) of each counted download. */
const counted = () => executeRaw.mock.calls.map((c) => (c as unknown[]).slice(1).filter((v) => typeof v === "string" && !/T\d\d:/.test(v as string)));

beforeEach(() => {
  read.mockResolvedValue({ state: "available", manifest });
  resolveSetting.mockResolvedValue(true);
  executeRaw.mockResolvedValue(1);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /download/file/[name]", () => {
  it("counts the download (version, platform) and redirects to the file, no-store", async () => {
    const res = await get(WIN);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/downloads/${WIN}`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(counted()[0]).toEqual(expect.arrayContaining(["download", "0.4.0-def5678", "win-x64"]));
    await get(LINUX);
    expect(counted()[1]).toEqual(expect.arrayContaining(["download", "0.4.0-def5678", "linux-x64"]));
  });

  it.each([
    "../etc/passwd",
    "..%2Fmanifest.json",
    "manifest.json",
    "https://evil.example/x.exe",
    "//evil.example/x.exe",
    "OpenPairing-0.3.0-old-win-x64.exe",
    "",
  ])("a name not in the manifest (%s): 404, nothing counted, no redirect", async (name) => {
    const res = await get(name);
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("no manifest: 404", async () => {
    read.mockResolvedValue({ state: "unavailable", reason: "not-configured" });
    expect((await get(WIN)).status).toBe(404);
  });

  it("a Range from byte 0 counts; a resume in the middle redirects without counting", async () => {
    await get(WIN, { "user-agent": BROWSER, range: "bytes=0-" });
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const res = await get(WIN, { "user-agent": BROWSER, range: "bytes=1048576-" });
    expect(res.status).toBe(302);
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });

  it.each(["", "curl/8.5.0", "Googlebot/2.1 (+http://www.google.com/bot.html)", "Wget/1.21", "facebookexternalhit/1.1", "python-requests/2.31"])(
    "a robot (%j) is redirected, not counted",
    async (ua) => {
      const res = await get(WIN, ua ? { "user-agent": ua } : {});
      expect(res.status).toBe(302);
      expect(executeRaw).not.toHaveBeenCalled();
    },
  );

  it("statistics off: redirected, not counted; a failing counter never fails the redirect", async () => {
    resolveSetting.mockResolvedValue(false);
    expect((await get(WIN)).status).toBe(302);
    expect(executeRaw).not.toHaveBeenCalled();
    resolveSetting.mockResolvedValue(true);
    executeRaw.mockRejectedValue(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await get(WIN)).status).toBe(302);
    expect(warn).toHaveBeenCalled();
  });

  it("404 in the offline profile", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect((await get(WIN)).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });
});

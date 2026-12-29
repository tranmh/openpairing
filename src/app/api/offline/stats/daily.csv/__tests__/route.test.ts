/** GET /api/offline/stats/daily.csv (Phase 3c): SUPER_ADMIN only, a CSV attachment, 404 in the offline profile. */
import { afterEach, describe, expect, it, vi } from "vitest";

const requireSuperAdmin = vi.fn();
const findMany = vi.fn();
vi.mock("@/lib/auth-helpers", () => ({ requireSuperAdmin: (...a: unknown[]) => requireSuperAdmin(...a) }));
vi.mock("@/lib/db", () => ({ db: { offlineStatDaily: { findMany: (...a: unknown[]) => findMany(...a) } } }));
vi.mock("@/lib/notify/notify-admin", async () => (await import("@/test/mocks/notify-admin")).notifyAdminMock());

import { GET } from "../route";

const call = () => GET(new Request("http://localhost/api/offline/stats/daily.csv"), { params: Promise.resolve({}) });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /api/offline/stats/daily.csv", () => {
  it("SUPER_ADMIN: the daily counts as a CSV attachment, no-store", async () => {
    requireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
    findMany.mockResolvedValue([{ day: new Date("2026-12-17T00:00:00Z"), kind: "hello", appVersion: "0.3.0-abc", os: "win-x64", count: 4 }]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("offline-daily.csv");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).toContain("day,kind,appVersion,os,count");
    expect(text).toContain("2026-12-17,hello,0.3.0-abc,win-x64,4");
  });

  it("anyone else: the guard's answer, nothing read", async () => {
    requireSuperAdmin.mockResolvedValue({ error: Response.json({ error: "forbidden" }, { status: 403 }) });
    expect((await call()).status).toBe(403);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("404 in the offline profile", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect((await call()).status).toBe(404);
    expect(requireSuperAdmin).not.toHaveBeenCalled();
  });
});

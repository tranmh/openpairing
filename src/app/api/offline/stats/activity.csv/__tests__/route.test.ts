/** GET /api/offline/stats/activity.csv (docs/plans/offline-arbiter-activity.md): SUPER_ADMIN, a bounded window, neutralised cells, 404 offline. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requireSuperAdmin = vi.fn();
const findMany = vi.fn();
vi.mock("@/lib/auth-helpers", () => ({ requireSuperAdmin: (...a: unknown[]) => requireSuperAdmin(...a) }));
vi.mock("@/lib/db", () => ({ db: { offlineActivity: { findMany: (...a: unknown[]) => findMany(...a) } } }));
vi.mock("@/lib/notify/notify-admin", async () => (await import("@/test/mocks/notify-admin")).notifyAdminMock());

import { GET } from "../route";

const call = (query = "") => GET(new Request(`http://localhost/api/offline/stats/activity.csv${query}`), { params: Promise.resolve({}) });

const row = {
  at: new Date("2026-12-17T10:11:12.000Z"),
  userId: "u1",
  user: { email: "arbiter@example.test" },
  kind: "checkout",
  outcome: "refused",
  status: 409,
  code: "ALREADY_CHECKED_OUT",
  source: "app",
  installationId: "inst-1",
  appVersion: "0.3.0-abc",
  os: "win-x64",
  device: "=HYPERLINK(\"x\")",
  targetType: "tournament",
  targetId: "t1",
  targetName: "+Open, 2026",
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("GET /api/offline/stats/activity.csv", () => {
  it("SUPER_ADMIN: the last 90 days as a CSV attachment, no-store, formulas neutralised", async () => {
    requireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
    findMany.mockResolvedValue([row]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain('filename="offline-activity-2026-09-21-2026-12-19.csv"');
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(findMany.mock.calls[0][0].where).toEqual({ at: { gte: new Date("2026-09-21T00:00:00Z"), lt: new Date("2026-12-20T00:00:00Z") } });
    const text = await res.text();
    expect(text).toContain("at,userId,userEmail,kind,outcome,status,code,source,installationId,appVersion,os,device,targetType,targetId,targetName");
    expect(text).toContain(
      `2026-12-17T10:11:12.000Z,u1,arbiter@example.test,checkout,refused,409,ALREADY_CHECKED_OUT,app,inst-1,0.3.0-abc,win-x64,"'=HYPERLINK(""x"")",tournament,t1,"'+Open, 2026"`,
    );
  });

  it("one account and an explicit window", async () => {
    requireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
    findMany.mockResolvedValue([]);
    const res = await call("?userId=u1&from=2026-01-01&to=2026-12-31");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain('filename="offline-activity-u1-2026-01-01-2026-12-31.csv"');
    expect(findMany.mock.calls[0][0].where).toEqual({ userId: "u1", at: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2027-01-01T00:00:00Z") } });
  });

  it("a window over 366 days or in the wrong order: 400 with a code, nothing read", async () => {
    requireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
    const long = await call("?from=2025-01-01&to=2026-12-31");
    expect(long.status).toBe(400);
    expect((await long.json()).code).toBe("CSV_WINDOW_TOO_LONG");
    const order = await call("?from=2026-12-10&to=2026-12-01");
    expect(order.status).toBe(400);
    expect((await order.json()).code).toBe("CSV_WINDOW_ORDER");
    expect(findMany).not.toHaveBeenCalled();
  });

  it("a bad query: 400 (unknown parameter, not a day)", async () => {
    requireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
    expect((await call("?from=2026-02-30")).status).toBe(400);
    expect((await call("?limit=5")).status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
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

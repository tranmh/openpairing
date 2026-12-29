/**
 * GET / PUT /api/admin/settings — the runtime settings (src/lib/app-settings.ts).
 * SUPER_ADMIN only; a change is audited as SYSTEM_SETTING_CHANGED with the
 * value before and after.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

const mockRequireSuperAdmin = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireSuperAdmin: (...a: unknown[]) => mockRequireSuperAdmin(...a),
}));
vi.mock("@/lib/db", () => {
  const appSetting = { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() };
  const tx = { appSetting, __tx: true };
  return {
    db: {
      appSetting,
      $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    },
  };
});
vi.mock("@/lib/audit/admin-log", () => ({ logAdminAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/notify/notify-admin", async () =>
  (await import("@/test/mocks/notify-admin")).notifyAdminMock(),
);

import { db } from "@/lib/db";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { resetAppSettingsCache } from "@/lib/app-settings";
import { GET, PUT } from "../route";

const findUnique = vi.mocked(db.appSetting.findUnique);
const upsert = vi.mocked(db.appSetting.upsert);
const deleteMany = vi.mocked(db.appSetting.deleteMany);
const transaction = vi.mocked(db.$transaction);
const audit = vi.mocked(logAdminAudit);

const SUPER = { user: { id: "su1", email: "su@x", role: "SUPER_ADMIN", name: "Su" } };
const forbidden = () => ({ error: Response.json({ error: "forbidden" }, { status: 403 }) });

const get = () => new Request("http://localhost/api/admin/settings");
const put = (body: unknown) =>
  new Request("http://localhost/api/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  resetAppSettingsCache();
  vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on");
  delete process.env.ADMIN_NOTIFICATION_ENABLED;
  mockRequireSuperAdmin.mockResolvedValue(SUPER);
  findUnique.mockResolvedValue(null as never);
  upsert.mockResolvedValue({} as never);
  deleteMany.mockResolvedValue({ count: 1 } as never);
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/admin/settings", () => {
  test("an ADMIN (not super) is refused", async () => {
    mockRequireSuperAdmin.mockResolvedValue(forbidden());
    const res = await GET(get());
    expect(res.status).toBe(403);
    expect(findUnique).not.toHaveBeenCalled();
  });

  test("a SUPER_ADMIN gets every setting with its source", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      settings: [
        { key: "notify.adminEnabled", value: false, source: "environment", environmentValue: false },
        { key: "offline.syncEnabled", value: false, source: "environment", environmentValue: false },
        { key: "offline.statsEnabled", value: true, source: "environment", environmentValue: true },
      ],
    });
  });
});

describe("PUT /api/admin/settings", () => {
  test("an ADMIN (not super) is refused and nothing is written", async () => {
    mockRequireSuperAdmin.mockResolvedValue(forbidden());
    const res = await PUT(put({ key: "notify.adminEnabled", value: false }));
    expect(res.status).toBe(403);
    expect(upsert).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  test("an unknown key is refused (400), nothing written", async () => {
    const res = await PUT(put({ key: "dwz.syncSource", value: true }));
    expect(res.status).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });

  test("a value of the wrong type is refused (400)", async () => {
    const res = await PUT(put({ key: "notify.adminEnabled", value: "false" }));
    expect(res.status).toBe(400);
    expect(upsert).not.toHaveBeenCalled();
  });

  test("a malformed body is refused (400)", async () => {
    const res = await PUT(put("{"));
    expect(res.status).toBe(400);
  });

  test("a SUPER_ADMIN switches alerts off: stored and audited in ONE transaction, answered", async () => {
    // Stored "true" before, the database says "false" after the write.
    findUnique.mockResolvedValueOnce({ value: "true" } as never).mockResolvedValue({ value: "false" } as never);
    const res = await PUT(put({ key: "notify.adminEnabled", value: false }));
    expect(res.status).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith({
      where: { key: "notify.adminEnabled" },
      create: { key: "notify.adminEnabled", value: "false" },
      update: { value: "false" },
    });
    expect(audit).toHaveBeenCalledWith(
      {
        type: "SYSTEM_SETTING_CHANGED",
        actor: { id: "su1", email: "su@x" },
        payload: { key: "notify.adminEnabled", before: "true", after: "false" },
      },
      expect.objectContaining({ __tx: true }),
    );
    expect(await res.json()).toEqual({
      setting: { key: "notify.adminEnabled", value: false, source: "database", environmentValue: true },
      changed: true,
    });
  });

  test("a failing audit fails the request inside the transaction (the write rolls back with it)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    audit.mockRejectedValueOnce(new Error("audit down"));
    const res = await PUT(put({ key: "notify.adminEnabled", value: false }));
    expect(res.status).toBe(500);
    // Both calls ran inside the one transaction callback.
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][1]).toEqual(expect.objectContaining({ __tx: true }));
  });

  test("before is read from the database, not from the 30 s cache", async () => {
    // Warm the cache with "false", then the database holds "true" (another process wrote it).
    findUnique.mockResolvedValue({ value: "false" } as never);
    await GET(get());
    findUnique.mockResolvedValue({ value: "true" } as never);
    await PUT(put({ key: "notify.adminEnabled", value: false }));
    expect(audit.mock.calls[0][0]).toMatchObject({ payload: { before: "true", after: "false" } });
  });

  test("a PUT of the stored value writes nothing and audits nothing", async () => {
    findUnique.mockResolvedValue({ value: "false" } as never);
    const res = await PUT(put({ key: "notify.adminEnabled", value: false }));
    expect(res.status).toBe(200);
    expect(upsert).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ changed: false, setting: { value: false, source: "database" } });
  });

  test("value null: back to \"the environment decides\" — the row is deleted, audited", async () => {
    process.env.ADMIN_NOTIFICATION_ENABLED = "false";
    findUnique.mockResolvedValueOnce({ value: "true" } as never).mockResolvedValue(null as never);
    const res = await PUT(put({ key: "notify.adminEnabled", value: null }));
    expect(res.status).toBe(200);
    expect(deleteMany).toHaveBeenCalledWith({ where: { key: "notify.adminEnabled" } });
    expect(audit.mock.calls[0][0]).toMatchObject({
      payload: { key: "notify.adminEnabled", before: "true", after: "environment" },
    });
    expect(await res.json()).toEqual({
      setting: { key: "notify.adminEnabled", value: false, source: "environment", environmentValue: false },
      changed: true,
    });
  });

  test("value null without a stored value is a no-op", async () => {
    const res = await PUT(put({ key: "notify.adminEnabled", value: null }));
    expect(res.status).toBe(200);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

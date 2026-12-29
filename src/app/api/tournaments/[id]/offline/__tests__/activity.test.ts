/**
 * The tournament sync routes and the per-account activity log
 * (docs/plans/offline-arbiter-activity.md, Phase 2): what each answer leaves
 * behind — an ok row with target, device and installation; a refused row with
 * its code, also when the guard refused a signed-in account (403) or the
 * versions differ; nothing for a 401 or the 404 of a server that does not
 * sync; a status poll is a counter, never a row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireTournamentAccess = vi.fn();
const requireTournamentReadAccess = vi.fn();
const requireConfigPermission = vi.fn();
const resolveApiSession = vi.fn();
const isSyncRouteOpen = vi.fn();
const consumeRateLimit = vi.fn();
const resolveSetting = vi.fn();
const checkoutTx = vi.fn();
const readCheckoutStatus = vi.fn();
const executeRaw = vi.fn();
const createActivity = vi.fn();
const tournamentFind = vi.fn();

vi.mock("@/lib/auth-helpers", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth-helpers")>()),
  requireTournamentAccess: (...a: unknown[]) => requireTournamentAccess(...a),
  requireTournamentReadAccess: (...a: unknown[]) => requireTournamentReadAccess(...a),
  requireConfigPermission: (...a: unknown[]) => requireConfigPermission(...a),
}));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: () => resolveApiSession() }));
vi.mock("@/lib/offline/sync-server", () => ({ isSyncRouteOpen: (...a: unknown[]) => isSyncRouteOpen(...a), isSyncServerOn: async () => true }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a) }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));
vi.mock("@/lib/offline/checkout", async (orig) => ({
  ...(await orig<typeof import("@/lib/offline/checkout")>()),
  checkoutTx: (...a: unknown[]) => checkoutTx(...a),
  readCheckoutStatus: (...a: unknown[]) => readCheckoutStatus(...a),
}));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
    $queryRawUnsafe: async () => [{ migration_name: "20261219100000_offline_activity" }],
    offlineActivity: { create: (a: unknown) => createActivity(a) },
    tournament: { findUnique: (a: unknown) => tournamentFind(a), findUniqueOrThrow: (a: unknown) => tournamentFind(a) },
    event: { findUnique: async () => null },
    ratingList: { findUnique: async () => null },
  };
  db.$transaction = async (fn: (tx: unknown) => unknown) => fn(db);
  return { db };
});

import { POST as checkout } from "../checkout/route";
import { POST as push } from "../push/route";
import { GET as status } from "../status/route";
import { resetActivityCollapse } from "@/lib/offline/activity";
import { BACKUP_FORMAT_VERSION } from "@/lib/backup";

const INSTALLATION = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d";
const app = { "x-openpairing-installation": INSTALLATION, "x-openpairing-app-version": "0.3.0-abc1234", "x-openpairing-os": "win-x64" };
const ctx = { params: Promise.resolve({ id: "t1" }) };
const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = app) =>
  new Request(`http://localhost/api/tournaments/t1/offline/${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const session = (id: string) => ({ user: { id, role: "ARBITER" } });
const granted = (id = "u1") => ({ session: session(id), tournament: { id: "t1", createdById: id }, permission: "OWNER", role: "ARBITER" });
const refused = (status: number) => ({ error: NextResponse.json({ error: "x" }, { status }) });
const rows = () => createActivity.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
const sqls = () => executeRaw.mock.calls.map((c) => (c[0] as TemplateStringsArray).join("?"));
const versions = { backupVersion: BACKUP_FORMAT_VERSION, migrationHead: "20261219100000_offline_activity" };

beforeEach(() => {
  resetActivityCollapse();
  isSyncRouteOpen.mockResolvedValue(true);
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  resolveSetting.mockResolvedValue(true);
  requireTournamentAccess.mockResolvedValue(granted());
  requireTournamentReadAccess.mockResolvedValue({ session: session("u1"), tournament: { id: "t1", createdById: "u1" }, access: "OWNER" });
  requireConfigPermission.mockResolvedValue(null);
  resolveApiSession.mockResolvedValue({ kind: "session", session: session("u2"), authKind: "token" });
  checkoutTx.mockResolvedValue({ kind: "checkedOut", payload: { tournament: { id: "t1" } }, syncRevision: 4 });
  readCheckoutStatus.mockResolvedValue({ checkedOut: false });
  executeRaw.mockResolvedValue(1);
  createActivity.mockResolvedValue({});
  tournamentFind.mockResolvedValue({ name: "Stadtmeisterschaft" });
});
afterEach(() => {
  vi.clearAllMocks();
});

describe("checkout", () => {
  it("ok: one row with the account, target, device and installation; the anonymous totals as before", async () => {
    const res = await checkout(call("POST", "checkout", { device: "Laptop Saal 2", client: versions }), ctx);
    expect(res.status).toBe(200);
    expect(rows()).toEqual([
      expect.objectContaining({
        userId: "u1",
        kind: "checkout",
        outcome: "ok",
        status: 200,
        code: null,
        source: "app",
        installationId: INSTALLATION,
        appVersion: "0.3.0-abc1234",
        os: "win-x64",
        device: "Laptop Saal 2",
        targetType: "tournament",
        targetId: "t1",
        targetName: "Stadtmeisterschaft",
      }),
    ]);
    expect(sqls().some((s) => s.includes(`"OfflineInstallation"`))).toBe(true);
    expect(sqls().some((s) => s.includes(`"OfflineStatDaily"`))).toBe(true);
    expect(resolveApiSession).not.toHaveBeenCalled();
  });

  it("a version refusal: a refused row with its code", async () => {
    const res = await checkout(call("POST", "checkout", { device: "Laptop", client: { ...versions, migrationHead: "20200101000000_old" } }), ctx);
    expect(res.status).toBe(409);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u1", kind: "checkout", outcome: "refused", status: 409, code: "OFFLINE_APP_OUTDATED", device: "Laptop" })]);
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("ALREADY_CHECKED_OUT: a refused row with the code", async () => {
    checkoutTx.mockResolvedValue({ kind: "refuse", refusal: { code: "ALREADY_CHECKED_OUT", status: 409, params: { holder: "A", device: "B", since: "C" } } });
    await checkout(call("POST", "checkout", { device: "Laptop" }), ctx);
    expect(rows()).toEqual([expect.objectContaining({ outcome: "refused", code: "ALREADY_CHECKED_OUT" })]);
  });

  it("a signed-in account the guard refuses (403): attributed through its session", async () => {
    requireTournamentAccess.mockResolvedValue(refused(403));
    const res = await checkout(call("POST", "checkout", { device: "Laptop" }), ctx);
    expect(res.status).toBe(403);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u2", outcome: "refused", status: 403, targetId: "t1", installationId: INSTALLATION })]);
  });

  it("the settings permission missing (403 after the guard): attributed to the guard's account", async () => {
    requireConfigPermission.mockResolvedValue(NextResponse.json({ error: "forbidden" }, { status: 403 }));
    await checkout(call("POST", "checkout", { device: "Laptop" }), ctx);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u1", outcome: "refused", status: 403 })]);
    expect(resolveApiSession).not.toHaveBeenCalled();
  });

  it("the rate limit (429): a refused row", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 1000 });
    const res = await checkout(call("POST", "checkout", { device: "Laptop" }), ctx);
    expect(res.status).toBe(429);
    expect(rows()).toEqual([expect.objectContaining({ outcome: "refused", status: 429, code: "RATE_LIMITED" })]);
  });

  it("an invalid body (400): a refused row", async () => {
    await checkout(call("POST", "checkout", { device: "" }), ctx);
    expect(rows()).toEqual([expect.objectContaining({ outcome: "refused", status: 400 })]);
  });

  it("no account (401), a token refused for its scope, or the sync switched off (404): nothing", async () => {
    requireTournamentAccess.mockResolvedValue(refused(401));
    expect((await checkout(call("POST", "checkout", { device: "Laptop" }), ctx)).status).toBe(401);
    requireTournamentAccess.mockResolvedValue(refused(403));
    resolveApiSession.mockResolvedValue({ kind: "denied", status: 403, errorKey: "apiTokenReadOnly" });
    expect((await checkout(call("POST", "checkout", { device: "Laptop" }), ctx)).status).toBe(403);
    isSyncRouteOpen.mockResolvedValue(false);
    expect((await checkout(call("POST", "checkout", { device: "Laptop" }), ctx)).status).toBe(404);
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });
});

describe("push", () => {
  it("a holder who lost access: SYNC_NOT_ALLOWED, attributed through the session", async () => {
    requireTournamentAccess.mockResolvedValue(refused(403));
    const res = await push(call("POST", "push", { payload: {}, baseRevision: 1, pushId: "push-0001", client: versions }), ctx);
    expect(res.status).toBe(403);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u2", kind: "push", outcome: "refused", code: "SYNC_NOT_ALLOWED", targetType: "tournament", targetId: "t1" })]);
  });
});

describe("status", () => {
  it("an app's poll: the account's day counter and the anonymous total, no row", async () => {
    const res = await status(call("GET", "status"), ctx);
    expect(res.status).toBe(200);
    expect(createActivity).not.toHaveBeenCalled();
    const user = executeRaw.mock.calls.find((c) => (c[0] as TemplateStringsArray).join("?").includes(`"OfflineUserStatDaily"`));
    expect(user).toContain("u1");
    expect(sqls().some((s) => s.includes(`"OfflineStatDaily"`))).toBe(true);
  });
  it("the dashboard banner's poll (no app headers) counts nothing", async () => {
    await status(call("GET", "status", undefined, {}), ctx);
    expect(executeRaw).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
  });
});

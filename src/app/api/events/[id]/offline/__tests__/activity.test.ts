/**
 * The event sync routes and the per-account activity log
 * (docs/plans/offline-arbiter-activity.md): the event as the target, the
 * device of a checkout, a refusal of a signed-in account attributed through
 * its session, the status poll a counter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireEventAccess = vi.fn();
const resolveApiSession = vi.fn();
const checkoutEventTx = vi.fn();
const resolveSetting = vi.fn();
const createActivity = vi.fn();
const executeRaw = vi.fn();

vi.mock("@/lib/auth-helpers", async (orig) => ({ ...(await orig<typeof import("@/lib/auth-helpers")>()), requireEventAccess: (...a: unknown[]) => requireEventAccess(...a) }));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: () => resolveApiSession() }));
vi.mock("@/lib/offline/sync-server", () => ({ isEventSyncRouteOpen: async () => true, isSyncRouteOpen: async () => true, isSyncServerOn: async () => true }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/offline/event-sync", async (orig) => ({
  ...(await orig<typeof import("@/lib/offline/event-sync")>()),
  checkoutEventTx: (...a: unknown[]) => checkoutEventTx(...a),
  readEventCheckoutStatus: async () => ({ checkedOut: false }),
}));
vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
    $queryRawUnsafe: async () => [{ migration_name: "20261219100000_offline_activity" }],
    offlineActivity: { create: (a: unknown) => createActivity(a) },
    tournament: { findUnique: async () => null, findMany: async () => [] },
    event: { findUnique: async () => ({ name: "Schulschach 2026" }) },
    ratingList: { findUnique: async () => null },
  };
  db.$transaction = async (fn: (tx: unknown) => unknown) => fn(db);
  return { db };
});

import { POST as checkout } from "../checkout/route";
import { GET as status } from "../status/route";
import { resetActivityCollapse } from "@/lib/offline/activity";

const app = { "x-openpairing-installation": "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d", "x-openpairing-app-version": "0.3.0-abc1234", "x-openpairing-os": "win-x64" };
const ctx = { params: Promise.resolve({ id: "e1" }) };
const call = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost/api/events/e1/offline/${path}`, { method, headers: { "content-type": "application/json", ...app }, body: body === undefined ? undefined : JSON.stringify(body) }) as never;
const rows = () => createActivity.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);

beforeEach(() => {
  resetActivityCollapse();
  requireEventAccess.mockResolvedValue({ session: { user: { id: "u1", role: "ARBITER" } }, event: { id: "e1", createdById: "u1" }, permission: "OWNER" });
  resolveApiSession.mockResolvedValue({ kind: "session", session: { user: { id: "u2", role: "ARBITER" } }, authKind: "token" });
  checkoutEventTx.mockResolvedValue({ kind: "checkedOut", payload: { tournaments: [] }, syncRevision: 2 });
  resolveSetting.mockResolvedValue(true);
  createActivity.mockResolvedValue({});
  executeRaw.mockResolvedValue(1);
});
afterEach(() => {
  vi.clearAllMocks();
});

describe("event sync routes", () => {
  it("checkout: an ok row with the event and the device", async () => {
    expect((await checkout(call("POST", "checkout", { device: "Laptop" }), ctx)).status).toBe(200);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u1", kind: "checkout", outcome: "ok", device: "Laptop", targetType: "event", targetId: "e1", targetName: "Schulschach 2026" })]);
  });

  it("an account that does not own the event (403): attributed through its session", async () => {
    requireEventAccess.mockResolvedValue({ error: NextResponse.json({ error: "forbidden" }, { status: 403 }) });
    expect((await checkout(call("POST", "checkout", { device: "Laptop" }), ctx)).status).toBe(403);
    expect(rows()).toEqual([expect.objectContaining({ userId: "u2", outcome: "refused", status: 403, targetType: "event", targetId: "e1" })]);
  });

  it("status: the account's day counter, no row", async () => {
    expect((await status(call("GET", "status"), ctx)).status).toBe(200);
    expect(createActivity).not.toHaveBeenCalled();
    expect(executeRaw.mock.calls.some((c) => (c[0] as TemplateStringsArray).join("?").includes(`"OfflineUserStatDaily"`))).toBe(true);
  });
});

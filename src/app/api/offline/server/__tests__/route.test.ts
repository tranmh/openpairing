/**
 * GET /api/offline/server as the activity log's `connect`
 * (docs/plans/offline-arbiter-activity.md): the binary asks it on the connect,
 * the connection check and every page of its "take offline" list, so a
 * success is stored at most once an hour per account and installation; the
 * 404 of a server that does not sync and a 401 are not recorded.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireAuth = vi.fn();
const isSyncServerOn = vi.fn();
const resolveSetting = vi.fn();
const createActivity = vi.fn();
const executeRaw = vi.fn();

vi.mock("@/lib/auth-helpers", async () => ({ canManageTournaments: (await import("@/lib/roles")).canManageTournaments, requireAuth: () => requireAuth() }));
vi.mock("@/lib/offline/sync-server", () => ({ isSyncServerOn: () => isSyncServerOn() }));
vi.mock("@/lib/offline/downloads/read", () => ({ readDownloadManifest: async () => ({ state: "unavailable", reason: "not-configured" }) }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));
vi.mock("@/lib/db", () => ({
  db: {
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
    $queryRawUnsafe: async () => [{ migration_name: "20261219100000_offline_activity" }],
    offlineActivity: { create: (a: unknown) => createActivity(a) },
    user: { findUnique: async () => ({ id: "u1", name: "Anna", email: "a@b.c", role: "ARBITER" }) },
    tournament: { findMany: async () => [], findUnique: async () => null },
    event: { findMany: async () => [], findUnique: async () => null },
    ratingList: { findUnique: async () => null },
  },
}));

import { GET } from "../route";
import { resetActivityCollapse } from "@/lib/offline/activity";

const app = (installation = "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d") => ({
  "x-openpairing-installation": installation,
  "x-openpairing-app-version": "0.3.0-abc1234",
  "x-openpairing-os": "win-x64",
});
const get = (headers: Record<string, string> = app()) => GET(new Request("http://localhost/api/offline/server", { headers }) as never, { params: Promise.resolve({}) });
const signedIn = (id = "u1") => ({ session: { user: { id, role: "ARBITER" } }, user: { id, role: "ARBITER", email: "a@b.c", name: "Anna" }, authKind: "token" });

beforeEach(() => {
  resetActivityCollapse();
  requireAuth.mockResolvedValue(signedIn());
  isSyncServerOn.mockResolvedValue(true);
  resolveSetting.mockResolvedValue(true);
  createActivity.mockResolvedValue({});
  executeRaw.mockResolvedValue(1);
});
afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/offline/server (connect)", () => {
  it("answers as before; one connect row with the installation, no anonymous count", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect((await res.json()).canManageTournaments).toBe(true);
    expect(createActivity).toHaveBeenCalledTimes(1);
    expect((createActivity.mock.calls[0][0] as { data: Record<string, unknown> }).data).toMatchObject({ userId: "u1", kind: "connect", outcome: "ok", source: "app", targetType: null });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("asked again within the hour (each page of the take-offline list): no further row; another installation or account: its own row", async () => {
    await get();
    await get();
    await get();
    expect(createActivity).toHaveBeenCalledTimes(1);
    await get(app("1b2c3d4e-5f60-4a70-9c8d-0e1f2a3b4c5d"));
    requireAuth.mockResolvedValue(signedIn("u2"));
    await get();
    expect(createActivity).toHaveBeenCalledTimes(3);
  });

  it("no account (401) and a server that does not sync (404): nothing", async () => {
    requireAuth.mockResolvedValue({ error: NextResponse.json({ error: "x" }, { status: 401 }) });
    expect((await get()).status).toBe(401);
    requireAuth.mockResolvedValue(signedIn());
    isSyncServerOn.mockResolvedValue(false);
    expect((await get()).status).toBe(404);
    expect(createActivity).not.toHaveBeenCalled();
  });
});

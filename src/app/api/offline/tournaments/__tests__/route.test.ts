/**
 * POST /api/offline/tournaments (upload) as the activity log's `upload`
 * (docs/plans/offline-arbiter-activity.md): the created tournament as the
 * target and the device of the body; a refused upload is recorded for the
 * account, also a non-arbiter refused by the guard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireArbiterOrAdmin = vi.fn();
const resolveApiSession = vi.fn();
const uploadTournamentTx = vi.fn();
const resolveSetting = vi.fn();
const createActivity = vi.fn();
const executeRaw = vi.fn();

vi.mock("@/lib/auth-helpers", async (orig) => ({ ...(await orig<typeof import("@/lib/auth-helpers")>()), requireArbiterOrAdmin: () => requireArbiterOrAdmin() }));
vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: () => resolveApiSession() }));
vi.mock("@/lib/offline/sync-server", () => ({ isSyncServerOn: async () => true, isSyncRouteOpen: async () => true }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/app-settings", async (orig) => ({ ...(await orig<typeof import("@/lib/app-settings")>()), resolveSetting: (k: string) => resolveSetting(k) }));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());
vi.mock("@/lib/offline/sync-payload", async (orig) => {
  const { z } = await import("zod");
  return { ...(await orig<typeof import("@/lib/offline/sync-payload")>()), syncPayloadSchema: z.object({ tournament: z.object({ id: z.string() }) }).passthrough() };
});
vi.mock("@/lib/offline/sync-upload", async (orig) => ({ ...(await orig<typeof import("@/lib/offline/sync-upload")>()), uploadTournamentTx: (...a: unknown[]) => uploadTournamentTx(...a) }));
vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    $executeRaw: (...a: unknown[]) => executeRaw(...a),
    $queryRawUnsafe: async () => [{ migration_name: "20261219100000_offline_activity" }],
    offlineActivity: { create: (a: unknown) => createActivity(a) },
    tournament: { findUnique: async () => ({ name: "Vereinsmeisterschaft" }) },
    event: { findUnique: async () => null },
    ratingList: { findUnique: async () => null },
  };
  db.$transaction = async (fn: (tx: unknown) => unknown) => fn(db);
  return { db };
});

import { POST } from "../route";
import { BACKUP_FORMAT_VERSION } from "@/lib/backup";
import { resetActivityCollapse } from "@/lib/offline/activity";

const app = { "x-openpairing-installation": "8a1c3d2e-5b6f-4a70-9c8d-0e1f2a3b4c5d", "x-openpairing-app-version": "0.3.0-abc1234", "x-openpairing-os": "win-x64" };
const versions = { backupVersion: BACKUP_FORMAT_VERSION, migrationHead: "20261219100000_offline_activity" };
const upload = (body: unknown) =>
  POST(new Request("http://localhost/api/offline/tournaments", { method: "POST", headers: { "content-type": "application/json", ...app }, body: JSON.stringify(body) }) as never, {
    params: Promise.resolve({}),
  });
const body = { payload: { tournament: { id: "local1" } }, device: "Laptop Saal 2", newIds: true, client: versions };
const signedIn = (id: string, role: string) => ({ session: { user: { id, role } }, user: { id, role, email: "a@b.c", name: "A" }, authKind: "token" });
const rows = () => createActivity.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);

beforeEach(() => {
  resetActivityCollapse();
  requireArbiterOrAdmin.mockResolvedValue(signedIn("u1", "ARBITER"));
  resolveApiSession.mockResolvedValue({ kind: "session", session: { user: { id: "p1", role: "PLAYER" } }, authKind: "token" });
  uploadTournamentTx.mockResolvedValue({ kind: "created", tournamentId: "t-new", payload: {}, syncRevision: 1, idsKept: false });
  resolveSetting.mockResolvedValue(true);
  createActivity.mockResolvedValue({});
  executeRaw.mockResolvedValue(1);
});
afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/offline/tournaments (upload)", () => {
  it("201: an ok row with the created tournament and the device; the anonymous count", async () => {
    const res = await upload(body);
    expect(res.status).toBe(201);
    expect(rows()).toEqual([
      expect.objectContaining({ userId: "u1", kind: "upload", outcome: "ok", status: 201, device: "Laptop Saal 2", targetType: "tournament", targetId: "t-new", targetName: "Vereinsmeisterschaft" }),
    ]);
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });

  it("SYNC_ID_COLLISION: a refused row with the code, no target", async () => {
    uploadTournamentTx.mockResolvedValue({ kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", status: 409, params: { model: "Player" } } });
    await upload({ ...body, newIds: false });
    expect(rows()).toEqual([expect.objectContaining({ outcome: "refused", code: "SYNC_ID_COLLISION", targetId: null, device: "Laptop Saal 2" })]);
  });

  it("a non-arbiter refused by the guard (403): attributed through its session", async () => {
    requireArbiterOrAdmin.mockResolvedValue({ error: NextResponse.json({ error: "forbidden" }, { status: 403 }) });
    expect((await upload(body)).status).toBe(403);
    expect(rows()).toEqual([expect.objectContaining({ userId: "p1", kind: "upload", outcome: "refused", status: 403 })]);
  });
});

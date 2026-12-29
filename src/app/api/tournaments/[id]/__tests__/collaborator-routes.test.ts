/**
 * The collaborator routes, driven through their handlers.
 *
 * - GET lists for any collaborator (requireTournamentAccess only).
 * - POST, PUT need OWNER (requireOwnerPermission, the real one); DELETE needs
 *   OWNER unless a collaborator removes themself.
 * - POST validates with addCollaboratorSchema, refuses the owner, users below
 *   the manage tier (allow-list via canManageTournaments: PLAYER and VIEWER)
 *   and duplicates; PUT / DELETE refuse a collaborator of another tournament.
 *
 * requireTournamentAccess is mocked to the access result of each case; the
 * second-step guard and the role helper run for real.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

// The real auth-helpers module, minus NextAuth (which needs the Next runtime).
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/auth-helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth-helpers")>()),
  requireTournamentAccess: vi.fn(),
}));
vi.mock("@/lib/audit", async () => (await import("@/test/mocks/audit")).auditMock());

const db = vi.hoisted(() => {
  const tx = {
    tournamentCollaborator: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  };
  return {
    tx,
    user: { findUnique: vi.fn() },
    tournamentCollaborator: { findMany: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
});
vi.mock("@/lib/db", () => ({ db }));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { GET, POST } from "../collaborators/route";
import { PUT, DELETE } from "../collaborators/[collaboratorId]/route";

type Res = { status: number; json: () => Promise<Record<string, unknown>> };

function access(permission: string, userId = "owner") {
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission,
    session: { user: { id: userId } },
    tournament: { id: "t1", createdById: "owner" },
  } as never);
}

const params = () => ({ params: Promise.resolve({ id: "t1" }) });
const idParams = (collaboratorId: string) => ({ params: Promise.resolve({ id: "t1", collaboratorId }) });
const req = (method: string, body?: unknown) =>
  new Request("http://x/api/tournaments/t1/collaborators", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const get = () => GET(req("GET"), params()) as Promise<Res>;
const post = (body: unknown) => POST(req("POST", body), params()) as Promise<Res>;
const put = (body: unknown, collaboratorId = "c1") =>
  PUT(req("PUT", body), idParams(collaboratorId)) as Promise<Res>;
const del = (collaboratorId = "c1") => DELETE(req("DELETE"), idParams(collaboratorId)) as Promise<Res>;

const writes = () =>
  db.tx.tournamentCollaborator.create.mock.calls.length +
  db.tx.tournamentCollaborator.update.mock.calls.length +
  db.tx.tournamentCollaborator.delete.mock.calls.length +
  vi.mocked(logAudit).mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  access("OWNER");
  db.tournamentCollaborator.findMany.mockResolvedValue([{ id: "c1" }]);
  db.tournamentCollaborator.findUnique.mockResolvedValue(null);
  db.user.findUnique.mockResolvedValue({ id: "u2", role: "ARBITER", name: "Bea", email: "b@x" });
  db.tx.tournamentCollaborator.create.mockResolvedValue({ id: "c9" });
  db.tx.tournamentCollaborator.update.mockResolvedValue({ id: "c1", permission: "OPERATIONS" });
});

describe("the tournament access guard comes first", () => {
  it.each([
    ["GET", () => get()],
    ["POST", () => post({ userId: "u2", permission: "FULL" })],
    ["PUT", () => put({ permission: "FULL" })],
    ["DELETE", () => del()],
  ])("%s returns the guard's response and reads nothing", async (_m, call) => {
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      error: NextResponse.json({ error: "forbidden" }, { status: 403 }),
    } as never);
    const res = await call();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    expect(requireTournamentAccess).toHaveBeenCalledWith("t1");
    expect(db.tournamentCollaborator.findMany).not.toHaveBeenCalled();
    expect(db.tournamentCollaborator.findUnique).not.toHaveBeenCalled();
    expect(writes()).toBe(0);
  });
});

describe("GET /collaborators", () => {
  it.each(["OWNER", "FULL", "OPERATIONS"])("lists for a %s collaborator (no owner check)", async (perm) => {
    access(perm, "someone");
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ id: "c1" }]);
  });
});

describe("POST /collaborators", () => {
  it.each(["FULL", "OPERATIONS"])("a %s collaborator gets 403 requiresOwner, nothing written", async (perm) => {
    access(perm, "someone");
    const res = await post({ userId: "u2", permission: "FULL" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "apiError.requiresOwner" });
    expect(db.user.findUnique).not.toHaveBeenCalled();
    expect(writes()).toBe(0);
  });

  it.each([
    [{ permission: "FULL" }],
    [{ userId: "", permission: "FULL" }],
    [{ userId: "u2", permission: "OWNER" }],
  ])("validates the body with addCollaboratorSchema: %j → 400 with details", async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("apiError.validationFailed");
    expect(Array.isArray(json.details)).toBe(true);
    expect(writes()).toBe(0);
  });

  it("refuses the tournament owner as a collaborator", async () => {
    const res = await post({ userId: "owner", permission: "FULL" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "tournamentApi.cannotAddOwnerAsCollaborator" });
    expect(writes()).toBe(0);
  });

  it("404 for an unknown user", async () => {
    db.user.findUnique.mockResolvedValue(null);
    const res = await post({ userId: "ghost", permission: "FULL" });
    expect(res.status).toBe(404);
    expect(writes()).toBe(0);
  });

  it.each(["PLAYER", "VIEWER"])("refuses a %s (below the manage tier)", async (role) => {
    db.user.findUnique.mockResolvedValue({ id: "u2", role, name: "P", email: "p@x" });
    const res = await post({ userId: "u2", permission: "FULL" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "tournamentApi.onlyArbitersAsCollaborators" });
    expect(writes()).toBe(0);
  });

  it("409 for a user who already collaborates", async () => {
    db.tournamentCollaborator.findUnique.mockResolvedValue({ id: "c1" });
    const res = await post({ userId: "u2", permission: "FULL" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "tournamentApi.userAlreadyCollaborator" });
    expect(writes()).toBe(0);
  });

  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("adds a %s and audits it", async (role) => {
    db.user.findUnique.mockResolvedValue({ id: "u2", role, name: "Bea", email: "b@x" });
    const res = await post({ userId: "u2", permission: "OPERATIONS" });
    expect(res.status).toBe(201);
    expect(db.tx.tournamentCollaborator.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { tournamentId: "t1", userId: "u2", permission: "OPERATIONS" } }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COLLABORATOR_ADDED", tournamentId: "t1" }),
      db.tx,
    );
  });
});

describe("PUT /collaborators/[collaboratorId]", () => {
  beforeEach(() => {
    db.tournamentCollaborator.findUnique.mockResolvedValue({
      id: "c1",
      tournamentId: "t1",
      userId: "u2",
      permission: "FULL",
    });
  });

  it.each(["FULL", "OPERATIONS"])("a %s collaborator gets 403, nothing written", async (perm) => {
    access(perm, "u2");
    const res = await put({ permission: "OPERATIONS" });
    expect(res.status).toBe(403);
    expect(writes()).toBe(0);
  });

  it("validates the body with updateCollaboratorSchema", async () => {
    const res = await put({ permission: "OWNER" });
    expect(res.status).toBe(400);
    expect((await res.json()).details).toBeDefined();
    expect(writes()).toBe(0);
  });

  it("404 for a collaborator of another tournament", async () => {
    db.tournamentCollaborator.findUnique.mockResolvedValue({ id: "c1", tournamentId: "t2", userId: "u2" });
    const res = await put({ permission: "OPERATIONS" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "tournamentApi.collaboratorNotFound" });
    expect(writes()).toBe(0);
  });

  it("the owner changes the permission and it is audited", async () => {
    const res = await put({ permission: "OPERATIONS" });
    expect(res.status).toBe(200);
    expect(db.tx.tournamentCollaborator.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "c1" }, data: { permission: "OPERATIONS" } }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COLLABORATOR_PERMISSION_CHANGED" }),
      db.tx,
    );
  });
});

describe("DELETE /collaborators/[collaboratorId]", () => {
  beforeEach(() => {
    db.tournamentCollaborator.findUnique.mockResolvedValue({
      id: "c1",
      tournamentId: "t1",
      userId: "u2",
      permission: "OPERATIONS",
    });
  });

  it.each(["FULL", "OPERATIONS"])("a %s collaborator may remove themself", async (perm) => {
    access(perm, "u2");
    const res = await del();
    expect(res.status).toBe(200);
    expect(db.tx.tournamentCollaborator.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "COLLABORATOR_REMOVED", meta: { selfRemoval: true } }),
      db.tx,
    );
  });

  it("a non-owner removing someone else gets 403, nothing written", async () => {
    access("FULL", "u3");
    const res = await del();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "apiError.requiresOwner" });
    expect(writes()).toBe(0);
  });

  it("the owner removes someone else", async () => {
    const res = await del();
    expect(res.status).toBe(200);
    expect(db.tx.tournamentCollaborator.delete).toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { selfRemoval: false } }),
      db.tx,
    );
  });

  it("404 for a collaborator of another tournament, even for self-removal", async () => {
    access("FULL", "u2");
    db.tournamentCollaborator.findUnique.mockResolvedValue({ id: "c1", tournamentId: "t2", userId: "u2" });
    const res = await del();
    expect(res.status).toBe(404);
    expect(writes()).toBe(0);
  });
});

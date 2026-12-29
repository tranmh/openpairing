import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => {
  const db = {
    user: {
      findUnique: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tournament: {
      count: vi.fn(),
    },
    event: {
      count: vi.fn(async () => 0),
    },
    leagueClub: {
      count: vi.fn(async () => 0),
    },
    adminAuditEvent: {
      create: vi.fn(),
    },
    // The routes run mutation + audit inside a transaction; hand the same
    // mocked client back as the tx so the per-model mocks keep working.
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
  };
  return { db };
});

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedCount = vi.mocked(db.user.count);
const mockedUpdate = vi.mocked(db.user.update);
const mockedDelete = vi.mocked(db.user.delete);
const mockedTournamentCount = vi.mocked(db.tournament.count);
const mockedEventCount = vi.mocked(db.event.count);
const mockedClubCount = vi.mocked(db.leagueClub.count);

interface UserRow {
  id: string;
  role: string;
  email: string;
  name: string;
  isSystemAdmin: boolean;
}

function alsoExists(callerId: string, callerRole: string, target: UserRow) {
  mockedAuth.mockResolvedValue({ user: { id: callerId } } as never);
  mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
    if (where.id === callerId) {
      // For self-edit cases, return the target shape so guard checks see
      // the actual role/isSystemAdmin we want to test against.
      if (callerId === target.id) return target;
      return { id: callerId, role: callerRole, email: "caller@x", name: "Caller", isSystemAdmin: false };
    }
    if (where.id === target.id) return target;
    return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any));
}

beforeEach(() => {
  vi.clearAllMocks();
});

// Cast helpers — the route handlers' return type unions don't narrow through
// the mocked NextResponse.json, so the test compares against the mock shape.
function call<H extends (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<unknown>>(
  handler: H,
  req: Request,
  id: string,
): Promise<{ status: number; body: { error?: string } }> {
  return handler(req, { params: Promise.resolve({ id }) }) as Promise<{ status: number; body: { error?: string } }>;
}

describe("PATCH /api/admin/users/[id]", () => {
  test("plain ADMIN can promote to ARBITER/PLAYER/VIEWER", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedCount.mockResolvedValue(2);
    mockedUpdate.mockResolvedValue({ id: "target-1", role: "PLAYER" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "PLAYER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");
    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalled();
  });

  test("plain ADMIN cannot promote a user to ADMIN (must be SUPER_ADMIN)", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");
    expect(res.status).toBe(403);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("plain ADMIN cannot promote a user to SUPER_ADMIN", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "SUPER_ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");
    expect(res.status).toBe(403);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("plain ADMIN cannot edit a user whose CURRENT role is ADMIN", async () => {
    // Demoting an ADMIN to ARBITER is also a role change that crosses the
    // admin tier — only SUPER_ADMIN can do this.
    alsoExists("admin-1", "ADMIN", {
      id: "target-admin", role: "ADMIN", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedCount.mockResolvedValue(3);

    const req = new Request("http://localhost/api/admin/users/target-admin", {
      method: "PATCH",
      body: JSON.stringify({ role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-admin");
    expect(res.status).toBe(403);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN can promote a user to ADMIN", async () => {
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedCount.mockResolvedValue(2);
    mockedUpdate.mockResolvedValue({ id: "target-1", role: "ADMIN" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");
    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalled();
  });

  test("SUPER_ADMIN can promote a user to SUPER_ADMIN", async () => {
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "target-1", role: "ADMIN", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedCount.mockResolvedValue(2);
    mockedUpdate.mockResolvedValue({ id: "target-1", role: "SUPER_ADMIN" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "SUPER_ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");
    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalled();
  });

  test("cannot demote self", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "admin-1", role: "ADMIN", email: "c@x", name: "C", isSystemAdmin: false,
    });

    const req = new Request("http://localhost/api/admin/users/admin-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "admin-1");
    expect(res.status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("cannot demote a system admin", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "boot-1", role: "ADMIN", email: "boot@x", name: "Bootstrap", isSystemAdmin: true,
    });

    const req = new Request("http://localhost/api/admin/users/boot-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "boot-1");
    expect(res.status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("cannot demote the LAST remaining admin (SUPER_ADMIN caller still blocked)", async () => {
    // The admin-tier crossing guard now means only SUPER_ADMIN can attempt
    // this demotion; the "last admin" safeguard then refuses.
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "target-1", role: "ADMIN", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedCount.mockResolvedValue(1);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");
    expect(res.status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  test("name change is always allowed (no role-related guards trip)", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "boot-1", role: "ADMIN", email: "b@x", name: "Old", isSystemAdmin: true,
    });
    mockedUpdate.mockResolvedValue({ id: "boot-1", name: "New" } as never);

    const req = new Request("http://localhost/api/admin/users/boot-1", {
      method: "PATCH",
      body: JSON.stringify({ name: "New" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "boot-1");
    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/users/[id]", () => {
  test("cannot delete self", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "admin-1", role: "ADMIN", email: "c@x", name: "C", isSystemAdmin: false,
    });

    const req = new Request("http://localhost/api/admin/users/admin-1", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "admin-1");
    expect(res.status).toBe(400);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test("cannot delete system admin", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "boot-1", role: "ADMIN", email: "b@x", name: "Boot", isSystemAdmin: true,
    });

    const req = new Request("http://localhost/api/admin/users/boot-1", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "boot-1");
    expect(res.status).toBe(400);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test("cannot delete user who owns tournaments", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "owner-1", role: "ARBITER", email: "o@x", name: "Owner", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(3);

    const req = new Request("http://localhost/api/admin/users/owner-1", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "owner-1");
    expect(res.status).toBe(400);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test.each([
    ["events", () => mockedEventCount.mockResolvedValueOnce(2), "cannotDeleteUserWithEvents"],
    ["league clubs", () => mockedClubCount.mockResolvedValueOnce(1), "cannotDeleteUserWithClubs"],
  ])("cannot delete a user who created %s: 400, not the foreign key's 500 (final review)", async (_label, arrange, key) => {
    alsoExists("admin-1", "ADMIN", {
      id: "owner-2", role: "ARBITER", email: "o@x", name: "Owner", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    arrange();

    const req = new Request("http://localhost/api/admin/users/owner-2", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "owner-2");
    expect(res.status).toBe(400);
    expect(res.body.error).toContain(key);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test("happy path deletes the user", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(2);
    mockedDelete.mockResolvedValue({ id: "target-1" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "target-1");
    expect(res.status).toBe(200);
    expect(mockedDelete).toHaveBeenCalledWith({ where: { id: "target-1" } });
  });

  test("cannot delete last admin (even SUPER_ADMIN is blocked by the count safeguard)", async () => {
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "admin-2", role: "ADMIN", email: "a@x", name: "A", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(1);

    const req = new Request("http://localhost/api/admin/users/admin-2", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "admin-2");
    expect(res.status).toBe(400);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test("plain ADMIN cannot delete another ADMIN", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "admin-2", role: "ADMIN", email: "a@x", name: "A", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(3);

    const req = new Request("http://localhost/api/admin/users/admin-2", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "admin-2");
    expect(res.status).toBe(403);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test("plain ADMIN cannot delete a SUPER_ADMIN", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "su-1", role: "SUPER_ADMIN", email: "s@x", name: "S", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(3);

    const req = new Request("http://localhost/api/admin/users/su-1", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "su-1");
    expect(res.status).toBe(403);
    expect(mockedDelete).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN can delete a (non-system, non-last) ADMIN", async () => {
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "admin-2", role: "ADMIN", email: "a@x", name: "A", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(3);
    mockedDelete.mockResolvedValue({ id: "admin-2" } as never);

    const req = new Request("http://localhost/api/admin/users/admin-2", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "admin-2");
    expect(res.status).toBe(200);
  });
});

// Reset-password tests live alongside the route at
// src/app/api/admin/users/[id]/reset-password/__tests__/route.test.ts —
// the route was rewritten to email a magic link instead of returning a
// plaintext password.

describe("admin audit trail + last-admin atomicity", () => {
  const mockedAudit = vi.mocked(db.adminAuditEvent.create);
  const mockedTransaction = vi.mocked(db.$transaction);

  test("PATCH role change runs in a Serializable transaction and writes USER_ROLE_CHANGED", async () => {
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedCount.mockResolvedValue(2);
    mockedUpdate.mockResolvedValue({ id: "target-1", role: "ADMIN" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");

    expect(res.status).toBe(200);
    // The last-admin count check is only race-free when it shares a
    // Serializable transaction with the update itself.
    expect(mockedTransaction).toHaveBeenCalled();
    expect(mockedTransaction.mock.calls[0][1]).toMatchObject({
      isolationLevel: "Serializable",
    });
    expect(mockedAudit).toHaveBeenCalledOnce();
    const { data } = mockedAudit.mock.calls[0][0];
    expect(data).toMatchObject({
      type: "USER_ROLE_CHANGED",
      actorUserId: "su-1",
      targetUserId: "target-1",
      targetEmail: "t@x",
    });
    expect(JSON.stringify(data.payload)).toContain("ARBITER");
    expect(JSON.stringify(data.payload)).toContain("ADMIN");
  });

  test("PATCH name-only change writes USER_UPDATED", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "Old", isSystemAdmin: false,
    });
    mockedUpdate.mockResolvedValue({ id: "target-1", name: "New" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ name: "New" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    const res = await call(PATCH, req, "target-1");

    expect(res.status).toBe(200);
    expect(mockedAudit).toHaveBeenCalledOnce();
    expect(mockedAudit.mock.calls[0][0].data).toMatchObject({
      type: "USER_UPDATED",
      targetUserId: "target-1",
    });
  });

  test("rejected PATCH (403 tier guard) writes no audit row", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { PATCH } = await import("../[id]/route");
    await call(PATCH, req, "target-1");
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  test("DELETE runs in a Serializable transaction and writes USER_DELETED", async () => {
    alsoExists("admin-1", "ADMIN", {
      id: "target-1", role: "ARBITER", email: "t@x", name: "T", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(2);
    mockedDelete.mockResolvedValue({ id: "target-1" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "target-1");

    expect(res.status).toBe(200);
    expect(mockedTransaction).toHaveBeenCalled();
    expect(mockedTransaction.mock.calls[0][1]).toMatchObject({
      isolationLevel: "Serializable",
    });
    expect(mockedAudit).toHaveBeenCalledOnce();
    expect(mockedAudit.mock.calls[0][0].data).toMatchObject({
      type: "USER_DELETED",
      actorUserId: "admin-1",
      targetUserId: "target-1",
      targetEmail: "t@x",
    });
  });

  test("blocked DELETE (last admin) writes no audit row and does not delete", async () => {
    alsoExists("su-1", "SUPER_ADMIN", {
      id: "admin-2", role: "ADMIN", email: "a@x", name: "A", isSystemAdmin: false,
    });
    mockedTournamentCount.mockResolvedValue(0);
    mockedCount.mockResolvedValue(1);

    const req = new Request("http://localhost/api/admin/users/admin-2", { method: "DELETE" });
    const { DELETE } = await import("../[id]/route");
    const res = await call(DELETE, req, "admin-2");

    expect(res.status).toBe(400);
    expect(mockedDelete).not.toHaveBeenCalled();
    expect(mockedAudit).not.toHaveBeenCalled();
  });
});

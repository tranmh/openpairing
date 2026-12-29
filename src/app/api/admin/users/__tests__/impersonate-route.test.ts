import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    adminAuditEvent: { create: vi.fn() },
  },
}));
vi.mock("@/lib/session-cookie", () => ({
  mintAndSetSessionCookie: vi.fn().mockResolvedValue(undefined),
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedMint = vi.mocked(mintAndSetSessionCookie);

type ResShape = { status: number; body: Record<string, unknown> };

function asAdmin(id = "admin-1") {
  mockedAuth.mockResolvedValue({ user: { id } } as never);
  mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
    if (where.id === id) {
      return { id, role: "ADMIN", email: "admin@x", name: "Admin" };
    }
    return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any));
}

beforeEach(() => {
  vi.clearAllMocks();
});

async function call(targetId: string) {
  const { POST } = await import("../[id]/impersonate/route");
  const req = new Request(`http://localhost/api/admin/users/${targetId}/impersonate`, {
    method: "POST",
  });
  return (await POST(req, { params: Promise.resolve({ id: targetId }) })) as unknown as ResShape;
}

describe("POST /api/admin/users/[id]/impersonate", () => {
  test("non-admin caller is rejected with 403", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "u1" } } as never);
    mockedFindUnique.mockResolvedValue({
      id: "u1", role: "ARBITER", email: "a@b", name: "A",
    } as never);

    const res = await call("u2");
    expect(res.status).toBe(403);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("self-impersonation is rejected with 400", async () => {
    asAdmin("admin-1");
    const res = await call("admin-1");
    expect(res.status).toBe(400);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("missing target user is 404", async () => {
    asAdmin();
    // findUnique for self returns admin, second call (target) returns null.
    mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "admin-1") {
        return { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
      }
      return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any));

    const res = await call("missing");
    expect(res.status).toBe(404);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("impersonating another admin is rejected with 403", async () => {
    asAdmin();
    mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "admin-1") {
        return { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
      }
      if (where.id === "admin-2") {
        return { id: "admin-2", role: "ADMIN", email: "admin2@x", name: "Admin 2" };
      }
      return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any));

    const res = await call("admin-2");
    expect(res.status).toBe(403);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("happy path mints a session cookie carrying impersonatedBy", async () => {
    asAdmin();
    mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "admin-1") {
        return { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
      }
      if (where.id === "arbiter-1") {
        return { id: "arbiter-1", role: "ARBITER", email: "a@x", name: "Arbiter" };
      }
      return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any));

    const res = await call("arbiter-1");
    expect(res.status).toBe(200);
    expect(mockedMint).toHaveBeenCalledWith({
      id: "arbiter-1",
      email: "a@x",
      name: "Arbiter",
      role: "ARBITER",
      impersonatedBy: { id: "admin-1", name: "Admin", email: "admin@x" },
    });
  });

  test("happy path writes a USER_IMPERSONATED admin audit event (not just console)", async () => {
    asAdmin();
    mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "admin-1") {
        return { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
      }
      if (where.id === "arbiter-1") {
        return { id: "arbiter-1", role: "ARBITER", email: "a@x", name: "Arbiter" };
      }
      return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any));

    const res = await call("arbiter-1");
    expect(res.status).toBe(200);

    const mockedAudit = vi.mocked(db.adminAuditEvent.create);
    expect(mockedAudit).toHaveBeenCalledOnce();
    expect(mockedAudit.mock.calls[0][0].data).toMatchObject({
      type: "USER_IMPERSONATED",
      actorUserId: "admin-1",
      actorEmail: "admin@x",
      targetUserId: "arbiter-1",
      targetEmail: "a@x",
    });
  });

  test("blocked impersonation (admin-tier target) writes no audit event", async () => {
    asAdmin();
    mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "admin-1") {
        return { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
      }
      if (where.id === "admin-2") {
        return { id: "admin-2", role: "ADMIN", email: "admin2@x", name: "Admin 2" };
      }
      return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any));

    await call("admin-2");
    expect(vi.mocked(db.adminAuditEvent.create)).not.toHaveBeenCalled();
  });

  test("PLAYER target (passwordless user) can be impersonated", async () => {
    asAdmin();
    mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "admin-1") {
        return { id: "admin-1", role: "ADMIN", email: "admin@x", name: "Admin" };
      }
      if (where.id === "player-1") {
        return { id: "player-1", role: "PLAYER", email: "p@x", name: "Player" };
      }
      return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any));

    const res = await call("player-1");
    expect(res.status).toBe(200);
    expect(mockedMint).toHaveBeenCalledWith(
      expect.objectContaining({ id: "player-1", role: "PLAYER" }),
    );
  });
});

describe("POST /api/auth/end-impersonation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("401 when no session at all (caller not authenticated)", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const { POST } = await import("../../../auth/end-impersonation/route");
    const res = (await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(401);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("400 when authenticated but no impersonation in session", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "u1", role: "ARBITER" } } as never);
    const { POST } = await import("../../../auth/end-impersonation/route");
    const res = (await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(400);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("404 when original admin no longer exists", async () => {
    mockedAuth.mockResolvedValue({
      user: {
        id: "target",
        role: "ARBITER",
        email: "t@x",
        name: "T",
        impersonatedBy: { id: "admin-gone", name: "G", email: "g@x" },
      },
    } as never);
    mockedFindUnique.mockResolvedValue(null as never);

    const { POST } = await import("../../../auth/end-impersonation/route");
    const res = (await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(404);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("403 when original user has been demoted from ADMIN", async () => {
    mockedAuth.mockResolvedValue({
      user: {
        id: "target",
        role: "ARBITER",
        email: "t@x",
        name: "T",
        impersonatedBy: { id: "ex-admin", name: "X", email: "x@x" },
      },
    } as never);
    mockedFindUnique.mockResolvedValue({
      id: "ex-admin", email: "x@x", name: "X", role: "ARBITER",
    } as never);

    const { POST } = await import("../../../auth/end-impersonation/route");
    const res = (await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockedMint).not.toHaveBeenCalled();
  });

  test("happy path mints a fresh session for the original admin", async () => {
    mockedAuth.mockResolvedValue({
      user: {
        id: "target",
        role: "ARBITER",
        email: "t@x",
        name: "T",
        impersonatedBy: { id: "admin-1", name: "Admin", email: "admin@x" },
      },
    } as never);
    mockedFindUnique.mockResolvedValue({
      id: "admin-1", email: "admin@x", name: "Admin", role: "ADMIN",
    } as never);

    const { POST } = await import("../../../auth/end-impersonation/route");
    const res = (await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(200);
    expect(mockedMint).toHaveBeenCalledWith({
      id: "admin-1",
      email: "admin@x",
      name: "Admin",
      role: "ADMIN",
    });
  });
});

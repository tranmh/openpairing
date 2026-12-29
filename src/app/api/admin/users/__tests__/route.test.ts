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
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tournament: {
      count: vi.fn(),
    },
    adminAuditEvent: {
      create: vi.fn(),
    },
    // The route runs create + audit inside a transaction; hand the same
    // mocked client back as the tx so the per-model mocks keep working.
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
  };
  return { db };
});
vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn().mockResolvedValue("hashed-temp") },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedFindMany = vi.mocked(db.user.findMany);
const mockedCreate = vi.mocked(db.user.create);

function asAdmin(id = "admin-1", isSystemAdmin = true) {
  mockedAuth.mockResolvedValue({ user: { id } } as never);
  mockedFindUnique.mockImplementation(((async ({ where }: { where: { id?: string } }) => {
    if (where.id === id) {
      return { id, role: "ADMIN", email: "admin@x", name: "Admin", isSystemAdmin };
    }
    return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any));
}

type ResShape = { status: number; body: Record<string, unknown> };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/admin/users", () => {
  test("ARBITER is rejected with 403", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "u1" } } as never);
    mockedFindUnique.mockResolvedValue({
      id: "u1", role: "ARBITER", email: "a@b", name: "A",
    } as never);

    const { GET } = await import("../route");
    const res = (await GET(new Request("http://localhost/api/admin/users"))) as unknown as ResShape;
    expect(res.status).toBe(403);
  });

  test("ADMIN gets the user list ordered by createdAt", async () => {
    asAdmin();
    mockedFindMany.mockResolvedValue([
      { id: "u1", email: "newadmin@example.com", name: "Alice", role: "ADMIN", isSystemAdmin: true, createdAt: new Date("2026-01-01") },
      { id: "u2", email: "b@x", name: "Bob",   role: "ARBITER", isSystemAdmin: false, createdAt: new Date("2026-01-02") },
    ] as never);

    const { GET } = await import("../route");
    const res = (await GET(new Request("http://localhost/api/admin/users"))) as unknown as ResShape;
    expect(res.status).toBe(200);
    expect(mockedFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: "asc" } }),
    );
    const body = res.body as { users: unknown[] };
    expect(body.users).toHaveLength(2);
  });
});

describe("POST /api/admin/users", () => {
  test("creates a user and returns the temp password ONCE", async () => {
    asAdmin();
    mockedCreate.mockResolvedValue({
      id: "new-id", email: "new@example.com", name: "New", role: "ARBITER", isSystemAdmin: false, createdAt: new Date(),
    } as never);

    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "new@example.com", name: "New", role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(201);
    const body = res.body as { user: unknown; tempPassword: string };
    expect(typeof body.tempPassword).toBe("string");
    expect(body.tempPassword.length).toBeGreaterThanOrEqual(12);
  });

  test("rejects when email already exists", async () => {
    asAdmin();
    mockedCreate.mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );

    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "dup@example.com", name: "Dup", role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(409);
  });

  test("rejects invalid role", async () => {
    asAdmin();
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "x@example.com", name: "X", role: "GOD_MODE" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(400);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  test("plain ADMIN can create ARBITER, PLAYER, and VIEWER (manage tier or lower)", async () => {
    asAdmin();
    mockedCreate.mockResolvedValue({
      id: "n1", email: "n@example.com", name: "N", role: "VIEWER", isSystemAdmin: false, createdAt: new Date(),
    } as never);
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "n@example.com", name: "N", role: "VIEWER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(201);
  });

  test("plain ADMIN cannot create a user with role ADMIN (must be SUPER_ADMIN)", async () => {
    asAdmin();
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "ad@example.com", name: "Ad", role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  test("plain ADMIN cannot create a user with role SUPER_ADMIN", async () => {
    asAdmin();
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "su@example.com", name: "Su", role: "SUPER_ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN can create a user with role ADMIN", async () => {
    // Caller is SUPER_ADMIN.
    mockedAuth.mockResolvedValue({ user: { id: "su1" } } as never);
    mockedFindUnique.mockResolvedValue({
      id: "su1", role: "SUPER_ADMIN", email: "su@example.com", name: "Super", isSystemAdmin: true,
    } as never);
    mockedCreate.mockResolvedValue({
      id: "a2", email: "newadmin@example.com", name: "A", role: "ADMIN", isSystemAdmin: false, createdAt: new Date(),
    } as never);
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "newadmin@example.com", name: "A", role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(201);
  });

  test("creating a user writes a USER_CREATED audit row without password material", async () => {
    asAdmin();
    mockedCreate.mockResolvedValue({
      id: "new-id", email: "new@example.com", name: "New", role: "ARBITER", isSystemAdmin: false, createdAt: new Date(),
    } as never);

    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "new@example.com", name: "New", role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(201);

    const mockedAudit = vi.mocked(db.adminAuditEvent.create);
    expect(mockedAudit).toHaveBeenCalledOnce();
    const { data } = mockedAudit.mock.calls[0][0];
    expect(data).toMatchObject({
      type: "USER_CREATED",
      actorUserId: "admin-1",
      targetUserId: "new-id",
      targetEmail: "new@example.com",
    });
    // The temp password / hash must never land in the audit table.
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("hashed-temp");
    expect(serialized.toLowerCase()).not.toContain("password");
  });

  test("rejected creation (403 tier guard) writes no audit row", async () => {
    asAdmin();
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "ad@example.com", name: "Ad", role: "ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    await POST(req);
    expect(vi.mocked(db.adminAuditEvent.create)).not.toHaveBeenCalled();
  });

  test("SUPER_ADMIN can create another SUPER_ADMIN", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "su1" } } as never);
    mockedFindUnique.mockResolvedValue({
      id: "su1", role: "SUPER_ADMIN", email: "su@example.com", name: "Super", isSystemAdmin: true,
    } as never);
    mockedCreate.mockResolvedValue({
      id: "su2", email: "su2@example.com", name: "S2", role: "SUPER_ADMIN", isSystemAdmin: false, createdAt: new Date(),
    } as never);
    const req = new Request("http://localhost/api/admin/users", {
      method: "POST",
      body: JSON.stringify({ email: "su2@example.com", name: "S2", role: "SUPER_ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const { POST } = await import("../route");
    const res = (await POST(req)) as unknown as ResShape;
    expect(res.status).toBe(201);
  });
});

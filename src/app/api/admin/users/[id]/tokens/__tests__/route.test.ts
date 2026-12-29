import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));

const users: Record<string, { id: string; role: string; email: string; name: string }> = {
  admin: { id: "admin", role: "ADMIN", email: "admin@x", name: "Admin" },
  super: { id: "super", role: "SUPER_ADMIN", email: "super@x", name: "Super" },
  arb: { id: "arb", role: "ARBITER", email: "arb@x", name: "Arb" },
  admin2: { id: "admin2", role: "ADMIN", email: "admin2@x", name: "Admin2" },
};

const mockTokenFindMany = vi.fn();
const mockTokenFindFirst = vi.fn();
const mockTokenUpdate = vi.fn();
const mockAuditCreate = vi.fn();

vi.mock("@/lib/db", () => {
  const db = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users[where.id] ?? null,
    },
    apiToken: {
      findMany: (...a: unknown[]) => mockTokenFindMany(...a),
      findFirst: (...a: unknown[]) => mockTokenFindFirst(...a),
      update: (...a: unknown[]) => mockTokenUpdate(...a),
    },
    adminAuditEvent: { create: (...a: unknown[]) => mockAuditCreate(...a) },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return { db };
});

import { resolveApiSession } from "@/lib/api-token/session";
import { GET } from "../route";
import { DELETE } from "../[tokenId]/route";

function as(userKey: keyof typeof users) {
  const u = users[userKey];
  vi.mocked(resolveApiSession).mockResolvedValue({
    kind: "session",
    session: { user: { id: u.id, role: u.role }, expires: "2099-01-01" } as never,
    authKind: "cookie",
  });
}

const tokenRow = {
  id: "tok1",
  name: "CI",
  tokenPrefix: "opk_000000",
  scope: "READ",
  allowDestructive: false,
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
};

const list = (id: string) =>
  GET(new Request(`http://localhost/api/admin/users/${id}/tokens`), {
    params: Promise.resolve({ id }),
  });
const revoke = (id: string, tokenId: string) =>
  DELETE(new Request(`http://localhost/api/admin/users/${id}/tokens/${tokenId}`, { method: "DELETE" }), {
    params: Promise.resolve({ id, tokenId }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mockTokenFindMany.mockResolvedValue([tokenRow]);
  mockTokenFindFirst.mockResolvedValue(tokenRow);
  mockTokenUpdate.mockResolvedValue({ ...tokenRow, revokedAt: new Date() });
});

describe("GET /api/admin/users/[id]/tokens", () => {
  test("403 for non-admins", async () => {
    as("arb");
    const res = await list("arb");
    expect(res.status).toBe(403);
    expect(mockTokenFindMany).not.toHaveBeenCalled();
  });

  test("ADMIN lists a non-admin user's tokens", async () => {
    as("admin");
    const res = await list("arb");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.tokens).toEqual([
      expect.objectContaining({ id: "tok1", prefix: "opk_000000", status: "active" }),
    ]);
    expect(mockTokenFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "arb" } }));
  });

  test("404 for an unknown user", async () => {
    as("admin");
    const res = await list("ghost");
    expect(res.status).toBe(404);
  });

  test("plain ADMIN cannot inspect another admin-tier user", async () => {
    as("admin");
    expect((await list("admin2")).status).toBe(403);
    expect((await list("super")).status).toBe(403);
  });

  test("plain ADMIN may inspect their own tokens", async () => {
    as("admin");
    expect((await list("admin")).status).toBe(200);
  });

  test("SUPER_ADMIN can inspect admin-tier users", async () => {
    as("super");
    expect((await list("admin2")).status).toBe(200);
  });
});

describe("DELETE /api/admin/users/[id]/tokens/[tokenId]", () => {
  test("ADMIN revokes a user's token; audit by:admin with admin actor", async () => {
    as("admin");
    const res = await revoke("arb", "tok1");
    expect(res.status).toBe(200);
    expect((await res.json()).apiToken.status).toBe("revoked");
    expect(mockTokenFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "tok1", userId: "arb" } }),
    );
    const audit = mockAuditCreate.mock.calls[0][0].data;
    expect(audit).toMatchObject({
      type: "API_TOKEN_REVOKED",
      actorUserId: "admin",
      actorEmail: "admin@x",
      targetUserId: "arb",
      targetEmail: "arb@x",
    });
    expect(audit.payload).toMatchObject({ tokenId: "tok1", by: "admin" });
  });

  test("404 when the token belongs to someone else", async () => {
    as("admin");
    mockTokenFindFirst.mockResolvedValue(null);
    const res = await revoke("arb", "tokX");
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("apiError.apiTokenNotFound");
  });

  test("plain ADMIN cannot revoke a SUPER_ADMIN's token", async () => {
    as("admin");
    const res = await revoke("super", "tok1");
    expect(res.status).toBe(403);
    expect(mockTokenUpdate).not.toHaveBeenCalled();
  });

  test("403 for non-admins", async () => {
    as("arb");
    const res = await revoke("arb", "tok1");
    expect(res.status).toBe(403);
  });
});

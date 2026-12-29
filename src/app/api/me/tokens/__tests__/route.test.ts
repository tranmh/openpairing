import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api-token/session", () => ({ resolveApiSession: vi.fn() }));

const mockUserFindUnique = vi.fn();
const mockTokenCount = vi.fn();
const mockTokenCreate = vi.fn();
const mockTokenFindMany = vi.fn();
const mockTokenFindFirst = vi.fn();
const mockTokenUpdate = vi.fn();
const mockAuditCreate = vi.fn();

vi.mock("@/lib/db", () => {
  const db = {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    apiToken: {
      count: (...a: unknown[]) => mockTokenCount(...a),
      create: (...a: unknown[]) => mockTokenCreate(...a),
      findMany: (...a: unknown[]) => mockTokenFindMany(...a),
      findFirst: (...a: unknown[]) => mockTokenFindFirst(...a),
      update: (...a: unknown[]) => mockTokenUpdate(...a),
    },
    adminAuditEvent: { create: (...a: unknown[]) => mockAuditCreate(...a) },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
    $executeRaw: async () => 1,
  };
  return { db };
});

import { resolveApiSession } from "@/lib/api-token/session";
import { GET, POST } from "../route";
import { DELETE } from "../[id]/route";

const USER = { id: "u1", role: "ARBITER", email: "u1@x", name: "U1" };

function asCookie(extra: Record<string, unknown> = {}) {
  vi.mocked(resolveApiSession).mockResolvedValue({
    kind: "session",
    session: { user: { id: USER.id, role: USER.role, ...extra }, expires: "2099-01-01" } as never,
    authKind: "cookie",
  });
}

function asToken(scope: "READ" | "READ_WRITE" = "READ_WRITE") {
  vi.mocked(resolveApiSession).mockResolvedValue({
    kind: "session",
    session: { user: { id: USER.id, role: USER.role }, expires: "2099-01-01" } as never,
    authKind: "token",
    apiToken: { id: "tok-self", scope, allowDestructive: false },
  });
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "tok1",
    name: "Claude",
    tokenPrefix: "opk_a1b2c3",
    scope: "READ",
    allowDestructive: false,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: new Date("2026-11-01T00:00:00Z"),
    ...overrides,
  };
}

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/me/tokens", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockUserFindUnique.mockResolvedValue(USER);
  mockTokenCount.mockResolvedValue(0);
  mockTokenCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
    row({ ...data, id: "new-tok" }),
  );
});

describe("GET /api/me/tokens", () => {
  test("401 when anonymous", async () => {
    vi.mocked(resolveApiSession).mockResolvedValue({ kind: "anonymous" });
    const res = await GET(new Request("http://localhost/api/me/tokens"));
    expect(res.status).toBe(401);
  });

  test("lists only the caller's tokens, never the hash", async () => {
    asCookie();
    mockTokenFindMany.mockResolvedValue([row(), row({ id: "tok2", revokedAt: new Date("2026-11-02") })]);
    const res = await GET(new Request("http://localhost/api/me/tokens"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(mockTokenFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" } }),
    );
    expect(mockTokenFindMany.mock.calls[0][0].select.tokenHash).toBeUndefined();
    expect(json.tokens).toHaveLength(2);
    expect(json.tokens[0]).toMatchObject({ id: "tok1", prefix: "opk_a1b2c3", status: "active" });
    expect(json.tokens[1].status).toBe("revoked");
    expect(JSON.stringify(json)).not.toContain("tokenHash");
  });

  test("works with a token (READ scope suffices)", async () => {
    asToken("READ");
    mockTokenFindMany.mockResolvedValue([]);
    const res = await GET(new Request("http://localhost/api/me/tokens"));
    expect(res.status).toBe(200);
  });
});

describe("POST /api/me/tokens", () => {
  test("creates a token, returns plaintext once, audits API_TOKEN_CREATED", async () => {
    asCookie();
    const res = await post({ name: "Claude", scope: "READ_WRITE", allowDestructive: true, expiresInDays: 30 });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.token).toMatch(/^opk_[0-9a-f]{64}$/);
    expect(json.apiToken).toMatchObject({
      id: "new-tok",
      name: "Claude",
      scope: "READ_WRITE",
      allowDestructive: true,
      status: "active",
    });
    expect(json.apiToken.prefix).toBe(json.token.slice(0, 10));
    const data = mockTokenCreate.mock.calls[0][0].data;
    expect(data.userId).toBe("u1");
    expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.tokenHash).not.toBe(json.token);
    expect(data.expiresAt).toBeInstanceOf(Date);
    expect(mockAuditCreate).toHaveBeenCalledTimes(1);
    const audit = mockAuditCreate.mock.calls[0][0].data;
    expect(audit.type).toBe("API_TOKEN_CREATED");
    expect(audit.actorUserId).toBe("u1");
    expect(audit.targetUserId).toBe("u1");
    expect(audit.payload).toMatchObject({ tokenId: "new-tok", by: "self", scope: "READ_WRITE" });
    expect(JSON.stringify(audit.payload)).not.toContain(json.token);
  });

  test("defaults: READ, no destructive, never expires", async () => {
    asCookie();
    const res = await post({ name: "CI" });
    expect(res.status).toBe(201);
    const data = mockTokenCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ scope: "READ", allowDestructive: false, expiresAt: null });
  });

  test("403 when authenticated by a token", async () => {
    asToken();
    const res = await post({ name: "x" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("apiError.apiTokenCookieOnly");
    expect(mockTokenCreate).not.toHaveBeenCalled();
  });

  test("403 while impersonating", async () => {
    asCookie({ impersonatedBy: { id: "admin", name: "A", email: "a@x" } });
    const res = await post({ name: "x" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("apiError.apiTokenImpersonationDenied");
  });

  test("400 on invalid JSON", async () => {
    asCookie();
    const res = await post("{nope");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("apiError.invalidJson");
  });

  test.each([
    [{ name: "" }],
    [{ name: "x".repeat(81) }],
    [{ name: "x", scope: "ADMIN" }],
    [{ name: "x", expiresInDays: 0 }],
    [{ name: "x", expiresInDays: 366 }],
    [{ name: "x", scope: "READ", allowDestructive: true }],
  ])("400 with details on invalid body %j", async (body) => {
    asCookie();
    const res = await post(body);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("apiError.validationFailed");
    expect(Array.isArray(json.details)).toBe(true);
    expect(mockTokenCreate).not.toHaveBeenCalled();
  });

  test("409 at the active-token cap", async () => {
    asCookie();
    mockTokenCount.mockResolvedValue(25);
    const res = await post({ name: "x" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("apiError.apiTokenLimitReached");
    expect(mockTokenCreate).not.toHaveBeenCalled();
    expect(mockAuditCreate).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/me/tokens/[id]", () => {
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const del = (id: string) => DELETE(new Request(`http://localhost/api/me/tokens/${id}`, { method: "DELETE" }), ctx(id));

  test("revokes an own token and audits by:self", async () => {
    asCookie();
    mockTokenFindFirst.mockResolvedValue(row());
    mockTokenUpdate.mockImplementation(async () => row({ revokedAt: new Date() }));
    const res = await del("tok1");
    expect(res.status).toBe(200);
    expect((await res.json()).apiToken.status).toBe("revoked");
    expect(mockTokenFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "tok1", userId: "u1" } }),
    );
    const audit = mockAuditCreate.mock.calls[0][0].data;
    expect(audit.type).toBe("API_TOKEN_REVOKED");
    expect(audit.payload).toMatchObject({ tokenId: "tok1", by: "self" });
  });

  test("404 for someone else's (or unknown) token", async () => {
    asCookie();
    mockTokenFindFirst.mockResolvedValue(null);
    const res = await del("other");
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("apiError.apiTokenNotFound");
    expect(mockTokenUpdate).not.toHaveBeenCalled();
  });

  test("idempotent on an already revoked token (no second audit)", async () => {
    asCookie();
    mockTokenFindFirst.mockResolvedValue(row({ revokedAt: new Date("2026-11-02") }));
    const res = await del("tok1");
    expect(res.status).toBe(200);
    expect(mockTokenUpdate).not.toHaveBeenCalled();
    expect(mockAuditCreate).not.toHaveBeenCalled();
  });

  test("403 while impersonating; nothing is revoked", async () => {
    asCookie({ impersonatedBy: { id: "admin", name: "A", email: "a@x" } });
    mockTokenFindFirst.mockResolvedValue(row());
    const res = await del("tok1");
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("apiError.apiTokenImpersonationDenied");
    expect(mockTokenFindFirst).not.toHaveBeenCalled();
    expect(mockTokenUpdate).not.toHaveBeenCalled();
    expect(mockAuditCreate).not.toHaveBeenCalled();
  });

  test("a READ_WRITE token may revoke", async () => {
    asToken("READ_WRITE");
    mockTokenFindFirst.mockResolvedValue(row());
    mockTokenUpdate.mockImplementation(async () => row({ revokedAt: new Date() }));
    const res = await del("tok1");
    expect(res.status).toBe(200);
  });
});

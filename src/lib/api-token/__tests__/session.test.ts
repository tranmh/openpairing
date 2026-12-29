import { describe, it, expect, vi, beforeEach } from "vitest";

const mockHeaders = vi.fn();
const mockAuth = vi.fn();
const mockVerify = vi.fn();
const mockTouch = vi.fn();

vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("../verify", () => ({
  verifyApiToken: (...a: unknown[]) => mockVerify(...a),
  touchApiToken: (...a: unknown[]) => mockTouch(...a),
}));

import { requireCookieSession, resolveApiSession } from "../session";

const TOKEN = `opk_${"cd".repeat(32)}`;
const cookieSession = {
  user: { id: "u1", role: "ARBITER", email: "a@example.com", name: "A" },
  expires: "2099-01-01T00:00:00.000Z",
};

function reqHeaders(h: Record<string, string>) {
  return new Headers(h);
}

function verified(overrides: Partial<{ scope: string; allowDestructive: boolean; expiresAt: Date | null }> = {}) {
  return {
    token: {
      id: "tok1",
      name: "CI",
      scope: "READ",
      allowDestructive: false,
      expiresAt: null,
      ...overrides,
    },
    user: { id: "u1", email: "a@example.com", name: "Alice", role: "ARBITER" },
  };
}

function bearer(method: string, path: string) {
  return reqHeaders({
    authorization: `Bearer ${TOKEN}`,
    "x-openpairing-method": method,
    "x-openpairing-path": path,
  });
}

describe("resolveApiSession", () => {
  beforeEach(() => {
    mockHeaders.mockReset();
    mockAuth.mockReset();
    mockVerify.mockReset();
    mockTouch.mockReset();
  });

  it("falls back to auth() outside a request scope", async () => {
    mockHeaders.mockImplementation(() => {
      throw new Error("headers was called outside a request scope");
    });
    mockAuth.mockResolvedValue(cookieSession);
    const r = await resolveApiSession();
    expect(r).toEqual({ kind: "session", session: cookieSession, authKind: "cookie" });
  });

  it("uses the cookie session when no Bearer header is present", async () => {
    mockHeaders.mockResolvedValue(reqHeaders({}));
    mockAuth.mockResolvedValue(cookieSession);
    const r = await resolveApiSession();
    expect(r).toMatchObject({ kind: "session", authKind: "cookie" });
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("is anonymous with neither cookie nor Bearer", async () => {
    mockHeaders.mockResolvedValue(reqHeaders({}));
    mockAuth.mockResolvedValue(null);
    expect(await resolveApiSession()).toEqual({ kind: "anonymous" });
  });

  it("denies an invalid token and never falls back to the cookie", async () => {
    mockHeaders.mockResolvedValue(bearer("GET", "/api/tournaments/t1"));
    mockVerify.mockResolvedValue(null);
    mockAuth.mockResolvedValue(cookieSession);
    expect(await resolveApiSession()).toEqual({
      kind: "denied",
      status: 401,
      errorKey: "apiTokenInvalid",
    });
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("denies a malformed Bearer header", async () => {
    mockHeaders.mockResolvedValue(reqHeaders({ authorization: "Bearer" }));
    mockVerify.mockResolvedValue(null);
    expect(await resolveApiSession()).toMatchObject({ kind: "denied", status: 401 });
  });

  it("denies (401) when the proxy hints are missing", async () => {
    mockHeaders.mockResolvedValue(reqHeaders({ authorization: `Bearer ${TOKEN}` }));
    mockVerify.mockResolvedValue(verified());
    expect(await resolveApiSession()).toEqual({
      kind: "denied",
      status: 401,
      errorKey: "apiTokenInvalid",
    });
  });

  it("refuses cookie-only routes with 403", async () => {
    mockHeaders.mockResolvedValue(bearer("POST", "/api/me/tokens"));
    mockVerify.mockResolvedValue(verified({ scope: "READ_WRITE", allowDestructive: true }));
    expect(await resolveApiSession()).toEqual({
      kind: "denied",
      status: 403,
      errorKey: "apiTokenCookieOnly",
    });
  });

  it("refuses mutations for READ tokens", async () => {
    mockHeaders.mockResolvedValue(bearer("PUT", "/api/tournaments/t1"));
    mockVerify.mockResolvedValue(verified({ scope: "READ" }));
    expect(await resolveApiSession()).toEqual({
      kind: "denied",
      status: 403,
      errorKey: "apiTokenReadOnly",
    });
  });

  it("refuses destructive routes without allowDestructive", async () => {
    mockHeaders.mockResolvedValue(bearer("DELETE", "/api/tournaments/t1"));
    mockVerify.mockResolvedValue(verified({ scope: "READ_WRITE" }));
    expect(await resolveApiSession()).toEqual({
      kind: "denied",
      status: 403,
      errorKey: "apiTokenDestructiveRequired",
    });
  });

  it("allows destructive routes with allowDestructive", async () => {
    mockHeaders.mockResolvedValue(bearer("DELETE", "/api/tournaments/t1"));
    mockVerify.mockResolvedValue(verified({ scope: "READ_WRITE", allowDestructive: true }));
    const r = await resolveApiSession();
    expect(r).toMatchObject({
      kind: "session",
      authKind: "token",
      apiToken: { id: "tok1", scope: "READ_WRITE", allowDestructive: true },
    });
  });

  it("builds a Session-shaped object without impersonation and touches the token", async () => {
    const expiresAt = new Date("2027-01-01T00:00:00Z");
    mockHeaders.mockResolvedValue(bearer("GET", "/api/tournaments/t1"));
    mockVerify.mockResolvedValue(verified({ expiresAt }));
    const r = await resolveApiSession();
    if (r.kind !== "session") throw new Error("expected session");
    expect(r.session).toEqual({
      user: {
        id: "u1",
        email: "a@example.com",
        name: "Alice",
        role: "ARBITER",
        mustChangePassword: false,
      },
      expires: expiresAt.toISOString(),
    });
    expect(r.session.user.impersonatedBy).toBeUndefined();
    expect(mockTouch).toHaveBeenCalledWith("tok1");
    expect(mockVerify).toHaveBeenCalledWith(TOKEN);
  });

  it("does not touch the token on a scope denial", async () => {
    mockHeaders.mockResolvedValue(bearer("POST", "/api/tournaments"));
    mockVerify.mockResolvedValue(verified({ scope: "READ" }));
    await resolveApiSession();
    expect(mockTouch).not.toHaveBeenCalled();
  });
});

describe("requireCookieSession", () => {
  beforeEach(() => {
    mockHeaders.mockReset();
    mockAuth.mockReset();
  });

  it("returns the cookie session when no Bearer is present", async () => {
    mockHeaders.mockResolvedValue(reqHeaders({}));
    mockAuth.mockResolvedValue(cookieSession);
    expect(await requireCookieSession()).toBe(cookieSession);
  });

  it("returns null whenever a Bearer header is present", async () => {
    mockHeaders.mockResolvedValue(reqHeaders({ authorization: `Bearer ${TOKEN}` }));
    mockAuth.mockResolvedValue(cookieSession);
    expect(await requireCookieSession()).toBeNull();
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("falls back to auth() outside a request scope", async () => {
    mockHeaders.mockImplementation(() => {
      throw new Error("outside request scope");
    });
    mockAuth.mockResolvedValue(cookieSession);
    expect(await requireCookieSession()).toBe(cookieSession);
  });
});

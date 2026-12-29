import { describe, it, expect, vi, beforeEach } from "vitest";

const mockVerify = vi.fn();
const mockTouch = vi.fn();
vi.mock("@/lib/api-token/verify", () => ({
  verifyApiToken: (...a: unknown[]) => mockVerify(...a),
  touchApiToken: (...a: unknown[]) => mockTouch(...a),
}));

import { mcpScopesFor, toMcpAuthContext, verifyMcpBearer } from "../auth";

const TOKEN = `opk_${"ef".repeat(32)}`;

function req(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/mcp", { method: "POST", headers });
}

function verified(overrides: Record<string, unknown> = {}) {
  return {
    token: {
      id: "tok1",
      name: "CI",
      scope: "READ_WRITE",
      allowDestructive: true,
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      ...overrides,
    },
    user: { id: "u1", email: "a@x", name: "A", role: "ARBITER" },
  };
}

beforeEach(() => {
  mockVerify.mockReset();
  mockTouch.mockReset();
});

describe("verifyMcpBearer", () => {
  it("returns undefined without a Bearer (anonymous public access)", async () => {
    expect(await verifyMcpBearer(req(), undefined)).toBeUndefined();
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it("throws on a bare Bearer header mcp-handler could not parse", async () => {
    await expect(verifyMcpBearer(req({ authorization: "Bearer" }), undefined)).rejects.toThrow(
      "Invalid API token",
    );
  });

  it("throws (→ 401) for an invalid token without echoing it", async () => {
    mockVerify.mockResolvedValue(null);
    const err = await verifyMcpBearer(req({ authorization: `Bearer ${TOKEN}` }), TOKEN).catch(
      (e: Error) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(TOKEN);
    expect(mockTouch).not.toHaveBeenCalled();
  });

  it("returns AuthInfo with the pinned extra contract", async () => {
    mockVerify.mockResolvedValue(verified());
    const info = await verifyMcpBearer(req({ authorization: `Bearer ${TOKEN}` }), TOKEN);
    expect(info).toEqual({
      token: TOKEN,
      clientId: "tok1",
      scopes: ["read", "write", "destructive"],
      expiresAt: Math.floor(new Date("2027-01-01T00:00:00Z").getTime() / 1000),
      extra: {
        token: TOKEN,
        tokenId: "tok1",
        userId: "u1",
        email: "a@x",
        role: "ARBITER",
        scope: "READ_WRITE",
        allowDestructive: true,
      },
    });
    expect(mockTouch).toHaveBeenCalledWith("tok1");
  });

  it("omits expiresAt for never-expiring tokens", async () => {
    mockVerify.mockResolvedValue(verified({ expiresAt: null, scope: "READ", allowDestructive: false }));
    const info = await verifyMcpBearer(req(), TOKEN);
    expect(info?.expiresAt).toBeUndefined();
    expect(info?.scopes).toEqual(["read"]);
  });
});

describe("mcpScopesFor", () => {
  it("never grants destructive without write", () => {
    expect(mcpScopesFor("READ", true)).toEqual(["read"]);
    expect(mcpScopesFor("READ_WRITE", false)).toEqual(["read", "write"]);
  });
});

describe("toMcpAuthContext", () => {
  const extra = {
    token: TOKEN,
    tokenId: "tok1",
    userId: "u1",
    email: "a@x",
    role: "ADMIN",
    scope: "READ",
    allowDestructive: false,
  };

  it("returns null for anonymous calls", () => {
    expect(toMcpAuthContext(undefined)).toBeNull();
    expect(toMcpAuthContext({ token: "x", clientId: "c", scopes: [] })).toBeNull();
  });

  it("parses a valid extra", () => {
    expect(toMcpAuthContext({ token: TOKEN, clientId: "tok1", scopes: ["read"], extra })).toEqual(extra);
  });

  it("rejects a tampered or incomplete extra", () => {
    const base = { token: TOKEN, clientId: "tok1", scopes: ["read"] };
    expect(toMcpAuthContext({ ...base, extra: { ...extra, role: "GOD" } })).toBeNull();
    expect(toMcpAuthContext({ ...base, extra: { ...extra, scope: "ALL" } })).toBeNull();
    expect(toMcpAuthContext({ ...base, extra: { ...extra, allowDestructive: "yes" } })).toBeNull();
    const { tokenId: _omit, ...missing } = extra;
    void _omit;
    expect(toMcpAuthContext({ ...base, extra: missing })).toBeNull();
  });
});

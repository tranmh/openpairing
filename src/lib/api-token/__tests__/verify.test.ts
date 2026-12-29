import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindUnique = vi.fn();
const mockUpdateMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    apiToken: {
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      updateMany: (...a: unknown[]) => mockUpdateMany(...a),
    },
  },
}));

import {
  TOUCH_THROTTLE_MS,
  resetTouchThrottleForTests,
  touchApiToken,
  verifyApiToken,
} from "../verify";
import { hashApiToken } from "../token";

const PLAINTEXT = `opk_${"ab".repeat(32)}`;
const now = new Date("2026-11-07T12:00:00Z");

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "tok1",
    name: "CI",
    scope: "READ_WRITE",
    allowDestructive: false,
    expiresAt: null,
    revokedAt: null,
    user: {
      id: "u1",
      email: "a@example.com",
      name: "Alice",
      role: "ARBITER",
      mustChangePassword: false,
    },
    ...overrides,
  };
}

describe("verifyApiToken", () => {
  beforeEach(() => {
    mockFindUnique.mockReset();
  });

  it("rejects malformed input without touching the DB", async () => {
    expect(await verifyApiToken("nope", now)).toBeNull();
    expect(await verifyApiToken(null, now)).toBeNull();
    expect(await verifyApiToken(`opk_${"z".repeat(64)}`, now)).toBeNull();
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("looks the token up by hash only", async () => {
    mockFindUnique.mockResolvedValue(row());
    const v = await verifyApiToken(PLAINTEXT, now);
    expect(mockFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashApiToken(PLAINTEXT) } }),
    );
    expect(v).toEqual({
      token: { id: "tok1", name: "CI", scope: "READ_WRITE", allowDestructive: false, expiresAt: null },
      user: { id: "u1", email: "a@example.com", name: "Alice", role: "ARBITER" },
    });
  });

  it("returns null for unknown tokens", async () => {
    mockFindUnique.mockResolvedValue(null);
    expect(await verifyApiToken(PLAINTEXT, now)).toBeNull();
  });

  it("returns null for revoked tokens", async () => {
    mockFindUnique.mockResolvedValue(row({ revokedAt: new Date("2026-11-01") }));
    expect(await verifyApiToken(PLAINTEXT, now)).toBeNull();
  });

  it("returns null for expired tokens", async () => {
    mockFindUnique.mockResolvedValue(row({ expiresAt: new Date("2026-11-07T11:59:59Z") }));
    expect(await verifyApiToken(PLAINTEXT, now)).toBeNull();
  });

  it("accepts a token that expires in the future", async () => {
    mockFindUnique.mockResolvedValue(row({ expiresAt: new Date("2026-12-01") }));
    expect(await verifyApiToken(PLAINTEXT, now)).not.toBeNull();
  });

  it("returns null when the owner must change their password", async () => {
    mockFindUnique.mockResolvedValue(
      row({ user: { ...row().user, mustChangePassword: true } }),
    );
    expect(await verifyApiToken(PLAINTEXT, now)).toBeNull();
  });

  it("returns null when the owner is missing", async () => {
    mockFindUnique.mockResolvedValue(row({ user: null }));
    expect(await verifyApiToken(PLAINTEXT, now)).toBeNull();
  });
});

describe("touchApiToken", () => {
  beforeEach(() => {
    mockUpdateMany.mockReset();
    mockUpdateMany.mockResolvedValue({ count: 1 });
    resetTouchThrottleForTests();
  });

  it("writes at most once per throttle window per token", () => {
    touchApiToken("tok1", now);
    touchApiToken("tok1", new Date(now.getTime() + 1000));
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    const arg = mockUpdateMany.mock.calls[0][0];
    expect(arg.where.id).toBe("tok1");
    expect(arg.where.OR).toEqual([
      { lastUsedAt: null },
      { lastUsedAt: { lt: new Date(now.getTime() - TOUCH_THROTTLE_MS) } },
    ]);
    expect(arg.data).toEqual({ lastUsedAt: now });

    touchApiToken("tok1", new Date(now.getTime() + TOUCH_THROTTLE_MS));
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
  });

  it("throttles per token id", () => {
    touchApiToken("tok1", now);
    touchApiToken("tok2", now);
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
  });

  it("swallows DB errors", async () => {
    mockUpdateMany.mockRejectedValue(new Error("db down"));
    expect(() => touchApiToken("tok3", now)).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});

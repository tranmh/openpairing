import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock db
const mockFindUnique = vi.fn();
const mockTokenFindUnique = vi.fn();
const mockTokenDelete = vi.fn();
const mockTokenDeleteMany = vi.fn();
const mockTokenCount = vi.fn();
const mockTokenCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
    },
    passwordResetToken: {
      count: (...args: unknown[]) => mockTokenCount(...args),
      deleteMany: (...args: unknown[]) => mockTokenDeleteMany(...args),
      create: (...args: unknown[]) => mockTokenCreate(...args),
      findUnique: (...args: unknown[]) => mockTokenFindUnique(...args),
      delete: (...args: unknown[]) => mockTokenDelete(...args),
    },
  },
}));

vi.mock("../magic-link", () => ({
  generateToken: vi.fn().mockReturnValue("mock-raw-token"),
  hashToken: vi.fn().mockReturnValue("mock-hashed-token"),
}));

import {
  createPasswordResetToken,
  createPasswordResetTokenForAdmin,
  consumePasswordResetToken,
} from "../password-reset";

describe("password-reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenDeleteMany.mockResolvedValue({ count: 0 });
    mockTokenCount.mockResolvedValue(0);
    mockTokenCreate.mockResolvedValue({});
  });

  describe("createPasswordResetToken", () => {
    it("returns null for non-existent user (no info leak)", async () => {
      mockFindUnique.mockResolvedValue(null);

      const result = await createPasswordResetToken("unknown@example.com");
      expect(result).toBeNull();
    });

    it("returns null for ADMIN user (admin self-service goes through admin tooling)", async () => {
      mockFindUnique.mockResolvedValue({ role: "ADMIN" });

      const result = await createPasswordResetToken("admin@example.com");
      expect(result).toBeNull();
    });

    it("returns null for SUPER_ADMIN user (admin-tier mailboxes never get a public reset)", async () => {
      // The public path must treat SUPER_ADMIN the same as ADMIN.
      // Otherwise an anonymous attacker can probe whether a known address
      // is the super-admin bootstrap by observing whether a reset email
      // lands. Token creation MUST NOT happen.
      mockFindUnique.mockResolvedValue({ role: "SUPER_ADMIN" });

      const result = await createPasswordResetToken("super@example.com");
      expect(result).toBeNull();
      expect(mockTokenCreate).not.toHaveBeenCalled();
    });

    it("creates token for PLAYER user (PLAYER has a password just like ARBITER)", async () => {
      mockFindUnique.mockResolvedValue({ role: "PLAYER" });

      const result = await createPasswordResetToken("player@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
      expect(mockTokenCreate).toHaveBeenCalledOnce();
    });

    it("creates token for VIEWER user (VIEWER sits in the PLAYER bucket per role-separation plan)", async () => {
      // docs/plans/role-separation.md: "the auth helpers ... treat it the
      // same as PLAYER". Only the admin tier is excluded from the public
      // reset path (probe protection); every non-admin role with a password
      // may self-serve.
      mockFindUnique.mockResolvedValue({ role: "VIEWER" });

      const result = await createPasswordResetToken("viewer@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
      expect(mockTokenCreate).toHaveBeenCalledOnce();
    });

    it("creates token for ARBITER user", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });

      const result = await createPasswordResetToken("arbiter@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
      expect(mockTokenCreate).toHaveBeenCalledOnce();

      const createArg = mockTokenCreate.mock.calls[0][0];
      expect(createArg.data.email).toBe("arbiter@example.com");
      expect(createArg.data.tokenHash).toBe("mock-hashed-token");
      expect(createArg.data.expiresAt).toBeInstanceOf(Date);
    });

    it("normalizes email to lowercase and trimmed", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });

      await createPasswordResetToken("  Arbiter@EXAMPLE.com  ");

      expect(mockFindUnique).toHaveBeenCalledWith({
        where: { email: "arbiter@example.com" },
        select: { role: true },
      });
    });

    it("returns error when rate limited (3+ tokens in last hour)", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });
      mockTokenCount.mockResolvedValue(3);

      const result = await createPasswordResetToken("arbiter@example.com");
      expect(result).toEqual({ error: expect.stringContaining("Too many") });
      expect(mockTokenCreate).not.toHaveBeenCalled();
    });

    it("allows token when under rate limit", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });
      mockTokenCount.mockResolvedValue(2);

      const result = await createPasswordResetToken("arbiter@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
    });

    it("cleans up expired tokens before rate limiting", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });
      mockTokenCount.mockResolvedValue(0);

      await createPasswordResetToken("arbiter@example.com");

      // deleteMany should be called before count
      expect(mockTokenDeleteMany).toHaveBeenCalledOnce();
      const deleteArg = mockTokenDeleteMany.mock.calls[0][0];
      expect(deleteArg.where.email).toBe("arbiter@example.com");
      expect(deleteArg.where.expiresAt).toBeDefined();
    });

    it("sets token expiry to 1 hour from now", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });

      const before = Date.now();
      await createPasswordResetToken("arbiter@example.com");
      const after = Date.now();

      const createArg = mockTokenCreate.mock.calls[0][0];
      const expiresAt = createArg.data.expiresAt.getTime();

      // Should be ~1 hour from now (allowing 1 second tolerance)
      expect(expiresAt).toBeGreaterThanOrEqual(before + 60 * 60 * 1000 - 1000);
      expect(expiresAt).toBeLessThanOrEqual(after + 60 * 60 * 1000 + 1000);
    });

    it("handles empty email string", async () => {
      mockFindUnique.mockResolvedValue(null);

      const result = await createPasswordResetToken("");
      expect(result).toBeNull();
    });

    it("handles email with only whitespace", async () => {
      mockFindUnique.mockResolvedValue(null);

      const result = await createPasswordResetToken("   ");
      expect(result).toBeNull();
      // Should look up empty-string email after trim
      expect(mockFindUnique).toHaveBeenCalledWith({
        where: { email: "" },
        select: { role: true },
      });
    });
  });

  describe("createPasswordResetTokenForAdmin", () => {
    it("returns null for non-existent user", async () => {
      mockFindUnique.mockResolvedValue(null);
      const result = await createPasswordResetTokenForAdmin("nobody@example.com");
      expect(result).toBeNull();
      expect(mockTokenCreate).not.toHaveBeenCalled();
    });

    it("issues a token for PLAYER targets (PLAYER has a password just like ARBITER)", async () => {
      mockFindUnique.mockResolvedValue({ role: "PLAYER" });
      const result = await createPasswordResetTokenForAdmin("player@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
      expect(mockTokenCreate).toHaveBeenCalledOnce();
    });

    it("issues a token for ADMIN targets (unlike the public path)", async () => {
      mockFindUnique.mockResolvedValue({ role: "ADMIN" });
      const result = await createPasswordResetTokenForAdmin("admin@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
      expect(mockTokenCreate).toHaveBeenCalledOnce();
    });

    it("issues a token for ARBITER targets", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });
      const result = await createPasswordResetTokenForAdmin("arb@example.com");
      expect(result).toEqual({ token: "mock-raw-token" });
    });

    it("rate-limits at 3 tokens per hour", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });
      mockTokenCount.mockResolvedValue(3);
      const result = await createPasswordResetTokenForAdmin("arb@example.com");
      expect(result).toEqual({ error: expect.any(String) });
      expect(mockTokenCreate).not.toHaveBeenCalled();
    });

    it("normalizes email (lowercase + trim) before lookup", async () => {
      mockFindUnique.mockResolvedValue({ role: "ARBITER" });
      await createPasswordResetTokenForAdmin("  Arb@Example.Com  ");
      expect(mockFindUnique).toHaveBeenCalledWith({
        where: { email: "arb@example.com" },
        select: { role: true },
      });
    });
  });

  describe("consumePasswordResetToken", () => {
    it("returns null for non-existent token", async () => {
      mockTokenFindUnique.mockResolvedValue(null);

      const result = await consumePasswordResetToken("bad-token");
      expect(result).toBeNull();
      expect(mockTokenDelete).not.toHaveBeenCalled();
    });

    it("returns email and deletes token for valid token", async () => {
      const futureDate = new Date(Date.now() + 60 * 60 * 1000);
      mockTokenFindUnique.mockResolvedValue({
        id: "token-1",
        email: "arbiter@example.com",
        expiresAt: futureDate,
      });

      const result = await consumePasswordResetToken("valid-token");
      expect(result).toEqual({ email: "arbiter@example.com" });
      expect(mockTokenDelete).toHaveBeenCalledWith({ where: { id: "token-1" } });
    });

    it("returns null for expired token and still deletes it", async () => {
      const pastDate = new Date(Date.now() - 60 * 1000);
      mockTokenFindUnique.mockResolvedValue({
        id: "token-2",
        email: "arbiter@example.com",
        expiresAt: pastDate,
      });

      const result = await consumePasswordResetToken("expired-token");
      expect(result).toBeNull();
      // Token should still be deleted (single-use, consumed even if expired)
      expect(mockTokenDelete).toHaveBeenCalledWith({ where: { id: "token-2" } });
    });

    it("token is single-use — deleted after consumption", async () => {
      const futureDate = new Date(Date.now() + 60 * 60 * 1000);
      mockTokenFindUnique.mockResolvedValue({
        id: "token-3",
        email: "user@example.com",
        expiresAt: futureDate,
      });

      await consumePasswordResetToken("some-token");

      expect(mockTokenDelete).toHaveBeenCalledOnce();
    });

    it("returns null for token that just expired (boundary)", async () => {
      // Token with expiresAt exactly now (just past)
      const justExpired = new Date(Date.now() - 1);
      mockTokenFindUnique.mockResolvedValue({
        id: "token-4",
        email: "arbiter@example.com",
        expiresAt: justExpired,
      });

      const result = await consumePasswordResetToken("boundary-token");
      expect(result).toBeNull();
    });

    it("returns email for token about to expire (boundary)", async () => {
      // Token with expiresAt 1 second from now
      const aboutToExpire = new Date(Date.now() + 1000);
      mockTokenFindUnique.mockResolvedValue({
        id: "token-5",
        email: "arbiter@example.com",
        expiresAt: aboutToExpire,
      });

      const result = await consumePasswordResetToken("almost-expired-token");
      expect(result).toEqual({ email: "arbiter@example.com" });
    });
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

// Stable secret for the entire test file. portal-auth reads
// NEXTAUTH_SECRET on every read/write, so we set it here and use the
// same value to forge / sign payloads in the assertions below.
const TEST_SECRET = "test-secret-deadbeef-cafebabe";
process.env.NEXTAUTH_SECRET = TEST_SECRET;

/** Mirror of portal-auth's signing convention so tests can construct valid cookies. */
function signedCookie(payload: object): string {
  const json = JSON.stringify(payload);
  const sig = crypto
    .createHmac("sha256", TEST_SECRET)
    .update(json)
    .digest("base64url");
  return `${Buffer.from(json).toString("base64url")}.${sig}`;
}

// Mock next/headers cookies
const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
};

vi.mock("next/headers", () => ({
  cookies: vi.fn(() => Promise.resolve(mockCookieStore)),
}));

// Mock magic-link module
vi.mock("../magic-link", () => ({
  verifyMagicLinkToken: vi.fn(),
}));

describe("portal-auth", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getPortalEmail", () => {
    it("returns null when cookie is missing", async () => {
      mockCookieStore.get.mockReturnValue(undefined);

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns null when cookie has malformed JSON", async () => {
      mockCookieStore.get.mockReturnValue({ value: "not-json{{{" });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns null for an unsigned plaintext-JSON cookie (forgery)", async () => {
      // Security regression guard: previously the cookie was just JSON, so
      // anyone who knew a victim's email + tournament id could forge a 24h
      // session by pasting the cookie. With HMAC signing, a payload that
      // arrives unsigned (or signed with the wrong secret) must be rejected.
      const future = new Date(Date.now() + 86400000).toISOString();
      mockCookieStore.get.mockReturnValue({
        value: JSON.stringify({ email: "victim@example.com", expires: future }),
      });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns null for a signed cookie whose signature was tampered", async () => {
      const future = new Date(Date.now() + 86400000).toISOString();
      const valid = signedCookie({ email: "victim@example.com", expires: future });
      // Flip a byte in the signature segment.
      const [body, sig] = valid.split(".");
      const tampered = sig.slice(0, -1) + (sig.endsWith("a") ? "b" : "a");
      mockCookieStore.get.mockReturnValue({ value: `${body}.${tampered}` });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns null when cookie is expired", async () => {
      const expired = new Date(Date.now() - 1000).toISOString();
      mockCookieStore.get.mockReturnValue({
        value: signedCookie({ email: "test@example.com", expires: expired }),
      });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns null when email field is missing", async () => {
      const future = new Date(Date.now() + 86400000).toISOString();
      mockCookieStore.get.mockReturnValue({
        value: signedCookie({ expires: future }),
      });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns null when expires field is missing", async () => {
      mockCookieStore.get.mockReturnValue({
        value: signedCookie({ email: "test@example.com" }),
      });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBeNull();
    });

    it("returns email when cookie is valid", async () => {
      const future = new Date(Date.now() + 86400000).toISOString();
      mockCookieStore.get.mockReturnValue({
        value: signedCookie({ email: "test@example.com", expires: future }),
      });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBe("test@example.com");
    });

    it("normalizes email to lowercase and trims whitespace", async () => {
      const future = new Date(Date.now() + 86400000).toISOString();
      mockCookieStore.get.mockReturnValue({
        value: signedCookie({ email: "  Test@Example.COM  ", expires: future }),
      });

      const { getPortalEmail } = await import("../portal-auth");
      const result = await getPortalEmail("tournament-123");
      expect(result).toBe("test@example.com");
    });

    it("uses tournament-specific cookie name", async () => {
      mockCookieStore.get.mockReturnValue(undefined);

      const { getPortalEmail } = await import("../portal-auth");
      await getPortalEmail("my-tournament-id");
      expect(mockCookieStore.get).toHaveBeenCalledWith(
        "__portal_my-tournament-id"
      );
    });
  });

  describe("setPortalCookie", () => {
    it("sets httpOnly cookie with correct structure and a valid HMAC signature", async () => {
      const { setPortalCookie } = await import("../portal-auth");
      await setPortalCookie("tournament-123", "test@example.com");

      expect(mockCookieStore.set).toHaveBeenCalledWith(
        "__portal_tournament-123",
        expect.any(String),
        expect.objectContaining({
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 86400,
        })
      );

      // Cookie value is `<b64url(json)>.<b64url(hmac)>`. Verify both halves.
      const written = mockCookieStore.set.mock.calls[0][1] as string;
      const [body, sig] = written.split(".");
      expect(body).toBeTruthy();
      expect(sig).toBeTruthy();
      const decoded = JSON.parse(Buffer.from(body, "base64url").toString());
      expect(decoded.email).toBe("test@example.com");
      expect(decoded.expires).toBeDefined();

      const expected = crypto
        .createHmac("sha256", TEST_SECRET)
        .update(JSON.stringify(decoded))
        .digest("base64url");
      expect(sig).toBe(expected);
    });
  });

  /**
   * Regression: NextAuth v5 reads `AUTH_SECRET` first, then falls back to
   * `NEXTAUTH_SECRET` (see node_modules/next-auth/lib/env.js). The portal
   * cookie must follow the same convention or any environment configured
   * with only `AUTH_SECRET` (the v5 default) will silently fail to mint
   * or verify portal cookies.
   */
  describe("AUTH_SECRET / NEXTAUTH_SECRET parity (next-auth v5)", () => {
    it("reads cookie when only AUTH_SECRET is set (no NEXTAUTH_SECRET)", async () => {
      const ALT_SECRET = "alt-auth-secret-xyz";
      const previous = process.env.NEXTAUTH_SECRET;
      delete process.env.NEXTAUTH_SECRET;
      process.env.AUTH_SECRET = ALT_SECRET;

      try {
        const future = new Date(Date.now() + 86400000).toISOString();
        const json = JSON.stringify({
          email: "v5@example.com",
          expires: future,
        });
        const sig = crypto
          .createHmac("sha256", ALT_SECRET)
          .update(json)
          .digest("base64url");
        const cookieValue = `${Buffer.from(json).toString("base64url")}.${sig}`;
        mockCookieStore.get.mockReturnValue({ value: cookieValue });

        const mod = await import("../portal-auth");
        const result = await mod.getPortalEmail("tournament-v5");
        expect(result).toBe("v5@example.com");
      } finally {
        delete process.env.AUTH_SECRET;
        if (previous !== undefined) process.env.NEXTAUTH_SECRET = previous;
      }
    });

    it("mints cookie using AUTH_SECRET when NEXTAUTH_SECRET is unset", async () => {
      const ALT_SECRET = "alt-auth-secret-mint";
      const previous = process.env.NEXTAUTH_SECRET;
      delete process.env.NEXTAUTH_SECRET;
      process.env.AUTH_SECRET = ALT_SECRET;

      try {
        const mod = await import("../portal-auth");
        await mod.setPortalCookie("tournament-mint-v5", "mint@example.com");

        const calls = mockCookieStore.set.mock.calls;
        const lastCall = calls[calls.length - 1];
        const written = lastCall[1] as string;
        const [body, sig] = written.split(".");
        const decoded = JSON.parse(Buffer.from(body, "base64url").toString());
        const expected = crypto
          .createHmac("sha256", ALT_SECRET)
          .update(JSON.stringify(decoded))
          .digest("base64url");
        expect(sig).toBe(expected);
      } finally {
        delete process.env.AUTH_SECRET;
        if (previous !== undefined) process.env.NEXTAUTH_SECRET = previous;
      }
    });
  });
});

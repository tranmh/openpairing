import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

// Covers the portal-auth surfaces the main suite (portal-auth.test.ts) does
// not touch: getPortalPlayerId / getPortalUserId, the three cookie setters'
// flags, the verify-and-set composites, cross-payload-type confusion, and
// fail-closed behavior when no HMAC secret is configured at all.

const TEST_SECRET = "portal-cookies-test-secret";
process.env.NEXTAUTH_SECRET = TEST_SECRET;

function signedCookie(payload: object, secret = TEST_SECRET): string {
  const json = JSON.stringify(payload);
  const sig = crypto.createHmac("sha256", secret).update(json).digest("base64url");
  return `${Buffer.from(json).toString("base64url")}.${sig}`;
}

const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
};

vi.mock("next/headers", () => ({
  cookies: vi.fn(() => Promise.resolve(mockCookieStore)),
}));

const mockVerifyMagicLinkToken = vi.fn();
const mockVerifyWalkInToken = vi.fn();
vi.mock("../magic-link", () => ({
  verifyMagicLinkToken: (...args: unknown[]) => mockVerifyMagicLinkToken(...args),
  verifyWalkInToken: (...args: unknown[]) => mockVerifyWalkInToken(...args),
}));

const FUTURE = () => new Date(Date.now() + 86_400_000).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXTAUTH_SECRET = TEST_SECRET;
  delete process.env.AUTH_SECRET;
});

describe("getPortalPlayerId / getPortalUserId", () => {
  it("returns the playerId from a valid signed walk-in cookie", async () => {
    mockCookieStore.get.mockReturnValue({
      value: signedCookie({ playerId: "pl-1", expires: FUTURE() }),
    });
    const { getPortalPlayerId } = await import("../portal-auth");
    expect(await getPortalPlayerId("t-1")).toBe("pl-1");
    expect(mockCookieStore.get).toHaveBeenCalledWith("__portal_t-1");
  });

  it("returns the userId from a valid signed user cookie", async () => {
    mockCookieStore.get.mockReturnValue({
      value: signedCookie({ userId: "u-1", expires: FUTURE() }),
    });
    const { getPortalUserId } = await import("../portal-auth");
    expect(await getPortalUserId("t-1")).toBe("u-1");
  });

  it("cross-type confusion: an email-only cookie yields no playerId and no userId", async () => {
    mockCookieStore.get.mockReturnValue({
      value: signedCookie({ email: "p@example.com", expires: FUTURE() }),
    });
    const { getPortalPlayerId, getPortalUserId } = await import("../portal-auth");
    expect(await getPortalPlayerId("t-1")).toBeNull();
    expect(await getPortalUserId("t-1")).toBeNull();
  });

  it("cross-type confusion: a playerId-only cookie yields no email", async () => {
    mockCookieStore.get.mockReturnValue({
      value: signedCookie({ playerId: "pl-1", expires: FUTURE() }),
    });
    const { getPortalEmail } = await import("../portal-auth");
    expect(await getPortalEmail("t-1")).toBeNull();
  });

  it("rejects an expired walk-in cookie", async () => {
    mockCookieStore.get.mockReturnValue({
      value: signedCookie({
        playerId: "pl-1",
        expires: new Date(Date.now() - 1000).toISOString(),
      }),
    });
    const { getPortalPlayerId } = await import("../portal-auth");
    expect(await getPortalPlayerId("t-1")).toBeNull();
  });

  it("rejects a tampered walk-in cookie (signature flip)", async () => {
    const valid = signedCookie({ playerId: "pl-1", expires: FUTURE() });
    const [body, sig] = valid.split(".");
    const tampered = sig.slice(0, -1) + (sig.endsWith("a") ? "b" : "a");
    mockCookieStore.get.mockReturnValue({ value: `${body}.${tampered}` });
    const { getPortalPlayerId } = await import("../portal-auth");
    expect(await getPortalPlayerId("t-1")).toBeNull();
  });
});

describe("cookie setters — flags and payload", () => {
  const EXPECTED_FLAGS = {
    httpOnly: true,
    // NODE_ENV is "test" here: `secure` must mirror the production gate,
    // i.e. false outside production (same convention as auth.ts cookies).
    secure: false,
    sameSite: "lax",
    maxAge: 86400,
    path: "/",
  };

  it("setPortalWalkInCookie writes a signed playerId payload with the standard flags", async () => {
    const { setPortalWalkInCookie } = await import("../portal-auth");
    await setPortalWalkInCookie("t-9", "pl-7");

    const [name, value, opts] = mockCookieStore.set.mock.calls[0];
    expect(name).toBe("__portal_t-9");
    expect(opts).toEqual(EXPECTED_FLAGS);

    const [body, sig] = (value as string).split(".");
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(decoded.playerId).toBe("pl-7");
    expect(decoded.email).toBeUndefined();
    const expected = crypto
      .createHmac("sha256", TEST_SECRET)
      .update(JSON.stringify(decoded))
      .digest("base64url");
    expect(sig).toBe(expected);
  });

  it("setPortalUserCookie writes a signed userId payload with the standard flags", async () => {
    const { setPortalUserCookie } = await import("../portal-auth");
    await setPortalUserCookie("t-9", "u-7");

    const [name, value, opts] = mockCookieStore.set.mock.calls[0];
    expect(name).toBe("__portal_t-9");
    expect(opts).toEqual(EXPECTED_FLAGS);

    const [body] = (value as string).split(".");
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(decoded.userId).toBe("u-7");
    expect(decoded.email).toBeUndefined();
    expect(decoded.playerId).toBeUndefined();
  });

  it("setPortalCookie pins secure=false outside production (full flag set)", async () => {
    const { setPortalCookie } = await import("../portal-auth");
    await setPortalCookie("t-9", "p@example.com");
    const opts = mockCookieStore.set.mock.calls[0][2];
    expect(opts).toEqual(EXPECTED_FLAGS);
  });

  it("cookie expiry payload is ~24h from now (COOKIE_MAX_AGE)", async () => {
    const before = Date.now();
    const { setPortalCookie } = await import("../portal-auth");
    await setPortalCookie("t-9", "p@example.com");
    const after = Date.now();

    const [body] = (mockCookieStore.set.mock.calls[0][1] as string).split(".");
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString());
    const expires = new Date(decoded.expires).getTime();
    expect(expires).toBeGreaterThanOrEqual(before + 24 * 60 * 60 * 1000 - 1000);
    expect(expires).toBeLessThanOrEqual(after + 24 * 60 * 60 * 1000 + 1000);
  });
});

describe("verifyAndSetCookie / verifyAndSetWalkInCookie", () => {
  it("verifyAndSetCookie sets the portal cookie for the token's tournament and returns the result", async () => {
    mockVerifyMagicLinkToken.mockResolvedValue({
      email: "p@example.com",
      tournamentId: "t-from-token",
    });
    const { verifyAndSetCookie } = await import("../portal-auth");

    const result = await verifyAndSetCookie("raw-token");
    expect(mockVerifyMagicLinkToken).toHaveBeenCalledWith("raw-token");
    expect(result).toEqual({ email: "p@example.com", tournamentId: "t-from-token" });

    const [name, value] = mockCookieStore.set.mock.calls[0];
    expect(name).toBe("__portal_t-from-token");
    const decoded = JSON.parse(
      Buffer.from((value as string).split(".")[0], "base64url").toString(),
    );
    expect(decoded.email).toBe("p@example.com");
  });

  it("verifyAndSetCookie returns null and sets NO cookie for an invalid token", async () => {
    mockVerifyMagicLinkToken.mockResolvedValue(null);
    const { verifyAndSetCookie } = await import("../portal-auth");

    expect(await verifyAndSetCookie("bad-token")).toBeNull();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });

  it("verifyAndSetWalkInCookie sets the walk-in cookie bound to the token's player and tournament", async () => {
    mockVerifyWalkInToken.mockResolvedValue({
      playerId: "pl-3",
      tournamentId: "t-w",
    });
    const { verifyAndSetWalkInCookie } = await import("../portal-auth");

    const result = await verifyAndSetWalkInCookie("raw-token");
    expect(result).toEqual({ playerId: "pl-3", tournamentId: "t-w" });

    const [name, value] = mockCookieStore.set.mock.calls[0];
    expect(name).toBe("__portal_t-w");
    const decoded = JSON.parse(
      Buffer.from((value as string).split(".")[0], "base64url").toString(),
    );
    expect(decoded.playerId).toBe("pl-3");
  });

  it("verifyAndSetWalkInCookie returns null and sets NO cookie for an invalid slip", async () => {
    mockVerifyWalkInToken.mockResolvedValue(null);
    const { verifyAndSetWalkInCookie } = await import("../portal-auth");

    expect(await verifyAndSetWalkInCookie("bad-token")).toBeNull();
    expect(mockCookieStore.set).not.toHaveBeenCalled();
  });
});

describe("fail-closed when no secret is configured", () => {
  it("reads return null (never accept) when AUTH_SECRET and NEXTAUTH_SECRET are both unset", async () => {
    delete process.env.NEXTAUTH_SECRET;
    delete process.env.AUTH_SECRET;
    try {
      // A structurally valid, correctly signed cookie (signed with SOME
      // secret) must still be rejected — the server has nothing to verify
      // against and must not guess.
      mockCookieStore.get.mockReturnValue({
        value: signedCookie({ email: "p@example.com", expires: FUTURE() }, "any"),
      });
      const { getPortalEmail, getPortalPlayerId, getPortalUserId } = await import(
        "../portal-auth"
      );
      expect(await getPortalEmail("t-1")).toBeNull();
      expect(await getPortalPlayerId("t-1")).toBeNull();
      expect(await getPortalUserId("t-1")).toBeNull();
    } finally {
      process.env.NEXTAUTH_SECRET = TEST_SECRET;
    }
  });

  it("minting throws (never signs with a fallback) when both secrets are unset", async () => {
    delete process.env.NEXTAUTH_SECRET;
    delete process.env.AUTH_SECRET;
    try {
      const { setPortalCookie, setPortalWalkInCookie, setPortalUserCookie } =
        await import("../portal-auth");
      await expect(setPortalCookie("t-1", "p@example.com")).rejects.toThrow(
        /AUTH_SECRET/,
      );
      await expect(setPortalWalkInCookie("t-1", "pl-1")).rejects.toThrow(
        /AUTH_SECRET/,
      );
      await expect(setPortalUserCookie("t-1", "u-1")).rejects.toThrow(
        /AUTH_SECRET/,
      );
      expect(mockCookieStore.set).not.toHaveBeenCalled();
    } finally {
      process.env.NEXTAUTH_SECRET = TEST_SECRET;
    }
  });
});

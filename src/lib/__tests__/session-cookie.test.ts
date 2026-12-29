import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn() })),
}));

vi.mock("next-auth/jwt", () => ({
  encode: vi.fn(async () => "encoded.session.token"),
}));

import { cookies } from "next/headers";
import { encode } from "next-auth/jwt";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";

const mockedCookies = vi.mocked(cookies);
const mockedEncode = vi.mocked(encode);
const cookieSet = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  cookieSet.mockReset();
  mockedCookies.mockResolvedValue({ set: cookieSet } as never);
  mockedEncode.mockResolvedValue("encoded.session.token" as never);
  process.env.NEXTAUTH_SECRET = "test-secret";
  // Force a deterministic environment — non-production so we use the
  // unprefixed cookie name, which is the easier path to assert.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.env as any).NODE_ENV = "test";
});

describe("mintAndSetSessionCookie", () => {
  test("throws if NEXTAUTH_SECRET is missing", async () => {
    delete process.env.NEXTAUTH_SECRET;
    await expect(
      mintAndSetSessionCookie({
        id: "u1",
        email: "u@x",
        name: "U",
        role: "ARBITER",
      }),
    ).rejects.toThrow(/NEXTAUTH_SECRET/);
    expect(cookieSet).not.toHaveBeenCalled();
  });

  test("encodes the JWT with sub + custom claims and writes the cookie", async () => {
    await mintAndSetSessionCookie({
      id: "u1",
      email: "u@x",
      name: "U",
      role: "ARBITER",
    });

    expect(mockedEncode).toHaveBeenCalledTimes(1);
    const args = mockedEncode.mock.calls[0][0] as {
      secret: string;
      salt: string;
      token: Record<string, unknown>;
    };
    expect(args.secret).toBe("test-secret");
    expect(args.token).toMatchObject({
      sub: "u1",
      id: "u1",
      email: "u@x",
      name: "U",
      role: "ARBITER",
    });
    // No impersonatedBy when it isn't passed in.
    expect(args.token).not.toHaveProperty("impersonatedBy");

    expect(cookieSet).toHaveBeenCalledTimes(1);
    const [name, value, opts] = cookieSet.mock.calls[0];
    expect(name).toBe("authjs.session-token");
    expect(value).toBe("encoded.session.token");
    expect(opts).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
  });

  test("uses the cookie name as the JWT salt (NextAuth v5 decode contract)", async () => {
    // NextAuth v5 derives the encryption key from (secret, salt) where salt
    // is the cookie name. A minted cookie with any other salt silently fails
    // to decode in auth() — sessions would just "not exist".
    await mintAndSetSessionCookie({
      id: "u1",
      email: "u@x",
      name: "U",
      role: "ARBITER",
    });
    const args = mockedEncode.mock.calls[0][0] as { salt: string };
    expect(args.salt).toBe("authjs.session-token");
  });

  test("sets secure=false outside production (mirrors the authConfig cookie gate)", async () => {
    await mintAndSetSessionCookie({
      id: "u1",
      email: "u@x",
      name: "U",
      role: "ARBITER",
    });
    const opts = cookieSet.mock.calls[0][2] as { secure: boolean };
    expect(opts.secure).toBe(false);
  });

  test("defaults mustChangePassword to false in the encoded token", async () => {
    await mintAndSetSessionCookie({
      id: "u1",
      email: "u@x",
      name: "U",
      role: "ARBITER",
    });
    const args = mockedEncode.mock.calls[0][0] as { token: Record<string, unknown> };
    expect(args.token.mustChangePassword).toBe(false);
  });

  test("prefers AUTH_SECRET (v5 canonical) over NEXTAUTH_SECRET when both are set", async () => {
    process.env.AUTH_SECRET = "v5-secret";
    process.env.NEXTAUTH_SECRET = "legacy-secret";
    try {
      await mintAndSetSessionCookie({
        id: "u1",
        email: "u@x",
        name: "U",
        role: "ARBITER",
      });
      const args = mockedEncode.mock.calls[0][0] as { secret: string };
      expect(args.secret).toBe("v5-secret");
    } finally {
      delete process.env.AUTH_SECRET;
    }
  });

  test("works with only AUTH_SECRET set (v5-only deploys must not 500)", async () => {
    process.env.AUTH_SECRET = "v5-only-secret";
    delete process.env.NEXTAUTH_SECRET;
    try {
      await mintAndSetSessionCookie({
        id: "u1",
        email: "u@x",
        name: "U",
        role: "ARBITER",
      });
      const args = mockedEncode.mock.calls[0][0] as { secret: string };
      expect(args.secret).toBe("v5-only-secret");
      expect(cookieSet).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env.AUTH_SECRET;
    }
  });

  test("propagates impersonatedBy into the encoded token", async () => {
    await mintAndSetSessionCookie({
      id: "target",
      email: "t@x",
      name: "Target",
      role: "ARBITER",
      impersonatedBy: { id: "admin-1", name: "Admin", email: "a@x" },
    });

    const args = mockedEncode.mock.calls[0][0] as { token: Record<string, unknown> };
    expect(args.token.impersonatedBy).toEqual({
      id: "admin-1",
      name: "Admin",
      email: "a@x",
    });
  });
});

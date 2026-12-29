import { describe, it, expect, vi } from "vitest";

// `next-auth` calls into `next/server` at import time via its ESM bundle, and
// Vitest's Node resolver doesn't follow Next.js's package.json `exports` map.
// We don't care about the real NextAuth runtime here — we only assert the
// shape of `authConfig` — so stub the constructor.
vi.mock("next-auth", () => ({
  default: () => ({
    handlers: {},
    signIn: vi.fn(),
    signOut: vi.fn(),
    auth: vi.fn(),
  }),
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (config: unknown) => config,
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/bootstrap-admin", () => ({
  bootstrapAdmin: vi.fn(),
  readAdminYml: vi.fn(() => null),
}));

import { authConfig } from "@/lib/auth";

/**
 * Regression guard: NextAuth session + cookie attributes are security-relevant
 * and easy to silently widen in a config refactor. Pin them here.
 *
 * SameSite stays Lax (NOT Strict) because the magic-link top-level redirect
 * at /api/auth/email-link/verify must carry the session cookie cross-site
 * from the email client. Strict would break that flow.
 *
 * `secure` and the `__Secure-` cookie-name prefix are gated on
 * NODE_ENV === "production". In dev/test (http://localhost) the browser
 * refuses to set `__Secure-` cookies, so we use the bare name.
 */
describe("authConfig — session strategy + TTL", () => {
  it("uses JWT session strategy", () => {
    expect(authConfig.session?.strategy).toBe("jwt");
  });

  it("pins session maxAge to 30 days", () => {
    expect(authConfig.session?.maxAge).toBe(30 * 24 * 60 * 60);
  });

  it("pins session updateAge to 24 hours (rolling refresh)", () => {
    expect(authConfig.session?.updateAge).toBe(24 * 60 * 60);
  });
});

describe("authConfig — sessionToken cookie attributes", () => {
  it("declares the sessionToken cookie", () => {
    const sessionToken = authConfig.cookies?.sessionToken;
    expect(sessionToken).toBeDefined();
    expect(sessionToken?.options).toBeDefined();
  });

  it("sets httpOnly", () => {
    expect(authConfig.cookies?.sessionToken?.options?.httpOnly).toBe(true);
  });

  it("sets sameSite=lax (NOT strict — magic-link redirect would break)", () => {
    expect(authConfig.cookies?.sessionToken?.options?.sameSite).toBe("lax");
  });

  it("sets path=/", () => {
    expect(authConfig.cookies?.sessionToken?.options?.path).toBe("/");
  });

  it("gates `secure` on NODE_ENV === production", () => {
    expect(authConfig.cookies?.sessionToken?.options?.secure).toBe(
      process.env.NODE_ENV === "production",
    );
  });

  it("uses __Secure- cookie-name prefix only in production", () => {
    const expectedName =
      process.env.NODE_ENV === "production"
        ? "__Secure-authjs.session-token"
        : "authjs.session-token";
    expect(authConfig.cookies?.sessionToken?.name).toBe(expectedName);
  });
});

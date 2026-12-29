/**
 * The two mail routes the proxy table cannot refuse (finding 11,
 * docs/plans/offline-single-binary.md):
 * - POST /api/public/profile/claim, e-mail mode: the explained refusal
 *   (409 OFFLINE_UNAVAILABLE, feature mail) before anything is read or
 *   written; the by-code mode is not refused; the hosted profile unchanged.
 * - POST /api/admin/users/[id]/reset-password: not refused — offline it
 *   hands the reset link to the admin (`fallbackUrl`), whatever SMTP_HOST
 *   says, so the owner can reset a second arbiter's password on the laptop.
 * The routes that only mail are refused by the proxy table
 * (`unavailable-routes.test.ts`, `unavailable-route.test.ts`).
 */
const { dbMock, consumeRateLimit, createToken } = vi.hoisted(() => {
  const dbMock = {
    player: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null), update: vi.fn() },
    playerProfile: { findUnique: vi.fn(async () => null), upsert: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
    magicLinkToken: { create: vi.fn() },
    apiToken: { updateMany: vi.fn(async () => ({ count: 0 })) },
    adminAuditEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(dbMock)),
  };
  return {
    dbMock,
    consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
    createToken: vi.fn(async () => ({ token: "RESET-TOKEN" })),
  };
});

vi.mock("next/server", () => {
  class NextResponse extends Response {
    static json(body: unknown, init?: ResponseInit) {
      return new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json" } });
    }
  }
  return { NextResponse };
});
vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => ({ ok: false })) }));
vi.mock("@/lib/url/server-base-url", () => ({ getServerBaseUrl: () => "http://laptop.local:3000" }));
vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: vi.fn(async () => ({ user: { id: "owner", email: "owner@x.test", role: "ADMIN" }, authKind: "cookie" })),
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/password-reset", () => ({ createPasswordResetTokenForAdmin: createToken }));
vi.mock("@/lib/email-templates", () => ({ passwordResetEmail: vi.fn(async () => "<html/>") }));

import { POST as claim } from "@/app/api/public/profile/claim/route";
import { POST as resetPassword } from "@/app/api/admin/users/[id]/reset-password/route";

afterEach(() => vi.unstubAllEnvs());

const claimRequest = (body: object) =>
  new Request("http://localhost/api/public/profile/claim", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
    body: JSON.stringify(body),
  });
const EMAIL_MODE = { mode: "email", profileKey: "fide-12345678", fideId: "12345678", birthYear: 1985 };

describe("profile claim", () => {
  it("offline, e-mail mode: the explained refusal, before any read or write", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const res = await claim(claimRequest(EMAIL_MODE));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "offlineProfile.mailUnavailable", code: "OFFLINE_UNAVAILABLE", feature: "mail" });
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
    expect(dbMock.magicLinkToken.create).not.toHaveBeenCalled();
  });

  it("offline, by-code mode: not refused (it sends no mail)", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const res = await claim(claimRequest({ mode: "code", claimCode: "ABC123", profileKey: "fide-12345678" }));
    const body = (await res.json()) as { code?: string };
    expect(body.code).not.toBe("OFFLINE_UNAVAILABLE");
    expect(consumeRateLimit).toHaveBeenCalled();
  });

  it("hosted, e-mail mode: not refused", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    consumeRateLimit.mockClear();
    const res = await claim(claimRequest(EMAIL_MODE));
    expect(((await res.json()) as { code?: string }).code).not.toBe("OFFLINE_UNAVAILABLE");
    expect(consumeRateLimit).toHaveBeenCalled();
  });
});

describe("admin password reset", () => {
  const reset = () =>
    resetPassword(new Request("http://localhost/api/admin/users/u2/reset-password", { method: "POST" }), {
      params: Promise.resolve({ id: "u2" }),
    });
  beforeEach(() => {
    dbMock.user.findUnique.mockResolvedValue({ id: "u2", email: "second@x.test", role: "ARBITER" });
  });

  it("offline, even with SMTP_HOST set: the reset link goes to the admin", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("SMTP_HOST", "smtp.example.test");
    const res = await reset();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      email: "second@x.test",
      smtpConfigured: false,
      fallbackUrl: "http://laptop.local:3000/reset-password?token=RESET-TOKEN",
    });
  });

  it("hosted with SMTP_HOST: mailed, no link in the answer (unchanged)", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    vi.stubEnv("SMTP_HOST", "smtp.example.test");
    const res = await reset();
    expect(await res.json()).toMatchObject({ smtpConfigured: true, fallbackUrl: null });
  });
});

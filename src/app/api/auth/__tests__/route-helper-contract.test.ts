/**
 * /api/auth/* — the error-contract changes of the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md) that newly apply here:
 *   - malformed JSON → 400 (forgot-password, reset-password; was an uncaught 500)
 *   - Zod `details` is the issues array (register; was flatten().fieldErrors)
 *   - every 5xx goes through the admin-alerting errorResponse
 *     (end-impersonation + email-link/verify cookie-mint failure, uncaught
 *     failures in email-link/request).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
    redirect: vi.fn((url: URL) => ({ body: null, status: 307, url })),
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn(), create: vi.fn(), count: vi.fn(), update: vi.fn() },
    magicLinkToken: { delete: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/password-reset", () => ({
  createPasswordResetToken: vi.fn(),
  consumePasswordResetToken: vi.fn(),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
vi.mock("@/lib/notify/notify-user-registered", () => ({ notifyUserRegistered: vi.fn() }));
vi.mock("@/lib/api-token/session", () => ({ requireCookieSession: vi.fn() }));
vi.mock("@/lib/api-token/manage", () => ({ revokeAllApiTokensForUser: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/session-cookie", () => ({ mintAndSetSessionCookie: vi.fn() }));
vi.mock("@/lib/magic-link", () => ({
  createUserAuthToken: vi.fn(),
  verifyUserAuthToken: vi.fn(),
}));

import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { createPasswordResetToken, consumePasswordResetToken } from "@/lib/password-reset";
import { requireCookieSession } from "@/lib/api-token/session";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { verifyUserAuthToken } from "@/lib/magic-link";
import { POST as forgotPassword } from "../forgot-password/route";
import { POST as resetPassword } from "../reset-password/route";
import { POST as register } from "../register/route";
import { POST as endImpersonation } from "../end-impersonation/route";
import { GET as verifyEmailLink } from "../email-link/verify/route";
import { POST as requestEmailLink } from "../email-link/request/route";

type Mock = { body: Record<string, unknown>; status: number };

const malformed = () =>
  ({
    headers: new Headers(),
    json: vi.fn(() => Promise.reject(new SyntaxError("Unexpected end of JSON input"))),
  }) as unknown as Request;
const withBody = (body: unknown) =>
  ({ headers: new Headers(), json: vi.fn(async () => body) }) as unknown as Request;

function expectAlert(route: string) {
  expect(notifyAdmin).toHaveBeenCalledWith(
    expect.objectContaining({ context: expect.objectContaining({ route, status: 500 }) }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("auth routes: malformed JSON → 400", () => {
  test("forgot-password → 400 apiError.invalidJson, no token, no alert", async () => {
    const res = (await forgotPassword(malformed())) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidJson" });
    expect(createPasswordResetToken).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("reset-password → 400 apiError.invalidRequest (its bad-input key), no token use", async () => {
    const res = (await resetPassword(malformed())) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidRequest" });
    expect(consumePasswordResetToken).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});

describe("auth routes: Zod details", () => {
  test("register → 400 apiError.validationFailed with the issues array", async () => {
    const res = (await register(withBody({ name: "", email: "x", password: "1" }))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.user.create).not.toHaveBeenCalled();
  });
});

describe("auth routes: 5xx alert the admin", () => {
  test("end-impersonation: cookie-mint failure → 500 auth.serverNotConfigured + alert", async () => {
    vi.mocked(requireCookieSession).mockResolvedValue({
      user: { id: "u1", email: "u@x", impersonatedBy: { id: "a1" } },
      expires: "2099-01-01",
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "a1",
      email: "a@x",
      name: "A",
      role: "ADMIN",
    } as never);
    vi.mocked(mintAndSetSessionCookie).mockRejectedValue(new Error("NEXTAUTH_SECRET missing"));

    const res = (await endImpersonation(
      new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }),
    )) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "auth.serverNotConfigured" });
    expectAlert("POST /api/auth/end-impersonation");
  });

  test("email-link/verify: cookie-mint failure → 500 auth.serverNotConfigured + alert", async () => {
    vi.mocked(verifyUserAuthToken).mockResolvedValue({ email: "p@x", tokenId: "tok1" } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "p1",
      email: "p@x",
      name: "P",
      role: "PLAYER",
    } as never);
    vi.mocked(mintAndSetSessionCookie).mockRejectedValue(new Error("NEXTAUTH_SECRET missing"));

    const res = (await verifyEmailLink(
      new Request("http://localhost/api/auth/email-link/verify?token=abc"),
    )) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "auth.serverNotConfigured" });
    expectAlert("GET /api/auth/email-link/verify");
  });

  test("email-link/request: an unexpected failure → 500 apiError.internalServerError + alert", async () => {
    vi.mocked(db.user.findUnique).mockRejectedValue(new Error("db down"));
    const res = (await requestEmailLink(withBody({ email: "p@x.de" }))) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expectAlert("POST /api/auth/email-link/request");
  });
});

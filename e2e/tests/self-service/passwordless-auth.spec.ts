import { test, expect } from "../../fixtures/base";
import { uniqueId } from "../../helpers/unique-id";

/**
 * Phase C of the returning-player-to-PLAYER-account plan:
 * passwordless `PLAYER` authentication via custom `MagicLinkScope.USER_AUTH`.
 *
 * Endpoints under test:
 *   POST /api/auth/email-link/request     — mints a USER_AUTH token
 *   GET  /api/auth/email-link/verify      — consumes the token, sets session
 *   POST /api/auth/forgot-password        — adapts: PLAYER gets a USER_AUTH
 *                                           link instead of a password-reset
 *
 * No-info-leak contract:
 *   /api/auth/email-link/request always returns 200 — even for unknown
 *   emails or for ARBITER/ADMIN accounts (which can't use this path).
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

test.describe("Email-link request — no-info-leak contract", () => {
  test("returns 200 for an unknown email", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/email-link/request`, {
      data: { email: `unknown-${uniqueId()}@nowhere.test` },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  test("returns 200 for an ARBITER email (cannot use email-link)", async ({
    driver,
    request,
  }) => {
    // The `driver` fixture auto-registered an ARBITER. Their email is in the
    // session — but we don't have a clean accessor, so instead we register
    // a known ARBITER explicitly via the API and assert the no-info-leak.
    const arbiterEmail = `arbiter-${uniqueId()}@test.local`;
    await driver.rawRequest("POST", "/api/auth/register", {
      name: "Arb",
      email: arbiterEmail,
      password: "Test123!",
    });

    const res = await request.post(`${BASE_URL}/api/auth/email-link/request`, {
      data: { email: arbiterEmail },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  test("rejects malformed email with 400", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/email-link/request`, {
      data: { email: "not-an-email" },
    });
    expect(res.status()).toBe(400);
  });

  test("rejects missing email with 400", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/email-link/request`, {
      data: {},
    });
    expect(res.status()).toBe(400);
  });
});

test.describe("Email-link verify — invalid tokens", () => {
  test("verify with no token returns 400", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/auth/email-link/verify`, {
      maxRedirects: 0,
    });
    expect(res.status()).toBe(400);
  });

  test("verify with garbage token returns 401", async ({ request }) => {
    const res = await request.get(
      `${BASE_URL}/api/auth/email-link/verify?token=garbage-${uniqueId()}`,
      { maxRedirects: 0 }
    );
    expect(res.status()).toBe(401);
  });
});

test.describe("Credentials provider gating", () => {
  test("ARBITER credentials login works (legacy path preserved)", async ({
    request,
  }) => {
    // Register and log in via the standard credentials provider.
    const email = `arb-${uniqueId()}@test.local`;
    const reg = await request.post(`${BASE_URL}/api/auth/register`, {
      data: { name: "Arb", email, password: "Test123!" },
    });
    expect(reg.status()).toBe(201);

    // CSRF token first
    const csrfRes = await request.get(`${BASE_URL}/api/auth/csrf`);
    const csrfBody = await csrfRes.json();
    const csrf = csrfBody.csrfToken as string;

    const loginRes = await request.post(
      `${BASE_URL}/api/auth/callback/credentials`,
      {
        form: {
          csrfToken: csrf,
          email,
          password: "Test123!",
          callbackUrl: `${BASE_URL}/tournaments`,
          redirect: "false",
        },
        maxRedirects: 0,
      }
    );
    // NextAuth returns either 200 or 302 depending on redirect; both indicate success.
    expect([200, 302]).toContain(loginRes.status());
  });
});

test.describe("Forgot-password adapts for PLAYER", () => {
  test("forgot-password endpoint always returns success (no info leak)", async ({
    request,
  }) => {
    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: { email: `unknown-${uniqueId()}@nowhere.test` },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test("forgot-password rejects empty body with success=true (still no leak)", async ({
    request,
  }) => {
    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: {},
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });
});

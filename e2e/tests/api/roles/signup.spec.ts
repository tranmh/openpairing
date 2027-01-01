/**
 * Role-aware signup gate — exercises the public `/api/auth/register`
 * route end-to-end.
 *
 * One kind of account (docs/plans/one-account.md): whatever `role` the body
 * carries, the new account is an ordinary one. Nobody signs up as an admin.
 *
 * Uses `request.fetch` directly rather than the ApiDriver because we want
 * to assert error responses, not throw. Spoofs X-Forwarded-For per request
 * so the per-IP rate limiter doesn't trip when this whole file runs in
 * parallel with other suites that hit /register.
 */
import { test, expect } from "@playwright/test";
import { uniqueId } from "../../../helpers/unique-id";
import {
  getUserRoleByEmail,
  deleteUserCascade,
} from "../../../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

async function register(
  request: import("@playwright/test").APIRequestContext,
  body: Record<string, unknown>,
) {
  const fakeIp = `10.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
  return request.post(`${BASE_URL}/api/auth/register`, {
    data: body,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": fakeIp,
    },
  });
}

test.describe("POST /api/auth/register — role gate", () => {
  for (const role of [undefined, "PLAYER", "ARBITER", "VIEWER", "ADMIN", "SUPER_ADMIN"]) {
    test(`role=${role ?? "(omitted)"} creates an ordinary account`, async ({ request }) => {
      const email = `role-${(role ?? "none").toLowerCase()}-${uniqueId()}@test.local`;
      try {
        const res = await register(request, { name: "New Account", email, password: "Test123!", ...(role ? { role } : {}) });
        expect(res.status()).toBe(201);
        expect(await getUserRoleByEmail(email)).toBe("ARBITER");
      } finally {
        await deleteUserCascade(email);
      }
    });
  }
});

/**
 * Role-aware signup gate — exercises the public `/api/auth/register`
 * route end-to-end.
 *
 * Coverage matrix (per docs/plans/role-separation.md and the route's Zod
 * schema in src/app/api/auth/register/route.ts):
 *   - role omitted → 201, default PLAYER persisted
 *   - role=PLAYER  → 201, PLAYER persisted
 *   - role=ARBITER → 201, ARBITER persisted (radio-button choice on /register)
 *   - role=ADMIN   → 400 (must be admin-granted)
 *   - role=SUPER_ADMIN → 400 (bootstrap-only)
 *   - role=VIEWER  → 400 (no signup/grant flow yet)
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
  test("role omitted defaults to PLAYER", async ({ request }) => {
    const email = `role-default-${uniqueId()}@test.local`;
    try {
      const res = await register(request, {
        name: "Default Role",
        email,
        password: "Test123!",
      });
      expect(res.status()).toBe(201);
      const role = await getUserRoleByEmail(email);
      expect(role).toBe("PLAYER");
    } finally {
      await deleteUserCascade(email);
    }
  });

  test("role=PLAYER persists as PLAYER", async ({ request }) => {
    const email = `role-player-${uniqueId()}@test.local`;
    try {
      const res = await register(request, {
        name: "Player Sub",
        email,
        password: "Test123!",
        role: "PLAYER",
      });
      expect(res.status()).toBe(201);
      const role = await getUserRoleByEmail(email);
      expect(role).toBe("PLAYER");
    } finally {
      await deleteUserCascade(email);
    }
  });

  test("role=ARBITER persists as ARBITER", async ({ request }) => {
    const email = `role-arbiter-${uniqueId()}@test.local`;
    try {
      const res = await register(request, {
        name: "Arbiter Sub",
        email,
        password: "Test123!",
        role: "ARBITER",
      });
      expect(res.status()).toBe(201);
      const role = await getUserRoleByEmail(email);
      expect(role).toBe("ARBITER");
    } finally {
      await deleteUserCascade(email);
    }
  });

  // Admin tier — must be rejected so an attacker can't self-grant ADMIN by
  // bypassing the registration form.
  for (const blockedRole of ["ADMIN", "SUPER_ADMIN", "VIEWER"] as const) {
    test(`role=${blockedRole} is rejected with 400`, async ({ request }) => {
      const email = `role-${blockedRole.toLowerCase()}-${uniqueId()}@test.local`;
      const res = await register(request, {
        name: `Bad ${blockedRole}`,
        email,
        password: "Test123!",
        role: blockedRole,
      });
      expect(res.status()).toBe(400);
      // Belt + braces: no row was created.
      const persisted = await getUserRoleByEmail(email);
      expect(persisted).toBeNull();
    });
  }
});

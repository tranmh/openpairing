/**
 * Public forgot-password gate.
 *
 * `/api/auth/forgot-password` always returns 200 (no info leak about
 * whether the email is registered). The role-aware behaviour lives in
 * `createPasswordResetToken` (src/lib/password-reset.ts):
 *   - PLAYER / ARBITER → token row created
 *   - ADMIN / SUPER_ADMIN → silent no-op (no token row), so an attacker
 *     can't probe admin mailboxes for free attempts
 *   - unknown email → silent no-op (no token row)
 *
 * Both admin-tier roles (ADMIN and SUPER_ADMIN) are blocked because the
 * role-separation plan extends the gate to any admin-tier account — an
 * attacker shouldn't be able to probe whether a known address is the
 * super-admin bootstrap by checking whether a reset email lands.
 */
import { test, expect } from "../../../fixtures/roles";
import {
  countPasswordResetTokensForEmail,
  deleteUserCascade,
} from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

async function forgotPassword(
  request: import("@playwright/test").APIRequestContext,
  email: string,
) {
  return request.post(`${BASE_URL}/api/auth/forgot-password`, {
    data: { email },
    headers: { "Content-Type": "application/json" },
  });
}

test.describe("POST /api/auth/forgot-password — role gate", () => {
  test("PLAYER email → 200 with token row created", async ({
    request,
    roleFactory,
  }) => {
    const player = await roleFactory("PLAYER");
    try {
      const before = await countPasswordResetTokensForEmail(player.email);
      const res = await forgotPassword(request, player.email);
      expect(res.status()).toBe(200);
      const after = await countPasswordResetTokensForEmail(player.email);
      expect(after).toBe(before + 1);
    } finally {
      await deleteUserCascade(player.email);
    }
  });

  test("ARBITER email → 200 with token row created", async ({
    request,
    roleFactory,
  }) => {
    const arbiter = await roleFactory("ARBITER");
    try {
      const before = await countPasswordResetTokensForEmail(arbiter.email);
      const res = await forgotPassword(request, arbiter.email);
      expect(res.status()).toBe(200);
      const after = await countPasswordResetTokensForEmail(arbiter.email);
      expect(after).toBe(before + 1);
    } finally {
      await deleteUserCascade(arbiter.email);
    }
  });

  test("ADMIN email → 200, NO token created (silent no-op)", async ({
    request,
    roleFactory,
  }) => {
    const admin = await roleFactory("ADMIN");
    try {
      const before = await countPasswordResetTokensForEmail(admin.email);
      const res = await forgotPassword(request, admin.email);
      // Always 200 — no info leak about whether the address is registered.
      expect(res.status()).toBe(200);
      const after = await countPasswordResetTokensForEmail(admin.email);
      expect(after).toBe(before);
    } finally {
      await deleteUserCascade(admin.email);
    }
  });

  test("unknown email → 200, NO token created", async ({ request }) => {
    const ghost = `nonexistent-${uniqueId()}@test.local`;
    const before = await countPasswordResetTokensForEmail(ghost);
    const res = await forgotPassword(request, ghost);
    expect(res.status()).toBe(200);
    const after = await countPasswordResetTokensForEmail(ghost);
    expect(after).toBe(before);
  });

  test("SUPER_ADMIN email → 200, NO token created (admin-tier silent no-op)", async ({
    request,
    roleFactory,
  }) => {
    // SUPER_ADMIN is admin-tier and must share ADMIN's silent no-op
    // behaviour. The public path's role guard blocks both — letting
    // SUPER_ADMIN through would give an attacker a free probe against
    // the bootstrap account's mailbox.
    const sa = await roleFactory("SUPER_ADMIN");
    try {
      const before = await countPasswordResetTokensForEmail(sa.email);
      const res = await forgotPassword(request, sa.email);
      expect(res.status()).toBe(200);
      const after = await countPasswordResetTokensForEmail(sa.email);
      expect(after).toBe(before);
    } finally {
      await deleteUserCascade(sa.email);
    }
  });
});

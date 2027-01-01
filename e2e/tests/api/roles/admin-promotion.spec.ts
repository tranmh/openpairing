/**
 * Admin-tier promotion rules — `PATCH /api/admin/users/[id]`.
 *
 * Source-of-truth: src/app/api/admin/users/[id]/route.ts. Plain ADMIN can
 * shuffle a user between non-admin-tier roles (all stored as ARBITER, the one account role); only
 * SUPER_ADMIN may grant or revoke admin-tier roles (ADMIN/SUPER_ADMIN).
 *
 * Matrix exercised here:
 *   - ADMIN tries to set role=ADMIN        → 403
 *   - ADMIN tries to set role=SUPER_ADMIN  → 403
 *   - a former role in the body is stored as the one account role
 *   - SUPER_ADMIN grants role=ADMIN        → 200
 *   - SUPER_ADMIN grants role=SUPER_ADMIN  → 200
 *
 * Targets are created via the admin user-table (POST /api/admin/users) so
 * we don't have to worry about rate-limited /register or the
 * password-handshake flow.
 */
import { test, expect } from "../../../fixtures/roles";
import { deleteUserCascade } from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";

async function patchRole(
  driver: import("../../../drivers/api-driver").ApiDriver,
  id: string,
  role: string,
) {
  return driver.rawRequest("PATCH", `/api/admin/users/${id}`, { role });
}

async function createUserViaAdmin(
  driver: import("../../../drivers/api-driver").ApiDriver,
  role: "ARBITER" | "PLAYER",
): Promise<{ id: string; email: string }> {
  const email = `target-${role.toLowerCase()}-${uniqueId()}@test.local`;
  const res = await driver.rawRequest("POST", "/api/admin/users", {
    email,
    name: `Target ${role}`,
    role,
  });
  if (res.status !== 201) {
    throw new Error(`createUserViaAdmin failed: ${res.status}`);
  }
  const body = res.body as { user: { id: string } };
  return { id: body.user.id, email };
}

test.describe("PATCH /api/admin/users/[id] — admin-tier gate", () => {
  // ── Plain ADMIN ──────────────────────────────────────────────────

  test("plain ADMIN cannot grant ADMIN", async ({ roleFactory }) => {
    const admin = await roleFactory("ADMIN");
    const target = await createUserViaAdmin(admin.driver, "ARBITER");
    try {
      const res = await patchRole(admin.driver, target.id, "ADMIN");
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(target.email);
      await deleteUserCascade(admin.email);
    }
  });

  test("plain ADMIN cannot grant SUPER_ADMIN", async ({ roleFactory }) => {
    const admin = await roleFactory("ADMIN");
    const target = await createUserViaAdmin(admin.driver, "ARBITER");
    try {
      const res = await patchRole(admin.driver, target.id, "SUPER_ADMIN");
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(target.email);
      await deleteUserCascade(admin.email);
    }
  });

  test("a former role in the body is stored as the one account role", async ({ roleFactory }) => {
    const admin = await roleFactory("ADMIN");
    const target = await createUserViaAdmin(admin.driver, "PLAYER");
    try {
      const res = await patchRole(admin.driver, target.id, "PLAYER");
      expect(res.status).toBe(200);
      const body = res.body as { user: { role: string } };
      expect(body.user.role).toBe("ARBITER");
    } finally {
      await deleteUserCascade(target.email);
      await deleteUserCascade(admin.email);
    }
  });

  // ── SUPER_ADMIN ──────────────────────────────────────────────────

  test("SUPER_ADMIN can grant ADMIN", async ({ roleFactory }) => {
    const sa = await roleFactory("SUPER_ADMIN");
    const target = await createUserViaAdmin(sa.driver, "ARBITER");
    try {
      const res = await patchRole(sa.driver, target.id, "ADMIN");
      expect(res.status).toBe(200);
      const body = res.body as { user: { role: string } };
      expect(body.user.role).toBe("ADMIN");
    } finally {
      // Make sure the freshly-minted ADMIN doesn't end up as the "last
      // admin" before we tear it down; deleteUserCascade hits DB
      // directly so the last-admin guard doesn't apply.
      await deleteUserCascade(target.email);
      await deleteUserCascade(sa.email);
    }
  });

  test("SUPER_ADMIN can grant SUPER_ADMIN", async ({ roleFactory }) => {
    const sa = await roleFactory("SUPER_ADMIN");
    const target = await createUserViaAdmin(sa.driver, "ARBITER");
    try {
      const res = await patchRole(sa.driver, target.id, "SUPER_ADMIN");
      expect(res.status).toBe(200);
      const body = res.body as { user: { role: string } };
      expect(body.user.role).toBe("SUPER_ADMIN");
    } finally {
      await deleteUserCascade(target.email);
      await deleteUserCascade(sa.email);
    }
  });
});

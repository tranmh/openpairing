/**
 * SUPER_ADMIN-only routes.
 *
 * Both `GET /api/admin/system` and `POST /api/admin/jobs/backup-purge`
 * gate on `requireSuperAdmin` — plain ADMIN must get 403. Source-of-truth:
 *   - src/lib/auth-helpers.ts:requireSuperAdmin
 *   - src/app/api/admin/system/route.ts
 *   - src/app/api/admin/jobs/backup-purge/route.ts
 *
 * backup-purge returns 202 on success (the job runs in the background).
 */
import { test, expect } from "../../../fixtures/roles";
import { deleteUserCascade } from "../../../helpers/db-admin";

test.describe("SUPER_ADMIN-only routes", () => {
  test("GET /api/admin/system — plain ADMIN gets 403", async ({
    roleFactory,
  }) => {
    const admin = await roleFactory("ADMIN");
    try {
      const res = await admin.driver.rawRequest("GET", "/api/admin/system");
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(admin.email);
    }
  });

  test("GET /api/admin/system — SUPER_ADMIN gets 200 with env presence", async ({
    roleFactory,
  }) => {
    const sa = await roleFactory("SUPER_ADMIN");
    try {
      const res = await sa.driver.rawRequest("GET", "/api/admin/system");
      expect(res.status).toBe(200);
      const body = res.body as {
        db: { ok: boolean };
        env: Record<string, boolean>;
      };
      expect(body.db.ok).toBe(true);
      // env block is the whole point of gating this route behind
      // SUPER_ADMIN — make sure it actually surfaces.
      expect(typeof body.env).toBe("object");
      expect(body.env).toHaveProperty("DATABASE_URL");
    } finally {
      await deleteUserCascade(sa.email);
    }
  });

  test("POST /api/admin/jobs/backup-purge — plain ADMIN gets 403", async ({
    roleFactory,
  }) => {
    const admin = await roleFactory("ADMIN");
    try {
      const res = await admin.driver.rawRequest(
        "POST",
        "/api/admin/jobs/backup-purge",
      );
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(admin.email);
    }
  });

  test("POST /api/admin/jobs/backup-purge — SUPER_ADMIN gets 202", async ({
    roleFactory,
  }) => {
    const sa = await roleFactory("SUPER_ADMIN");
    try {
      const res = await sa.driver.rawRequest(
        "POST",
        "/api/admin/jobs/backup-purge",
      );
      // Source returns 202 explicitly — the work is fire-and-forget so
      // any 2xx would be a behavioural change.
      expect(res.status).toBe(202);
      const body = res.body as { id: string };
      expect(typeof body.id).toBe("string");
      expect(body.id.length).toBeGreaterThan(0);
    } finally {
      await deleteUserCascade(sa.email);
    }
  });
});

/**
 * Admin management of other users' API tokens
 * (GET /api/admin/users/[id]/tokens, DELETE …/tokens/[tokenId]) and admin
 * routes driven by an admin's own token (docs/plans/mcp-full-surface.md A3/A7).
 */
import { test, expect, deleteUserCascade } from "../../../fixtures/roles";
import { bearerRequest, errorOf, mintApiToken } from "../../../helpers/api-token";
import { getLatestAdminAuditEvent, getUserIdByEmail } from "../../../helpers/db-admin";

async function idOf(email: string): Promise<string> {
  const id = await getUserIdByEmail(email);
  if (!id) throw new Error(`no user ${email}`);
  return id;
}

test.describe("admin token management", () => {
  test("ADMIN lists and revokes an arbiter's token; audit says by:admin", async ({
    roleFactory,
  }) => {
    const admin = await roleFactory("ADMIN");
    const arb = await roleFactory("ARBITER");
    try {
      const minted = await mintApiToken(arb.driver, { name: "arb laptop" });
      const arbId = await idOf(arb.email);

      const list = await admin.driver.rawRequest("GET", `/api/admin/users/${arbId}/tokens`);
      expect(list.status).toBe(200);
      const tokens = (list.body as { tokens: Array<{ id: string; name: string }> }).tokens;
      expect(tokens.map((t) => t.id)).toContain(minted.apiToken.id);
      expect(JSON.stringify(list.body)).not.toContain(minted.token);

      const del = await admin.driver.rawRequest(
        "DELETE",
        `/api/admin/users/${arbId}/tokens/${minted.apiToken.id}`,
      );
      expect(del.status).toBe(200);

      const audit = await getLatestAdminAuditEvent("API_TOKEN_REVOKED", { tokenId: minted.apiToken.id });
      expect(audit?.actorEmail).toBe(admin.email);
      expect(audit?.payload).toMatchObject({ tokenId: minted.apiToken.id, by: "admin" });

      expect((await bearerRequest(minted.token, "GET", "/api/me/tokens")).status).toBe(401);

      // Wrong user/token pairing is a 404.
      const wrong = await admin.driver.rawRequest(
        "DELETE",
        `/api/admin/users/${await idOf(admin.email)}/tokens/${minted.apiToken.id}`,
      );
      expect(wrong.status).toBe(404);
    } finally {
      await deleteUserCascade(admin.email);
      await deleteUserCascade(arb.email);
    }
  });

  test("tier rule: plain ADMIN cannot touch admin-tier tokens; SUPER_ADMIN can", async ({
    roleFactory,
  }) => {
    const admin = await roleFactory("ADMIN");
    const sup = await roleFactory("SUPER_ADMIN");
    try {
      const supId = await idOf(sup.email);
      const adminId = await idOf(admin.email);
      expect((await admin.driver.rawRequest("GET", `/api/admin/users/${supId}/tokens`)).status).toBe(403);
      expect((await sup.driver.rawRequest("GET", `/api/admin/users/${adminId}/tokens`)).status).toBe(200);
      expect((await admin.driver.rawRequest("GET", `/api/admin/users/${adminId}/tokens`)).status).toBe(200);
    } finally {
      await deleteUserCascade(admin.email);
      await deleteUserCascade(sup.email);
    }
  });

  test("non-admins are refused", async ({ roleFactory }) => {
    const arb = await roleFactory("ARBITER");
    try {
      const res = await arb.driver.rawRequest("GET", `/api/admin/users/${await idOf(arb.email)}/tokens`);
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(arb.email);
    }
  });
});

test.describe("admin routes with an admin's token", () => {
  test("READ token lists users; impersonation is cookie-only", async ({ roleFactory }) => {
    const admin = await roleFactory("ADMIN");
    const arb = await roleFactory("ARBITER");
    try {
      const read = await mintApiToken(admin.driver, { scope: "READ" });
      expect((await bearerRequest(read.token, "GET", "/api/admin/users")).status).toBe(200);

      const full = await mintApiToken(admin.driver, { scope: "READ_WRITE", allowDestructive: true });
      const imp = await bearerRequest(
        full.token,
        "POST",
        `/api/admin/users/${await idOf(arb.email)}/impersonate`,
      );
      expect(imp.status).toBe(403);
      expect(errorOf(imp)).toBe("apiTokenCookieOnly");
    } finally {
      await deleteUserCascade(admin.email);
      await deleteUserCascade(arb.email);
    }
  });

  test("reset-password: destructive gate, and the self-reset guard holds for tokens", async ({
    roleFactory,
  }) => {
    const admin = await roleFactory("ADMIN");
    try {
      const adminId = await idOf(admin.email);
      const rw = await mintApiToken(admin.driver, { scope: "READ_WRITE" });
      const noFlag = await bearerRequest(rw.token, "POST", `/api/admin/users/${adminId}/reset-password`);
      expect(noFlag.status).toBe(403);

      // Before the fix, the guard did a second auth() — null for a Bearer
      // caller — and silently allowed resetting one's own password.
      const destructive = await mintApiToken(admin.driver, {
        scope: "READ_WRITE",
        allowDestructive: true,
      });
      const self = await bearerRequest(
        destructive.token,
        "POST",
        `/api/admin/users/${adminId}/reset-password`,
      );
      expect(self.status).toBe(403);
    } finally {
      await deleteUserCascade(admin.email);
    }
  });
});

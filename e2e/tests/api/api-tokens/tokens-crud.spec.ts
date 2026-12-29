/**
 * Personal API tokens — create / list / revoke on /api/me/tokens
 * (docs/plans/mcp-full-surface.md A7).
 *
 * Source of truth: src/app/api/me/tokens/route.ts, [id]/route.ts,
 * src/lib/api-token/*. Error strings are localized, so this spec asserts
 * status codes (plus the proxy's untranslated `apiTokenCookieOnly` key).
 */
import { test, expect, deleteUserCascade } from "../../../fixtures/roles";
import { bearerRequest, errorOf, mintApiToken } from "../../../helpers/api-token";
import { getLatestAdminAuditEvent } from "../../../helpers/db-admin";

test.describe("/api/me/tokens", () => {
  test("ARBITER creates, lists and revokes a token; plaintext is shown once", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const minted = await mintApiToken(a.driver, {
        name: "CI laptop",
        scope: "READ_WRITE",
        allowDestructive: true,
        expiresInDays: 30,
      });
      expect(minted.token).toMatch(/^opk_[0-9a-f]{64}$/);
      expect(minted.apiToken).toMatchObject({
        name: "CI laptop",
        scope: "READ_WRITE",
        allowDestructive: true,
        status: "active",
        prefix: minted.token.slice(0, 10),
      });
      expect(minted.apiToken.expiresAt).not.toBeNull();

      const created = await getLatestAdminAuditEvent("API_TOKEN_CREATED", { tokenId: minted.apiToken.id });
      expect(created?.actorEmail).toBe(a.email);
      expect(JSON.stringify(created?.payload)).not.toContain(minted.token);

      const list = await a.driver.rawRequest("GET", "/api/me/tokens");
      expect(list.status).toBe(200);
      const tokens = (list.body as { tokens: Array<Record<string, unknown>> }).tokens;
      const row = tokens.find((t) => t.id === minted.apiToken.id);
      expect(row).toBeDefined();
      expect(row).not.toHaveProperty("tokenHash");
      expect(JSON.stringify(list.body)).not.toContain(minted.token);

      // The token itself can read its owner's list.
      const viaToken = await bearerRequest(minted.token, "GET", "/api/me/tokens");
      expect(viaToken.status).toBe(200);

      const revoked = await a.driver.rawRequest("DELETE", `/api/me/tokens/${minted.apiToken.id}`);
      expect(revoked.status).toBe(200);
      expect((revoked.body as { apiToken: { status: string } }).apiToken.status).toBe("revoked");

      const audit = await getLatestAdminAuditEvent("API_TOKEN_REVOKED", { tokenId: minted.apiToken.id });
      expect(audit?.actorEmail).toBe(a.email);
      expect(audit?.payload).toMatchObject({ tokenId: minted.apiToken.id, by: "self" });

      const after = await bearerRequest(minted.token, "GET", "/api/me/tokens");
      expect(after.status).toBe(401);

      // Idempotent.
      const again = await a.driver.rawRequest("DELETE", `/api/me/tokens/${minted.apiToken.id}`);
      expect(again.status).toBe(200);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("PLAYER may hold a token too", async ({ roleFactory }) => {
    const p = await roleFactory("PLAYER");
    try {
      const minted = await mintApiToken(p.driver);
      const res = await bearerRequest(minted.token, "GET", "/api/me/tokens");
      expect(res.status).toBe(200);
    } finally {
      await deleteUserCascade(p.email);
    }
  });

  test("validation: destructive needs READ_WRITE, name and expiry are bounded", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      for (const body of [
        { name: "x", scope: "READ", allowDestructive: true },
        { name: "" },
        { name: "x".repeat(81) },
        { name: "x", expiresInDays: 0 },
        { name: "x", expiresInDays: 366 },
        { name: "x", scope: "ADMIN" },
      ]) {
        const res = await a.driver.rawRequest("POST", "/api/me/tokens", body);
        expect(res.status, JSON.stringify(body)).toBe(400);
      }
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("a token can never mint tokens (cookie-only, refused at the proxy)", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const minted = await mintApiToken(a.driver, { scope: "READ_WRITE", allowDestructive: true });
      const res = await bearerRequest(minted.token, "POST", "/api/me/tokens", {
        body: { name: "child" },
      });
      expect(res.status).toBe(403);
      expect(errorOf(res)).toBe("apiTokenCookieOnly");
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("cannot revoke someone else's token (404, no id probing)", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    const b = await roleFactory("ARBITER");
    try {
      const minted = await mintApiToken(a.driver);
      const res = await b.driver.rawRequest("DELETE", `/api/me/tokens/${minted.apiToken.id}`);
      expect(res.status).toBe(404);
      const still = await bearerRequest(minted.token, "GET", "/api/me/tokens");
      expect(still.status).toBe(200);
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(b.email);
    }
  });

  test("anonymous callers get 401", async () => {
    const res = await bearerRequest(null, "GET", "/api/me/tokens");
    expect(res.status).toBe(401);
  });
});

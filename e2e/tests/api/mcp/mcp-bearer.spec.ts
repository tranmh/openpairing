/**
 * /api/mcp with personal API tokens (docs/plans/mcp-full-surface.md A5).
 *
 *  - no Authorization        → anonymous; public tools work, `whoami` says
 *                              "Authentication required"
 *  - valid Bearer            → `whoami` returns the token owner
 *  - invalid/revoked Bearer  → HTTP 401 + WWW-Authenticate (mcp-handler)
 *
 * Speaks raw JSON-RPC over Streamable HTTP via `e2e/helpers/mcp.ts`.
 */
import { test, expect, deleteUserCascade } from "../../../fixtures/roles";
import { mintApiToken } from "../../../helpers/api-token";
import { callTool, initialize, rpc, toolText } from "../../../helpers/mcp";

test.describe("MCP endpoint — Bearer auth", () => {
  test("anonymous: initialize works, public tools work, whoami requires auth", async () => {
    const init = await initialize();
    expect(init.status).toBe(200);
    expect(init.message?.result?.serverInfo).toMatchObject({
      name: "openpairing2-mcp",
      version: "2.0.0",
    });

    const list = await rpc("tools/list", {});
    expect(list.status).toBe(200);
    const names = (list.message?.result?.tools ?? []).map((t) => t.name);
    expect(names).toContain("whoami");
    expect(names).toContain("get_health");

    const health = await callTool("get_health", {});
    expect(health.status).toBe(200);
    expect(health.message?.result?.isError).not.toBe(true);

    const who = await callTool("whoami", {});
    expect(who.status).toBe(200);
    expect(who.message?.result?.isError).toBe(true);
    expect(toolText(who)).toContain("Authentication required");
  });

  test("valid token: whoami returns the owner; public tools still work", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const minted = await mintApiToken(a.driver, { scope: "READ_WRITE" });
      expect((await initialize({ token: minted.token })).status).toBe(200);

      const who = await callTool("whoami", {}, { token: minted.token });
      expect(who.status).toBe(200);
      expect(who.message?.result?.isError).not.toBe(true);
      const body = JSON.parse(toolText(who)) as Record<string, unknown>;
      expect(body).toMatchObject({
        email: a.email,
        role: "ARBITER",
        scope: "READ_WRITE",
        allowDestructive: false,
        tokenId: minted.apiToken.id,
      });
      expect(JSON.stringify(body)).not.toContain(minted.token);

      const health = await callTool("get_health", {}, { token: minted.token });
      expect(health.message?.result?.isError).not.toBe(true);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("invalid, malformed and revoked tokens get HTTP 401 + WWW-Authenticate", async ({
    roleFactory,
  }) => {
    const bogus = await initialize({ token: `opk_${"f".repeat(64)}` });
    expect(bogus.status).toBe(401);
    expect(bogus.headers.get("www-authenticate") ?? "").toMatch(/^Bearer /);

    const bare = await rpc("tools/list", {}, { rawAuthorization: "Bearer" });
    expect(bare.status).toBe(401);

    const a = await roleFactory("ARBITER");
    try {
      const minted = await mintApiToken(a.driver);
      expect((await callTool("whoami", {}, { token: minted.token })).status).toBe(200);
      const del = await a.driver.rawRequest("DELETE", `/api/me/tokens/${minted.apiToken.id}`);
      expect(del.status).toBe(200);
      const after = await callTool("whoami", {}, { token: minted.token });
      expect(after.status).toBe(401);
      expect(after.headers.get("www-authenticate") ?? "").toContain("invalid_token");
    } finally {
      await deleteUserCascade(a.email);
    }
  });
});

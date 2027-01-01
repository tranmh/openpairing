import { describe, it, expect } from "vitest";
import { profileUpdateSchema, aliasClaimSchema } from "@/lib/validations/profile";
import { tools } from "../../tools/me";
import { requireToolAccess } from "../../context";
import { TOKENS, json, makeCtx, resultJson, run, toolByName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);

describe("me tool definitions", () => {
  it("exposes the nine me tools", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "claim_alias",
        "get_my_profile",
        "list_my_aliases",
        "list_my_tokens",
        "remove_alias",
        "revoke_my_token",
        "suggest_aliases",
        "update_my_profile",
        "whoami",
      ].sort(),
    );
  });

  it("reuses the REST Zod schemas", () => {
    expect(tool("update_my_profile").inputSchema).toBe(profileUpdateSchema);
    expect(tool("claim_alias").inputSchema).toBe(aliasClaimSchema);
  });

  it("whoami is lean, the rest core", () => {
    for (const t of tools) expect(t.profile).toBe(t.name === "whoami" ? "lean" : "core");
  });

  it("lets a token below the read tier reach player-tier tools but not the arbiter-only alias tools", () => {
    for (const name of ["whoami", "get_my_profile", "update_my_profile", "list_my_tokens", "revoke_my_token"]) {
      expect(requireToolAccess({ auth: TOKENS.player }, tool(name))).toBeNull();
    }
    expect(requireToolAccess({ auth: TOKENS.player }, tool("suggest_aliases"))?.structuredContent).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(requireToolAccess({ auth: TOKENS.player }, tool("claim_alias"))).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool("suggest_aliases"))).toBeNull();
    expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool("claim_alias"))).toBeNull();
    expect(requireToolAccess({ auth: null }, tool("whoami"))?.structuredContent).toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });
});

describe("whoami", () => {
  it("returns the token identity without the secret", async () => {
    const r = await run(tool("whoami"), {}, makeCtx({ auth: "arbiterWrite" }));
    expect(resultJson(r)).toEqual({
      userId: "u_arbiter",
      email: "user@example.com",
      role: "ARBITER",
      scope: "READ_WRITE",
      allowDestructive: false,
      tokenId: "tok_aw",
    });
    expect(JSON.stringify(r)).not.toContain("opk_");
  });

  it("errors when anonymous", async () => {
    const r = await run(tool("whoami"), {}, makeCtx());
    expect(r.isError).toBe(true);
  });
});

describe("REST-backed me tools", () => {
  it.each([
    ["get_my_profile", {}, "GET", "/api/me/profile"],
    ["list_my_aliases", {}, "GET", "/api/me/aliases"],
    ["suggest_aliases", {}, "GET", "/api/me/aliases/suggest"],
    ["list_my_tokens", {}, "GET", "/api/me/tokens"],
    ["remove_alias", { aliasId: "a 1" }, "DELETE", "/api/me/aliases/a%201"],
    ["revoke_my_token", { tokenId: "tok_9" }, "DELETE", "/api/me/tokens/tok_9"],
  ] as const)("%s → %s %s", async (name, args, method, path) => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`${method} ${path}`]: json({ ok: true }) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toEqual([expect.objectContaining({ method, path, auth: TOKENS.arbiterWrite })]);
    expect(ctx.calls[0].body).toBeUndefined();
  });

  it("update_my_profile PATCHes the given fields", async () => {
    const ctx = makeCtx({ auth: "player", responses: { "PATCH /api/me/profile": json({ id: "u", bio: "hi" }) } });
    const r = await run(tool("update_my_profile"), { bio: "hi" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "PATCH", path: "/api/me/profile", body: { bio: "hi" } });
    expect(resultJson(r)).toEqual({ id: "u", bio: "hi" });
  });

  it("claim_alias POSTs the claim and passes a 409 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/me/aliases": json({ error: "aliasAlreadyClaimed" }, 409) },
    });
    const r = await run(tool("claim_alias"), { rawName: "Max Mustermann" }, ctx);
    expect(ctx.calls[0].body).toEqual({ rawName: "Max Mustermann" });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, error: "aliasAlreadyClaimed" });
  });
});

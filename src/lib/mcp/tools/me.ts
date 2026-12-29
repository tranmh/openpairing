// "Me" MCP tools (docs/plans/mcp-full-surface.md B3 "Me"), tier `player`:
// any valid personal API token, PLAYER included (except suggest_aliases →
// `read` and claim_alias → `write`, whose REST routes are arbiter-only). They wrap /api/me/**, so the
// REST layer still decides what a role may do (alias claims and suggestions
// are arbiter-only there) and what a READ token may change (mutations need
// READ_WRITE). Token *creation* is cookie-only by design and not exposed.

import { z } from "zod";
import { aliasClaimSchema, profileUpdateSchema } from "@/lib/validations/profile";
import { fill } from "../http";
import { apiResult, errorResult, jsonResult } from "../result";
import { defineTool, type ToolDefinition } from "../types";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export const tools: ToolDefinition[] = [
  defineTool({
    name: "whoami",
    title: "Who am I",
    description:
      "Identity behind the API token of this MCP session: user id, email, role, token scope (READ/READ_WRITE) and whether destructive actions are allowed. Requires an `Authorization: Bearer opk_…` personal API token.",
    group: "me",
    profile: "lean",
    tier: "player",
    inputSchema: {},
    rest: [],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) => {
      if (!ctx.auth) {
        return errorResult(
          "Authentication required: connect with a personal API token (Authorization: Bearer opk_…).",
          { code: "UNAUTHENTICATED", required: "player" },
        );
      }
      const { userId, email, role, scope, allowDestructive, tokenId } = ctx.auth;
      return jsonResult({ userId, email, role, scope, allowDestructive, tokenId });
    },
  }),
  defineTool({
    name: "get_my_profile",
    title: "Get my profile",
    description:
      "The token owner's account and public arbiter-profile settings: name, email, public slug, profile enabled, arbiter title/federation, bio, avatar/banner, accent color, social links.",
    group: "me",
    profile: "core",
    tier: "player",
    inputSchema: {},
    rest: [{ method: "GET", path: "/api/me/profile" }],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: "/api/me/profile" })),
  }),
  defineTool({
    name: "update_my_profile",
    title: "Update my profile",
    description:
      "Partially update the token owner's public profile (only the fields given; null clears). publicSlug: words of a-z / 0-9 joined by single hyphens, 3-80 characters, not shaped like a record id; spaces around it trimmed, blank or null = no slug; must be unique (409 otherwise). Needs a READ_WRITE token.",
    group: "me",
    profile: "core",
    tier: "player",
    inputSchema: profileUpdateSchema,
    rest: [{ method: "PATCH", path: "/api/me/profile" }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: z.infer<typeof profileUpdateSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: "/api/me/profile", body: args })),
  }),
  defineTool({
    name: "list_my_aliases",
    title: "List my arbiter aliases",
    description:
      "Arbiter-name aliases the token owner has claimed (historical tournaments credited to their public arbiter profile).",
    group: "me",
    profile: "core",
    tier: "player",
    inputSchema: {},
    rest: [{ method: "GET", path: "/api/me/aliases" }],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: "/api/me/aliases" })),
  }),
  defineTool({
    name: "suggest_aliases",
    title: "Suggest arbiter aliases",
    description:
      "Up to 10 unclaimed arbiter-name aliases that fuzzily match the token owner's name. Arbiter/admin accounts only (403 for players).",
    group: "me",
    profile: "core",
    tier: "read",
    inputSchema: {},
    rest: [{ method: "GET", path: "/api/me/aliases/suggest" }],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: "/api/me/aliases/suggest" })),
  }),
  defineTool({
    name: "claim_alias",
    title: "Claim arbiter alias",
    description:
      "Claim an arbiter-name alias (by aliasId from suggest_aliases, or by rawName) so its historical tournaments count on the owner's public profile. Arbiter/admin accounts only; 409 if claimed by someone else. Needs READ_WRITE.",
    group: "me",
    profile: "core",
    tier: "write",
    inputSchema: aliasClaimSchema,
    rest: [{ method: "POST", path: "/api/me/aliases" }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: z.infer<typeof aliasClaimSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: "/api/me/aliases", body: args })),
  }),
  defineTool({
    name: "remove_alias",
    title: "Remove arbiter alias",
    description:
      "Unclaim one of the token owner's arbiter aliases (the alias itself is kept, only the link to the user is removed). Needs READ_WRITE.",
    group: "me",
    profile: "core",
    tier: "player",
    inputSchema: { aliasId: z.string().trim().min(1).describe("Alias id from list_my_aliases") },
    rest: [{ method: "DELETE", path: "/api/me/aliases/{id}" }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: { aliasId: string }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "DELETE", path: fill("/api/me/aliases/{id}", { id: args.aliasId }) }),
      ),
  }),
  defineTool({
    name: "list_my_tokens",
    title: "List my API tokens",
    description:
      "The token owner's personal API tokens (name, prefix, scope, destructive flag, status, expiry, last use). Never returns secrets. New tokens can only be created in the browser.",
    group: "me",
    profile: "core",
    tier: "player",
    inputSchema: {},
    rest: [{ method: "GET", path: "/api/me/tokens" }],
    annotations: READ_ONLY,
    handler: async (_args: Record<string, never>, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: "/api/me/tokens" })),
  }),
  defineTool({
    name: "revoke_my_token",
    title: "Revoke my API token",
    description:
      "Revoke one of the owner's API tokens (idempotent). Revoking the token this session uses ends its access immediately. Needs READ_WRITE.",
    group: "me",
    profile: "core",
    tier: "player",
    inputSchema: { tokenId: z.string().trim().min(1).describe("Token id from list_my_tokens") },
    rest: [{ method: "DELETE", path: "/api/me/tokens/{id}" }],
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args: { tokenId: string }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "DELETE", path: fill("/api/me/tokens/{id}", { id: args.tokenId }) }),
      ),
  }),
];

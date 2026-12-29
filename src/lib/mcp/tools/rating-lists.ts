// Rating-list MCP tools (docs/plans/mcp-full-surface.md B3 "Rating lists"),
// profile `core`. The two lookups mirror their REST guard (requireAuth only),
// so the catalogue tiers them `player`; they are meant as the arbiter's rating
// lookup when adding players. Import and delete are manage-tier at REST.
// The multipart file-upload branch of POST /api/rating-lists stays call_api-only.

import { z } from "zod";
import { fideImportSchema, searchSchema } from "@/lib/validations/rating-list";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { fill, qs } from "../http";
import { apiErrorResult, apiResult } from "../result";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

async function call(ctx: McpContext, req: ApiReq) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: req.path, restMethod: req.method });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

/** Mirrors MIN_SEARCH_TERM / MAX_SEARCH_LIMIT in src/lib/rating-lists/search-query.ts (not imported: it pulls in Prisma). */
export const RATING_SEARCH_MIN_TERM = 2;
export const RATING_SEARCH_MAX_LIMIT = 400;

const searchInput = z
  .object({
    q: z
      .string()
      .trim()
      .optional()
      .describe("Name prefix (\"Mueller, Hans\"; umlaut variants are expanded), '*' prefix for contains, or an exact FIDE id / national id"),
    club: z.string().trim().optional().describe("Club name fragment (case-insensitive contains)"),
    type: searchSchema.shape.type.describe("Restrict to one list type; omit for all"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(RATING_SEARCH_MAX_LIMIT)
      .optional()
      .describe("Page size, default 50"),
    offset: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Pagination offset in merged people (each person once across pages; above 5000 the answer is empty with offsetTooLarge: narrow q/club)"),
  })
  .refine(
    (v) => (v.q?.length ?? 0) >= RATING_SEARCH_MIN_TERM || (v.club?.length ?? 0) >= RATING_SEARCH_MIN_TERM,
    { message: `q or club needs at least ${RATING_SEARCH_MIN_TERM} characters`, path: ["q"] },
  );

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_rating_lists",
    title: "List rating lists",
    description:
      "Imported rating lists (id, type DWZ / FIDE_STANDARD / FIDE_RAPID / FIDE_BLITZ / NATIONAL, validity period, import date, player count), newest first. nonEmpty hides half-imported empty lists (use it to pick a list for update_ratings_from_list). Arbiter rating lookup; read-only.",
    group: "rating_lists",
    profile: "core",
    tier: "player",
    inputSchema: {
      nonEmpty: z.boolean().optional().describe("true → only lists with at least one player"),
    },
    rest: [{ method: "GET", path: "/api/rating-lists" }],
    annotations: { readOnlyHint: true, openWorldHint: false },
    handler: async (args: { nonEmpty?: boolean }, ctx) =>
      call(ctx, {
        method: "GET",
        path: "/api/rating-lists",
        query: qs({ nonEmpty: args.nonEmpty ? "1" : undefined }),
      }),
  }),
  defineTool({
    name: "search_rating_list",
    title: "Search rating lists",
    description:
      "Arbiter rating lookup (DWZ / FIDE) across all non-empty imported rating lists, e.g. before add_player: by name, club, FIDE id or national id; entries from several lists are merged per person. Returns { entries, hasMore }. q or club needs ≥ 2 characters. Read-only.",
    group: "rating_lists",
    profile: "core",
    tier: "player",
    inputSchema: searchInput,
    rest: [{ method: "GET", path: "/api/rating-lists/search" }],
    annotations: { readOnlyHint: true, openWorldHint: false },
    handler: async (args: z.infer<typeof searchInput>, ctx) =>
      call(ctx, {
        method: "GET",
        path: "/api/rating-lists/search",
        query: qs({
          q: args.q || undefined,
          club: args.club || undefined,
          type: args.type,
          limit: args.limit,
          offset: args.offset,
        }),
      }),
  }),
  defineTool({
    name: "import_fide_rating_list",
    title: "Import FIDE rating list",
    description:
      "Download the current FIDE rating list (standard, rapid or blitz) from fide.com and import it, replacing the stored list of that type for the same period, then refresh the club directory. Slow (large download; may hit the 60 s MCP limit). Arbiter/admin only. Returns the stored list.",
    group: "rating_lists",
    profile: "core",
    tier: "write",
    inputSchema: fideImportSchema,
    rest: [{ method: "POST", path: "/api/rating-lists" }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: true },
    handler: async (args: z.infer<typeof fideImportSchema>, ctx) =>
      call(ctx, { method: "POST", path: "/api/rating-lists", body: { type: args.type } }),
  }),
  defineTool({
    name: "delete_rating_list",
    title: "Delete rating list",
    description:
      "Permanently delete an imported rating list and all its entries (tournament players keep their copied ratings). Arbiter/admin only. Destructive: needs a token with allowDestructive.",
    group: "rating_lists",
    profile: "core",
    tier: "destructive",
    inputSchema: { ratingListId: z.string().trim().min(1).describe("Rating list id from list_rating_lists") },
    rest: [{ method: "DELETE", path: "/api/rating-lists/{id}" }],
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    handler: async (args: { ratingListId: string }, ctx) =>
      call(ctx, {
        method: "DELETE",
        path: fill("/api/rating-lists/{id}", { id: args.ratingListId }),
      }),
  }),
];

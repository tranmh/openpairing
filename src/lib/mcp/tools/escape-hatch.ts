// Escape hatch (docs/plans/mcp-full-surface.md B4): `list_api_routes` exposes
// the REST catalogue, `call_api` dispatches to any catalogued route. Both are
// registered with tier `public`; `call_api` applies the matched route's own
// tier (and the derived destructive requirement) per call, and the REST layer
// behind `ctx.callApi` stays the single enforcement point.

import { z } from "zod";
import { isCookieOnlyApiRoute, isDestructiveApiRoute } from "@/lib/api-token/scope";
import { ApiCallError, type CallApiResult } from "../api-client";
import {
  EXCLUSION_REASON_TEXT,
  listCatalog,
  resolveApiRoute,
  type CatalogListItem,
} from "../api-catalog";
import { requireTier } from "../context";
import { apiErrorResult, apiResult, errorResult, fileResult, jsonResult } from "../result";
import { defineTool, type HttpMethod, type ToolDefinition, type ToolGroup } from "../types";

const TOOL_GROUPS = [
  "public",
  "tournaments",
  "players",
  "rounds",
  "teams",
  "stages",
  "settings",
  "operations",
  "exports",
  "broadcast",
  "images",
  "events",
  "rating_lists",
  "admin",
  "me",
] as const satisfies readonly ToolGroup[];

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const satisfies readonly HttpMethod[];

/** Above this many matches, `includeSchemas` is ignored (keeps the answer small). */
export const MAX_ROUTES_WITH_SCHEMAS = 30;

const listInput = {
  group: z.enum(TOOL_GROUPS).optional().describe("Only routes of this tool group"),
  method: z.enum(HTTP_METHODS).optional().describe("Only routes with this HTTP method"),
  search: z.string().trim().min(1).max(100).optional().describe("Case-insensitive match on path, description or curated tool name"),
  includeSchemas: z
    .boolean()
    .optional()
    .describe(`Add the JSON Schema of each route's body (only when ≤ ${MAX_ROUTES_WITH_SCHEMAS} routes match)`),
};

type ListArgs = {
  group?: (typeof TOOL_GROUPS)[number];
  method?: HttpMethod;
  search?: string;
  includeSchemas?: boolean;
};

const queryValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);

const callInput = {
  method: z.enum(HTTP_METHODS).describe("HTTP method"),
  path: z
    .string()
    .trim()
    .min(5)
    .max(512)
    .describe('Concrete REST path, e.g. "/api/tournaments/abc123/rounds/2" (no query string; use `query`)'),
  query: z.record(z.string(), queryValue).optional().describe("Query-string parameters"),
  body: z.unknown().optional().describe("JSON body (or flat form fields when `files` is given)"),
  files: z
    .array(
      z.object({
        field: z.string().min(1).max(100),
        filename: z.string().min(1).max(255),
        contentType: z.string().min(1).max(255),
        base64: z.string().min(1),
      }),
    )
    .max(10)
    .optional()
    .describe("Files to upload as multipart/form-data (≤ 8 MB in total)"),
  accept: z
    .enum(["auto", "file"])
    .optional()
    .describe('"auto" (default): JSON/text inline, binary as an attached file. "file": always attach a successful body as a file (large JSON/CSV downloads).'),
};

type CallArgs = {
  method: HttpMethod;
  path: string;
  query?: Record<string, string | number | boolean | string[]>;
  body?: unknown;
  files?: Array<{ field: string; filename: string; contentType: string; base64: string }>;
  accept?: "auto" | "file";
};

/** Drop a trailing slash; Next.js would 308 it and the dispatcher refuses redirects. */
function trimTrailingSlash(path: string): string {
  return path.length > 5 && path.endsWith("/") ? path.replace(/\/+$/, "") : path;
}

function filenameFor(path: string, res: CallApiResult, ext: string): string {
  if (res.filename) return res.filename;
  const last = path.split("/").filter(Boolean).pop() ?? "download";
  return /\.[a-z0-9]+$/i.test(last) ? last : `${last}.${ext}`;
}

function asFile(method: HttpMethod, path: string, res: CallApiResult) {
  const mimeType = res.contentType.split(";")[0]?.trim() || "application/octet-stream";
  if (res.bodyKind === "json") {
    return fileResult({
      base64: Buffer.from(JSON.stringify(res.json, null, 2), "utf8").toString("base64"),
      mimeType: "application/json",
      filename: filenameFor(path, res, "json"),
      restPath: path,
      restMethod: method,
    });
  }
  if (res.bodyKind === "text") {
    return fileResult({
      base64: Buffer.from(res.text, "utf8").toString("base64"),
      mimeType,
      filename: filenameFor(path, res, "txt"),
      restPath: path,
      restMethod: method,
    });
  }
  return apiResult(res, { restPath: path, restMethod: method });
}

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_api_routes",
    title: "List REST API routes",
    description:
      "List the OpenPairing REST routes callable through call_api: method, path template, required tier, destructive flag, body/query description and the curated tool that wraps it (prefer that tool). Filter by group, method or search text; includeSchemas adds body JSON Schemas for small result sets.",
    group: "escape_hatch",
    profile: "lean",
    tier: "public",
    inputSchema: listInput,
    rest: [],
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args: ListArgs) => {
      const all = listCatalog({ group: args.group, method: args.method, search: args.search });
      const withSchemas = args.includeSchemas === true && all.length <= MAX_ROUTES_WITH_SCHEMAS;
      const routes: CatalogListItem[] = withSchemas
        ? listCatalog({ group: args.group, method: args.method, search: args.search, includeSchemas: true })
        : all;
      return jsonResult({
        count: routes.length,
        routes,
        ...(args.includeSchemas && !withSchemas
          ? { note: `Schemas omitted: ${all.length} routes match (max ${MAX_ROUTES_WITH_SCHEMAS}). Narrow with group/method/search.` }
          : {}),
      });
    },
  }),
  defineTool({
    name: "call_api",
    title: "Call a REST API route",
    description:
      "Call any catalogued OpenPairing REST route (see list_api_routes) with your token. Prefer the curated tools; use this for routes without one. The route's own tier applies (destructive routes need a token with allowDestructive). Auth/session, impersonation, portal and internal routes are refused. REST errors are passed through unchanged.",
    group: "escape_hatch",
    profile: "lean",
    tier: "public",
    inputSchema: callInput,
    rest: [],
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    handler: async (args: CallArgs, ctx) => {
      const method = args.method.toUpperCase() as HttpMethod;
      const raw = args.path.trim();
      if (/[?#]/.test(raw)) {
        return errorResult("Pass query parameters via `query`, not in `path`.", { code: "invalidPath" });
      }
      if (!raw.startsWith("/api/")) {
        return errorResult('`path` must start with "/api/".', { code: "invalidPath" });
      }
      const path = trimTrailingSlash(raw);

      if (isCookieOnlyApiRoute(method, path)) {
        return errorResult(
          `${method} ${path} is cookie-only: API tokens can never call it (credential / session routes).`,
          { code: "cookieOnly" },
        );
      }

      const resolved = resolveApiRoute(method, path);
      if (resolved.kind === "unknown") {
        return errorResult(`Unknown API route: ${method} ${path}. Use list_api_routes to find the right path.`, {
          code: "unknownRoute",
        });
      }
      if (resolved.kind === "excluded") {
        const { exclusion } = resolved;
        return errorResult(
          `${method} ${path} is not available through MCP (${exclusion.reason}: ${EXCLUSION_REASON_TEXT[exclusion.reason]}).`,
          { code: "excludedRoute", reason: exclusion.reason, path: exclusion.path },
        );
      }
      if (resolved.kind === "method_not_allowed") {
        return errorResult(
          `${method} is not supported on ${resolved.path}. Allowed: ${resolved.allowed.join(", ")}.`,
          { code: "methodNotAllowed", path: resolved.path, allowed: resolved.allowed },
        );
      }

      const { entry } = resolved;
      // GET on an admin/super_admin route only needs the role, not READ_WRITE
      // scope — same rule as the curated read-only admin tools and REST.
      const denied = requireTier(ctx, entry.tier, { readOnly: method === "GET" });
      if (denied) return denied;
      if (entry.destructive || isDestructiveApiRoute(method, path)) {
        const deniedDestructive = requireTier(ctx, "destructive");
        if (deniedDestructive) return deniedDestructive;
      }

      if (method === "GET" && (args.body !== undefined || (args.files && args.files.length > 0))) {
        return errorResult("GET requests take no body or files; use `query`.", { code: "invalidBody" });
      }

      let res: CallApiResult;
      try {
        res = await ctx.callApi({
          method,
          path,
          ...(args.query ? { query: args.query } : {}),
          ...(args.body !== undefined ? { body: args.body } : {}),
          ...(args.files && args.files.length > 0 ? { files: args.files } : {}),
        });
      } catch (err) {
        if (err instanceof ApiCallError) return apiErrorResult(err);
        throw err;
      }

      if (args.accept === "file" && res.ok) return asFile(method, path, res);
      return apiResult(res, { restPath: path, restMethod: method });
    },
  }),
];

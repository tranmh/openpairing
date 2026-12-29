/**
 * Shared contracts for the MCP tool catalogue (docs/plans/mcp-full-surface.md,
 * B1 tiers, B9 module layout). Every tool module under `src/lib/mcp/tools/`
 * exports `ToolDefinition`s built with `defineTool`; `registry.ts` collects
 * them and the route file registers them in one loop. Keep this file
 * dependency-light (types + tiny pure helpers only) so tool modules and the
 * route catalogue can import it without pulling in the SDK or Prisma.
 */

import type { ZodRawShape, ZodTypeAny } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpAuthInfo } from "./auth";
import type { CallApiOptions, CallApiResult } from "./api-client";
import type { McpHeaders } from "./rate-limit";

export type { McpAuthInfo } from "./auth";
export type { CallApiOptions, CallApiResult } from "./api-client";

/**
 * Access tier a tool (or catalogue route) requires. Ordered from least to
 * most privileged; `requireTier` in context.ts implements the ladder:
 *
 *  public       – no token needed (IP rate-limited)
 *  player       – any valid token (PLAYER included); `/api/me/**` only
 *  read         – token + canManageTournaments(role)
 *  write        – read + scope READ_WRITE
 *  destructive  – write + allowDestructive
 *  admin        – write + isAdminTier(role)
 *  super_admin  – admin + role SUPER_ADMIN
 */
export type McpTier =
  | "public"
  | "player"
  | "read"
  | "write"
  | "destructive"
  | "admin"
  | "super_admin";

/** Catalogue-level tier: like McpTier but without `destructive`, which is derived from `isDestructiveApiRoute()`. */
export type ApiTier = Exclude<McpTier, "destructive">;

export type ToolGroup =
  | "public"
  | "tournaments"
  | "players"
  | "rounds"
  | "teams"
  | "stages"
  | "settings"
  | "operations"
  | "exports"
  | "broadcast"
  | "images"
  | "events"
  | "rating_lists"
  | "admin"
  | "me"
  | "escape_hatch";

/** Lowest profile that includes a tool. lean ⊂ core ⊂ full. */
export type ToolProfile = "lean" | "core" | "full";

export const TOOL_PROFILES: readonly ToolProfile[] = ["lean", "core", "full"];

export function profileIncludes(selected: ToolProfile, toolProfile: ToolProfile): boolean {
  return TOOL_PROFILES.indexOf(toolProfile) <= TOOL_PROFILES.indexOf(selected);
}

export type HttpMethod = CallApiOptions["method"];

/** One REST call a tool maps onto; used by the catalogue cross-reference test, never at runtime. */
export interface RestRef {
  method: HttpMethod;
  /** Path template as in the catalogue, e.g. "/api/tournaments/{id}/rounds/{n}". */
  path: string;
}

/**
 * Per-call context handed to every tool handler. `callApi` is already bound
 * to the caller's auth (or anonymous) and locale; handlers never see the raw
 * SDK `extra`.
 */
export interface McpContext {
  auth: McpAuthInfo | null;
  headers: McpHeaders;
  /** Locale forwarded to REST as NEXT_LOCALE (default "en"): messages. */
  locale: string;
  /**
   * Locale for names REST generates and persists (stage names, group labels),
   * forwarded as `x-openpairing-name-locale`: the locale the client really
   * sent, else the application default — never the "en" message default.
   * A call may override it (`nameLocale` on the request, e.g. a tool's
   * explicit `locale` argument).
   */
  nameLocale: string;
  clientIp?: string;
  signal?: AbortSignal;
  callApi: (req: Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">) => Promise<CallApiResult>;
}

export type ToolInput = ZodRawShape | ZodTypeAny;

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolDefinition<I extends ToolInput = ToolInput> {
  /** snake_case, unique across the registry. */
  name: string;
  title: string;
  /** ≤ 400 chars; states tournament-type applicability and side effects. */
  description: string;
  group: ToolGroup;
  profile: ToolProfile;
  tier: McpTier;
  inputSchema: I;
  /** REST routes this tool wraps (empty only for DB-direct public tools and list_api_routes). */
  rest: RestRef[];
  annotations?: ToolAnnotations;
  // `args` is intentionally loose here: the SDK validates against inputSchema
  // before calling, and each module narrows with its own schema type.
  handler: (args: never, ctx: McpContext) => Promise<CallToolResult>;
}

/** Identity helper that pins the generic so modules get typed `args`. */
export function defineTool<I extends ToolInput, A>(def: {
  name: string;
  title: string;
  description: string;
  group: ToolGroup;
  profile: ToolProfile;
  tier: McpTier;
  inputSchema: I;
  rest: RestRef[];
  annotations?: ToolAnnotations;
  handler: (args: A, ctx: McpContext) => Promise<CallToolResult>;
}): ToolDefinition<I> {
  return def as unknown as ToolDefinition<I>;
}

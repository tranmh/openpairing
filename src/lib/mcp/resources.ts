// MCP resources (docs/plans/mcp-full-surface.md B7).
//
//  players://{pkz}                  public, DB-direct rating history
//  clubs://{clubKey}                public, DB-direct club profile
//  tournaments://{id}               gated like tool get_tournament
//  tournaments://{id}/standings     gated like tool get_standings
//  tournaments://{id}/rounds/{n}    gated like tool get_round
//  tournaments://{id}/players       gated like tool list_players
//  openpairing://api-catalog        public, the REST catalogue behind call_api
//
// Tournament resources delegate to the curated tool handlers from the registry
// (one code path): same access gate (requireToolAccess of that tool), same
// loopback REST hop with the caller's token, same trim.

import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { GetPlayerRatingHistoryInput, getClubProfile, getPlayerRatingHistory } from "./tools";
import { buildContext, requireTier, requireToolAccess, type McpRequestExtra } from "./context";
import { enforceMcpRateLimit, McpRateLimitError } from "./rate-limit";
import { ALL_TOOLS, toolInputObject } from "./registry";
import { listCatalog } from "./api-catalog";
import type { McpContext, ToolDefinition } from "./types";

export const API_CATALOG_RESOURCE_URI = "openpairing://api-catalog";

type Vars = Record<string, string | string[]>;

function firstVar(vars: Vars, key: string): string {
  const v = vars[key];
  const s = Array.isArray(v) ? v[0] : v;
  if (!s) throw new Error(`Missing resource variable {${key}}`);
  return decodeURIComponent(s);
}

function jsonContents(uri: URL, data: unknown) {
  return {
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(data, null, 2) }],
  };
}

type AccessCheck = (ctx: McpContext) => CallToolResult | null;

/** Public resources: no token needed. */
const PUBLIC_ACCESS: AccessCheck = (ctx) => requireTier(ctx, "public");

function resultText(res: CallToolResult): string {
  return res.content
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("\n");
}

async function gate(name: string, extra: McpRequestExtra, check: AccessCheck): Promise<McpContext> {
  const ctx = buildContext(extra);
  const denied = check(ctx);
  if (denied) {
    // Same wording as the tool gate ("Authentication required: …" / "Forbidden: …").
    throw new Error(resultText(denied).replace("this tool", `resource ${name}`) || `Forbidden: resource ${name}`);
  }
  try {
    await enforceMcpRateLimit(`resource:${name}`, extra.requestInfo?.headers, extra.authInfo);
  } catch (err) {
    if (err instanceof McpRateLimitError) {
      throw new Error(`Too many requests, retry after ${Math.ceil(err.retryAfterMs / 1000)}s.`);
    }
    throw err;
  }
  return ctx;
}

/** Turn a tool result back into data: isError → throw its text, else parse the JSON text. */
function unwrapToolResult(res: CallToolResult): unknown {
  const text = resultText(res);
  if (res.isError) throw new Error(text || "Tool call failed");
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Tournament resource kinds and the curated tool each one delegates to (exported for tests). */
export const TOURNAMENT_RESOURCES = {
  tournament: {
    template: "tournaments://{id}",
    tool: "get_tournament",
    title: "Tournament",
    description: "A tournament's settings summary, round list and counts (arbiter/admin token).",
  },
  standings: {
    template: "tournaments://{id}/standings",
    tool: "get_standings",
    title: "Tournament standings",
    description: "Current standings of a tournament, tiebreaks folded per row (arbiter/admin token).",
  },
  round: {
    template: "tournaments://{id}/rounds/{n}",
    tool: "get_round",
    title: "Tournament round",
    description: "Pairings and results of one round, individual or team shape (arbiter/admin token).",
  },
  players: {
    template: "tournaments://{id}/players",
    tool: "list_players",
    title: "Tournament players",
    description: "The tournament's player list in starting-rank order (arbiter/admin token).",
  },
} as const;

export type TournamentResourceKind = keyof typeof TOURNAMENT_RESOURCES;

function resourceTool(name: string): ToolDefinition {
  const tool = ALL_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`Resource tool ${name} is not registered`);
  return tool;
}

/** Read one tournament resource by running its curated tool handler (the caller is already gated). */
export async function readTournamentResource(
  ctx: McpContext,
  kind: TournamentResourceKind,
  params: { id: string; n?: string },
): Promise<unknown> {
  const def = TOURNAMENT_RESOURCES[kind];
  if (kind === "round" && !/^\d+$/.test(params.n ?? "")) {
    throw new Error("Round number must be a positive integer");
  }
  const tool = resourceTool(def.tool);
  const raw = {
    tournamentId: params.id,
    ...(kind === "round" ? { roundNumber: Number(params.n) } : {}),
  };
  const schema = toolInputObject(tool);
  const parsed = schema ? schema.safeParse(raw) : { success: true as const, data: raw };
  if (!parsed.success) throw new Error(`Invalid resource address: ${parsed.error.message}`);
  return unwrapToolResult(await tool.handler(parsed.data as never, ctx));
}

/** Compact catalogue rows (same view as list_api_routes without schemas). */
export function apiCatalogResourceData(): unknown {
  return listCatalog();
}

export function registerResources(server: McpServer): void {
  server.registerResource(
    "player",
    new ResourceTemplate("players://{pkz}", { list: undefined }),
    {
      title: "Player",
      description: "A player's rating history, addressed by PKZ.",
      mimeType: "application/json",
    },
    async (uri, variables, extra) => {
      const parsed = GetPlayerRatingHistoryInput.safeParse({ pkz: firstVar(variables, "pkz") });
      if (!parsed.success) throw new Error(`Invalid resource address: ${parsed.error.message}`);
      await gate("players", extra, PUBLIC_ACCESS);
      const history = await getPlayerRatingHistory(parsed.data);
      return jsonContents(uri, { pkz: parsed.data.pkz, ratingHistory: history });
    },
  );

  server.registerResource(
    "club",
    new ResourceTemplate("clubs://{clubKey}", { list: undefined }),
    {
      title: "Club",
      description: "A club's profile and top players, addressed by clubKey.",
      mimeType: "application/json",
    },
    async (uri, variables, extra) => {
      const clubKey = firstVar(variables, "clubKey");
      await gate("clubs", extra, PUBLIC_ACCESS);
      return jsonContents(uri, await getClubProfile({ clubKey }));
    },
  );

  for (const [kind, def] of Object.entries(TOURNAMENT_RESOURCES) as [
    TournamentResourceKind,
    (typeof TOURNAMENT_RESOURCES)[TournamentResourceKind],
  ][]) {
    server.registerResource(
      `tournament-${kind}`,
      new ResourceTemplate(def.template, { list: undefined }),
      { title: def.title, description: def.description, mimeType: "application/json" },
      async (uri, variables, extra) => {
        const tool = resourceTool(def.tool);
        const ctx = await gate(`tournaments:${kind}`, extra, (c) => requireToolAccess(c, tool));
        const params = {
          id: firstVar(variables, "id"),
          ...(kind === "round" ? { n: firstVar(variables, "n") } : {}),
        };
        return jsonContents(uri, await readTournamentResource(ctx, kind, params));
      },
    );
  }

  server.registerResource(
    "api-catalog",
    API_CATALOG_RESOURCE_URI,
    {
      title: "REST API catalogue",
      description:
        "Every REST route reachable through call_api: method, path template, tier, response kind, curated tools.",
      mimeType: "application/json",
    },
    async (uri, extra) => {
      await gate("api-catalog", extra, PUBLIC_ACCESS);
      return jsonContents(uri, apiCatalogResourceData());
    },
  );
}

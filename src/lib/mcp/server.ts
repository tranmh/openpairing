// MCP server wiring (docs/plans/mcp-full-surface.md B9): the one registration
// loop shared by the route and the tests. Per tool call:
//   buildContext → requireToolAccess (tier + derived destructive) → rate limit
//   → handler; ApiCallError → apiErrorResult, anything else → logged +
//   generic errorResult (no raw message).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ApiCallError, type CallApiOptions, type CallApiResult } from "./api-client";
import { buildContext, requireToolAccess, type McpRequestExtra } from "./context";
import { enforceMcpRateLimit, McpRateLimitError } from "./rate-limit";
import { apiErrorResult, errorResult } from "./result";
import { selectTools } from "./registry";
import { registerResources } from "./resources";
import { registerPrompts } from "./prompts";
import type { ToolDefinition, ToolProfile } from "./types";

export const MCP_SERVER_INFO = { name: "openpairing2-mcp", version: "2.0.0" } as const;

const JSON_CONTENT_TYPE = /^\s*application\/(?:[\w.+-]+\+)?json\b/i;

/**
 * JSON-RPC "Parse error" (-32700) for a POST whose JSON body does not parse,
 * or null when the request may go on to mcp-handler. mcp-handler leaves a
 * rejected `req.json()` unhandled and the response never completes, so the
 * route checks a clone of the body first.
 */
export async function rejectUnparseableJsonRpc(req: Request): Promise<Response | null> {
  if (req.method !== "POST") return null;
  if (!JSON_CONTENT_TYPE.test(req.headers.get("content-type") ?? "")) return null;
  try {
    await req.clone().json();
    return null;
  } catch {
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null },
      { status: 400 },
    );
  }
}

export interface RunToolOptions {
  /** Override the loopback dispatcher (tests). */
  callApi?: (o: CallApiOptions) => Promise<CallApiResult>;
}

export async function runTool(
  tool: ToolDefinition,
  args: unknown,
  extra: McpRequestExtra,
  opts: RunToolOptions = {},
): Promise<CallToolResult> {
  const ctx = buildContext(extra, { callApi: opts.callApi });
  const denied = requireToolAccess(ctx, tool);
  if (denied) return denied;
  try {
    await enforceMcpRateLimit(tool.name, extra.requestInfo?.headers, extra.authInfo);
  } catch (err) {
    if (err instanceof McpRateLimitError) {
      const retryAfterSeconds = Math.ceil(err.retryAfterMs / 1000);
      return errorResult(`Too many requests, retry after ${retryAfterSeconds}s.`, {
        code: "RATE_LIMITED",
        retryAfterSeconds,
      });
    }
    throw err;
  }
  try {
    return await tool.handler(args as never, ctx);
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    // Unexpected failure (bug, DB error, …): log it server-side and return a
    // generic message — raw exception text can leak internals to the client.
    console.error(`[mcp] tool ${tool.name} failed`, err);
    return errorResult(`${tool.name} failed`);
  }
}

export function registerTools(
  server: McpServer,
  tools: readonly ToolDefinition[],
  opts: RunToolOptions = {},
): void {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        ...(tool.annotations ? { annotations: tool.annotations } : {}),
      },
      (args: unknown, extra: McpRequestExtra) => runTool(tool, args, extra, opts),
    );
  }
}

/** Everything a profile's server exposes: its tools, all resources, all prompts. */
export function initializeMcpServer(server: McpServer, profile: ToolProfile, opts: RunToolOptions = {}): void {
  registerTools(server, selectTools(profile), opts);
  registerResources(server);
  registerPrompts(server);
}

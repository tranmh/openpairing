// MCP tool rate limiting (moved out of tools.ts; docs/plans/mcp-full-surface.md A5).
//
// Reuses the shared/persisted limiter (consumeRateLimit) the public REST
// routes use. mcp-handler (backed by the MCP SDK's
// StreamableHTTPServerTransport) threads the raw request headers through to
// each tool call as `extra.requestInfo.headers` and the verified token as
// `extra.authInfo`.
//
//  - anonymous calls:     `mcp:<tool>:<ip>`             30 / min
//  - token-authenticated: `mcp:<tool>:token:<tokenId>`  240 / min (an agent
//    driving a round makes many calls). The loopback REST hop still hits
//    each route's own per-IP limiter on top.

import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { consumeRateLimit } from "@/lib/rate-limit";
import { toMcpAuthContext } from "./auth";

export const MCP_RATE_LIMIT_MAX = 30;
export const MCP_TOKEN_RATE_LIMIT_MAX = 240;
export const MCP_RATE_LIMIT_WINDOW_MS = 60 * 1000;

/** Isomorphic header bag shape mcp-handler/the MCP SDK hands tool calls via `extra.requestInfo.headers`. */
export type McpHeaders = Record<string, string | string[] | undefined> | undefined;

function firstHeaderValue(headers: McpHeaders, name: string): string | undefined {
  const value = headers?.[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Client IP from `x-forwarded-for` (first hop) or `x-real-ip`; undefined when
 * neither is present, so the loopback hop does not forward a bogus
 * `x-forwarded-for: unknown`. The limiter key uses "unknown" as its own
 * fallback (see enforceMcpRateLimit).
 */
export function clientIpFromHeaders(headers: McpHeaders): string | undefined {
  const forwardedFor = firstHeaderValue(headers, "x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor) return forwardedFor;
  return firstHeaderValue(headers, "x-real-ip")?.trim() || undefined;
}

export class McpRateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super("Too many requests. Please slow down.");
    this.name = "McpRateLimitError";
  }
}

/**
 * Enforce the per-tool rate limit. Call at the top of every tool wrapper
 * with `extra.requestInfo?.headers` and `extra.authInfo`. Throws
 * McpRateLimitError when over budget; the route maps that into an MCP tool
 * error result.
 */
export async function enforceMcpRateLimit(
  toolName: string,
  headers: McpHeaders,
  authInfo?: AuthInfo | null,
): Promise<void> {
  const auth = toMcpAuthContext(authInfo);
  const rl = auth
    ? await consumeRateLimit(
        `mcp:${toolName}:token:${auth.tokenId}`,
        MCP_TOKEN_RATE_LIMIT_MAX,
        MCP_RATE_LIMIT_WINDOW_MS,
      )
    : await consumeRateLimit(
        `mcp:${toolName}:${clientIpFromHeaders(headers) ?? "unknown"}`,
        MCP_RATE_LIMIT_MAX,
        MCP_RATE_LIMIT_WINDOW_MS,
      );
  if (!rl.allowed) {
    throw new McpRateLimitError(rl.retryAfterMs);
  }
}

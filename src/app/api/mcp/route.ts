/**
 * MCP (Model Context Protocol) server endpoint, mounted at `/api/mcp` (this file; mcp-handler basePath "/api" answers exactly that path)
 * (Streamable HTTP via `mcp-handler`). See `docs/mcp-endpoint.md` for client
 * configuration and `docs/plans/mcp-full-surface.md` (B8, B9) for the design.
 *
 * Thin transport shell: tools come from `src/lib/mcp/registry.ts` and are
 * registered by `initializeMcpServer` (`src/lib/mcp/server.ts`) in one loop:
 *   buildContext → requireToolAccess (tier) → rate limit → handler
 * Tool handlers reach business logic through the REST routes (loopback
 * `ctx.callApi`), so REST stays the single enforcement point.
 *
 * Profiles (`?profile=lean|core|full`, env `MCP_TOOL_PROFILE`, default core)
 * pick which tools are listed; one handler per profile is built lazily and
 * memoised.
 *
 * Auth: `withMcpAuth(…, { required: false })`. No Bearer → anonymous (public
 * tools only). A personal API token (`Authorization: Bearer opk_…`) is
 * verified by `verifyMcpBearer`; an invalid one is answered 401 +
 * WWW-Authenticate before any tool runs.
 */
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { verifyMcpBearer } from "@/lib/mcp/auth";
import { profileFromRequest } from "@/lib/mcp/registry";
import { initializeMcpServer, MCP_SERVER_INFO, rejectUnparseableJsonRpc } from "@/lib/mcp/server";
import type { ToolProfile } from "@/lib/mcp/types";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

const handlers = new Map<ToolProfile, (req: Request) => Promise<Response>>();

function handlerFor(profile: ToolProfile): (req: Request) => Promise<Response> {
  let handler = handlers.get(profile);
  if (!handler) {
    handler = createMcpHandler(
      (server) => initializeMcpServer(server, profile),
      { serverInfo: { ...MCP_SERVER_INFO } },
      { basePath: "/api", maxDuration: 60 },
    );
    handlers.set(profile, handler);
  }
  return handler;
}

// Malformed JSON → JSON-RPC -32700 here; mcp-handler would leave the
// rejected req.json() unhandled and never answer.
const handler = async (req: Request) =>
  (await rejectUnparseableJsonRpc(req)) ?? handlerFor(profileFromRequest(req))(req);

// required:false — anonymous callers keep the public tools; a present but
// invalid Bearer is rejected with 401 by verifyMcpBearer throwing.
const authHandler = withMcpAuth(handler, verifyMcpBearer, {
  required: false,
  resourceUrl: getServerBaseUrl(),
});

export { authHandler as GET, authHandler as POST, authHandler as DELETE };

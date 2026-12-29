/**
 * Base URL for server-to-self loopback calls (the MCP dispatcher in
 * src/lib/mcp/api-client.ts). Deliberately NOT getServerBaseUrl(): that is
 * hardcoded to the public https origin in production, which would send the
 * hop out through Caddy and the internet. The container runs `node
 * server.js` on PORT (default 3000), so loopback hits it directly.
 *
 * Override with INTERNAL_API_BASE_URL for multi-instance / unusual deploys.
 */
export function getInternalApiBaseUrl(): string {
  const explicit = process.env.INTERNAL_API_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const port = process.env.PORT?.trim() || "3000";
  return `http://127.0.0.1:${port}`;
}

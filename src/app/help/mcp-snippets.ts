// Copyable MCP client configuration for the help page section `#mcp`
// (docs/mcp-endpoint.md, "Client configuration"). Shared by every locale's
// help content so the snippets are byte-identical across languages; code is
// never translated. `{origin}` is substituted with the server base URL when
// the page renders (see resolveHelpCode in ./content).

const ENDPOINT = "{origin}/api/mcp";
const SERVER_NAME = "openpairing2";
/** Token placeholder; real tokens are `opk_` + 64 hex characters. */
const TOKEN = "opk_…";

function mcpServers(server: Record<string, unknown>): string {
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: server } }, null, 2);
}

export const MCP_SNIPPETS = {
  /** The endpoint URL itself. */
  endpoint: ENDPOINT,
  /** Anonymous config for clients that accept remote servers (Streamable HTTP). */
  httpConfig: mcpServers({ url: ENDPOINT }),
  /** Claude Code CLI, anonymous. */
  claudeCode: `claude mcp add --transport http ${SERVER_NAME} ${ENDPOINT}`,
  /** stdio-only clients bridged through mcp-remote, anonymous. */
  stdioConfig: mcpServers({ command: "npx", args: ["-y", "mcp-remote", ENDPOINT] }),
  /** HTTP config with a personal API token. */
  httpConfigToken: mcpServers({
    url: ENDPOINT,
    headers: { Authorization: `Bearer ${TOKEN}` },
  }),
  /** Claude Code CLI with a personal API token. */
  claudeCodeToken: `claude mcp add --transport http ${SERVER_NAME} ${ENDPOINT} --header "Authorization: Bearer ${TOKEN}"`,
} as const;

/** In-app page where a signed-in user creates a personal API token. */
export const API_TOKENS_URL = "/account/tokens";

/**
 * Raw JSON-RPC client for the MCP endpoint (`/api/mcp`, Streamable HTTP).
 *
 * The server is stateless: every request is a self-contained POST and may be
 * answered as plain JSON or as an SSE stream with one `data:` frame; both are
 * parsed. Auth is the personal API token only (no cookie jar), so a spec
 * can't pass on a session cookie by accident.
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
export const MCP_URL = `${BASE_URL}/api/mcp`;

export interface McpContentItem {
  type: string;
  text?: string;
  resource?: { uri: string; mimeType?: string; text?: string; blob?: string };
}

export interface McpToolResult {
  content?: McpContentItem[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}

export interface RpcMessage {
  result?: McpToolResult & {
    serverInfo?: { name: string; version: string };
    tools?: Array<{ name: string; description?: string }>;
  };
  error?: { code: number; message: string };
}

export interface RpcResponse {
  status: number;
  headers: Headers;
  message: RpcMessage | null;
}

let rpcId = 0;

export interface RpcOptions {
  /** Personal API token (sent as `Authorization: Bearer <token>`). */
  token?: string;
  /** Raw Authorization header value (overrides `token`), for malformed-header tests. */
  rawAuthorization?: string;
  /** Tool profile (`?profile=lean|core|full`). */
  profile?: "lean" | "core" | "full";
}

export async function rpc(
  method: string,
  params: Record<string, unknown>,
  opts: RpcOptions = {},
): Promise<RpcResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-06-18",
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.rawAuthorization) headers.Authorization = opts.rawAuthorization;
  const url = opts.profile ? `${MCP_URL}?profile=${opts.profile}` : MCP_URL;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, message: parseRpcBody(text) };
}

export function parseRpcBody(text: string): RpcMessage | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed) as RpcMessage;
    } catch {
      return null;
    }
  }
  // SSE: take the last `data:` line that parses as JSON.
  const frames = trimmed
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim());
  for (let i = frames.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(frames[i]) as RpcMessage;
    } catch {
      // keep looking
    }
  }
  return null;
}

export function initialize(opts: RpcOptions = {}): Promise<RpcResponse> {
  return rpc(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "openpairing2-e2e", version: "1.0.0" },
    },
    opts,
  );
}

export function callTool(
  name: string,
  args: Record<string, unknown>,
  opts: RpcOptions = {},
): Promise<RpcResponse> {
  return rpc("tools/call", { name, arguments: args }, opts);
}

/** Concatenated text content of a tools/call result. */
export function toolText(res: RpcResponse): string {
  return (res.message?.result?.content ?? []).map((c) => c.text ?? "").join("\n");
}

/** A successful tool call's JSON text body; throws with the error text otherwise. */
export function toolJson<T = unknown>(res: RpcResponse): T {
  const result = res.message?.result;
  if (res.status !== 200 || !result || result.isError) {
    throw new Error(
      `MCP tool call failed (HTTP ${res.status}): ${
        result ? toolText(res) : JSON.stringify(res.message)
      }`,
    );
  }
  return JSON.parse(toolText(res)) as T;
}

/** Call a tool and return its parsed JSON body (throws on isError). */
export async function callToolJson<T = unknown>(
  name: string,
  args: Record<string, unknown>,
  opts: RpcOptions = {},
): Promise<T> {
  return toolJson<T>(await callTool(name, args, opts));
}

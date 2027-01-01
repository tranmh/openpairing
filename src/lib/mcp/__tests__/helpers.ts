// Shared test helpers for MCP tool modules (docs/plans/mcp-full-surface.md B9).
//
//   const ctx = makeCtx({ auth: "arbiterWrite", responses: {
//     "GET /api/tournaments/t1": json({ id: "t1" }),
//     "POST /api/tournaments/t1/rounds": [json({}, 400), json({ ok: true })], // queue
//     "GET /api/x": (req) => json({ echo: req.query }),                       // function
//   }});
//   await run(tool, args, ctx); // parses args through tool.inputSchema, like the SDK
//   expect(ctx.calls[0]).toMatchObject({ method: "GET", path: "/api/tournaments/t1" });
//
// Keys are "<METHOD> <concrete path>" (no query string). Unmatched calls get a
// 404 JSON result so a wrong path fails loudly in assertions.

import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { defaultLocale } from "@/i18n/config";
import type { CallApiOptions, CallApiResult, McpAuthInfo, McpContext, ToolDefinition } from "../types";

export type ApiRequest = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

export interface RecordedCall extends ApiRequest {
  auth: McpAuthInfo | null;
  locale: string;
}

export type MockResponse = CallApiResult | CallApiResult[] | ((req: ApiRequest) => CallApiResult);

export function json(body: unknown, status = 200, extra: Partial<CallApiResult> = {}): CallApiResult {
  return {
    status,
    ok: status >= 200 && status < 300,
    contentType: "application/json",
    bodyKind: "json",
    json: body,
    ...extra,
  } as CallApiResult;
}

export function text(body: string, contentType = "text/plain", status = 200): CallApiResult {
  return { status, ok: status >= 200 && status < 300, contentType, bodyKind: "text", text: body };
}

export function binary(base64: string, contentType = "application/octet-stream", filename?: string): CallApiResult {
  return {
    status: 200,
    ok: true,
    contentType,
    bodyKind: "binary",
    base64,
    ...(filename ? { filename } : {}),
  };
}

export function empty(status = 204): CallApiResult {
  return { status, ok: status >= 200 && status < 300, contentType: "", bodyKind: "empty" };
}

function token(overrides: Partial<McpAuthInfo>): McpAuthInfo {
  return {
    token: "opk_" + "0".repeat(64),
    tokenId: "tok_1",
    userId: "user_1",
    email: "user@example.com",
    role: "ARBITER",
    scope: "READ",
    allowDestructive: false,
    ...overrides,
  };
}

/** Token fixtures covering every rung of the B1 tier ladder. */
export const TOKENS = {
  none: null,
  // Below the `read` tier: only a role the app does not know (every account may run tournaments).
  player: token({ tokenId: "tok_player", userId: "u_player", role: "UNKNOWN" as never, scope: "READ_WRITE" }),
  arbiterRead: token({ tokenId: "tok_ar", userId: "u_arbiter", role: "ARBITER", scope: "READ" }),
  arbiterWrite: token({ tokenId: "tok_aw", userId: "u_arbiter", role: "ARBITER", scope: "READ_WRITE" }),
  arbiterDestructive: token({
    tokenId: "tok_ad",
    userId: "u_arbiter",
    role: "ARBITER",
    scope: "READ_WRITE",
    allowDestructive: true,
  }),
  admin: token({ tokenId: "tok_admin", userId: "u_admin", role: "ADMIN", scope: "READ_WRITE", allowDestructive: true }),
  superAdmin: token({
    tokenId: "tok_sa",
    userId: "u_sa",
    role: "SUPER_ADMIN",
    scope: "READ_WRITE",
    allowDestructive: true,
  }),
} as const satisfies Record<string, McpAuthInfo | null>;

export type TokenName = keyof typeof TOKENS;

export interface MockCtx extends McpContext {
  calls: RecordedCall[];
}

export function makeCtx(
  opts: {
    auth?: TokenName | McpAuthInfo | null;
    responses?: Record<string, MockResponse>;
    locale?: string;
    nameLocale?: string;
  } = {},
): MockCtx {
  const auth = typeof opts.auth === "string" ? TOKENS[opts.auth] : (opts.auth ?? null);
  const locale = opts.locale ?? "en";
  const nameLocale = opts.nameLocale ?? defaultLocale;
  const responses = opts.responses ?? {};
  const queues = new Map<string, CallApiResult[]>();
  const calls: RecordedCall[] = [];
  return {
    auth,
    headers: {},
    locale,
    nameLocale,
    clientIp: "127.0.0.1",
    calls,
    callApi: async (req) => {
      calls.push({ ...req, auth, locale });
      const key = `${req.method} ${req.path}`;
      const r = responses[key];
      if (typeof r === "function") return r(req);
      if (Array.isArray(r)) {
        if (!queues.has(key)) queues.set(key, [...r]);
        const q = queues.get(key)!;
        const next = q.length > 1 ? q.shift()! : q[0];
        if (next) return next;
      } else if (r) {
        return r;
      }
      return json({ error: `no mock for ${key}` }, 404);
    },
  };
}

/** Find a tool by name or fail the test. */
export function toolByName(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`tool ${name} not found`);
  return t;
}

/**
 * The tool's inputSchema as the object schema the SDK parses arguments with
 * (`McpServer.validateToolInput`: a raw shape is wrapped in `z.object`, which
 * strips unknown keys and applies `.default()`s).
 */
export function inputObjectSchema(tool: ToolDefinition): z.ZodType {
  const s = tool.inputSchema as unknown;
  if (typeof s === "object" && s !== null && "_zod" in s) return s as z.ZodType;
  return z.object(s as z.ZodRawShape);
}

/**
 * Run a tool the way the SDK does: parse `args` through `tool.inputSchema`
 * (defaults applied, unknown keys stripped), then call the handler with the
 * parsed value. Invalid args throw, like the SDK's InvalidParams error.
 */
export async function run(
  tool: ToolDefinition,
  args: Record<string, unknown>,
  ctx: McpContext,
): Promise<CallToolResult> {
  const parsed = await inputObjectSchema(tool).safeParseAsync(args);
  if (!parsed.success) {
    throw new Error(`Invalid arguments for tool ${tool.name}: ${z.prettifyError(parsed.error)}`);
  }
  return tool.handler(parsed.data as never, ctx);
}

/** Call the handler with unparsed args (only for tests that bypass SDK validation on purpose). */
export function runRaw(tool: ToolDefinition, args: Record<string, unknown>, ctx: McpContext): Promise<CallToolResult> {
  return tool.handler(args as never, ctx);
}

/** Parse the first text content of a result as JSON. */
export function resultJson(result: CallToolResult): unknown {
  const first = result.content[0];
  if (!first || first.type !== "text") throw new Error("first content is not text");
  return JSON.parse(first.text);
}

export function resultText(result: CallToolResult): string {
  const first = result.content[0];
  if (!first || first.type !== "text") throw new Error("first content is not text");
  return first.text;
}

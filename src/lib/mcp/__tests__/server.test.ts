// End-to-end through the real MCP SDK (in-memory transport): registration,
// tools/list JSON schemas, tier gate, rate limit and error mapping.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";

vi.mock("@/lib/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({ enforceMcpRateLimit: vi.fn() }));
vi.mock("../rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../rate-limit")>()),
  enforceMcpRateLimit: mocks.enforceMcpRateLimit,
}));

import { ApiCallError, type CallApiOptions } from "../api-client";
import { McpRateLimitError } from "../rate-limit";
import { ALL_TOOLS, selectTools } from "../registry";
import { initializeMcpServer, MCP_SERVER_INFO, rejectUnparseableJsonRpc } from "../server";
import type { ToolProfile } from "../types";
import { TOKENS, json } from "./helpers";

const callApi = vi.fn<(o: CallApiOptions) => Promise<ReturnType<typeof json>>>();

async function connect(profile: ToolProfile, auth?: (typeof TOKENS)[keyof typeof TOKENS]) {
  const server = new McpServer({ ...MCP_SERVER_INFO });
  initializeMcpServer(server, profile, { callApi });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  if (auth) {
    const authInfo: AuthInfo = { token: auth.token, clientId: auth.tokenId, scopes: [], extra: { ...auth } };
    const send = clientTransport.send.bind(clientTransport);
    clientTransport.send = (message, options) => send(message, { ...options, authInfo });
  }
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);
  return client;
}

const firstText = (r: object) => {
  const c = ((r as { content?: { type: string; text?: string }[] }).content ?? [])[0];
  return c?.text ?? "";
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.enforceMcpRateLimit.mockResolvedValue(undefined);
  callApi.mockResolvedValue(json({ ok: true }));
});

describe("MCP server via the SDK", () => {
  it("lists every tool of the profile with object input schemas", async () => {
    const client = await connect("full");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(ALL_TOOLS.map((t) => t.name).sort());
    for (const t of tools) expect(t.inputSchema.type).toBe("object");
    const profile = tools.find((t) => t.name === "update_my_profile")!;
    expect(Object.keys(profile.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(["bio", "publicSlug"]));
    const ranking = tools.find((t) => t.name === "get_ranking_dataset")!;
    expect(ranking.inputSchema.required).toEqual(["dataset"]);
  });

  it("lists only the profile's tools", async () => {
    const client = await connect("lean");
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(selectTools("lean").length);
    expect(tools.map((t) => t.name)).not.toContain("get_my_profile");
  });

  it("runs a public tool anonymously through the dispatcher", async () => {
    const client = await connect("core");
    const r = await client.callTool({ name: "get_public_feed", arguments: { feed: "stats" } });
    expect(r.isError).toBeFalsy();
    expect(callApi).toHaveBeenCalledWith(
      expect.objectContaining({ method: "GET", path: "/api/public/stats", auth: null, locale: "en" }),
    );
    expect(mocks.enforceMcpRateLimit).toHaveBeenCalledWith("get_public_feed", undefined, undefined);
  });

  it("refuses an authenticated tool for anonymous callers before any REST call", async () => {
    const client = await connect("core");
    const r = await client.callTool({ name: "get_my_profile", arguments: {} });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toEqual({ code: "UNAUTHENTICATED", required: "player" });
    expect(callApi).not.toHaveBeenCalled();
    expect(mocks.enforceMcpRateLimit).not.toHaveBeenCalled();
  });

  it("forwards the caller's token", async () => {
    const client = await connect("core", TOKENS.arbiterRead);
    const r = await client.callTool({ name: "get_my_profile", arguments: {} });
    expect(r.isError).toBeFalsy();
    expect(callApi).toHaveBeenCalledWith(expect.objectContaining({ path: "/api/me/profile", auth: TOKENS.arbiterRead }));
    const who = await client.callTool({ name: "whoami", arguments: {} });
    expect(JSON.parse(firstText(who))).toMatchObject({ role: "ARBITER", tokenId: "tok_ar" });
  });

  it("maps a rate-limit hit to an error result", async () => {
    mocks.enforceMcpRateLimit.mockRejectedValue(new McpRateLimitError(2500));
    const client = await connect("core");
    const r = await client.callTool({ name: "get_public_feed", arguments: { feed: "stats" } });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toEqual({ code: "RATE_LIMITED", retryAfterSeconds: 3 });
    expect(callApi).not.toHaveBeenCalled();
  });

  it("maps a thrown ApiCallError and other exceptions to error results", async () => {
    const client = await connect("core");
    callApi.mockRejectedValueOnce(new ApiCallError(504, "Request timed out", undefined, "timeout"));
    const timeout = await client.callTool({ name: "get_public_feed", arguments: { feed: "stats" } });
    expect(timeout.isError).toBe(true);
    expect(timeout.structuredContent).toMatchObject({ status: 504, code: "timeout" });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const internal = new Error("kaboom: connect ECONNREFUSED 10.0.0.5:5432");
    callApi.mockRejectedValueOnce(internal);
    const boom = await client.callTool({ name: "get_public_feed", arguments: { feed: "stats" } });
    expect(boom.isError).toBe(true);
    // Generic message to the client; the raw error only goes to the server log.
    expect(firstText(boom)).toBe("get_public_feed failed");
    expect(JSON.stringify(boom)).not.toContain("kaboom");
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("get_public_feed"), internal);
    consoleError.mockRestore();
  });

  it("rejects invalid arguments via the input schema", async () => {
    const client = await connect("core");
    const r = await client.callTool({ name: "get_public_feed", arguments: { feed: "nope" } }).catch((e: Error) => ({
      isError: true,
      content: [{ type: "text", text: e.message }],
    }));
    expect(r.isError).toBe(true);
    expect(callApi).not.toHaveBeenCalled();
  });

  it("exposes the prompts and resource templates", async () => {
    const client = await connect("core");
    const { prompts } = await client.listPrompts();
    expect(prompts).toHaveLength(5);
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((r) => r.uriTemplate)).toEqual(
      expect.arrayContaining(["players://{pkz}", "tournaments://{id}", "tournaments://{id}/rounds/{n}"]),
    );
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toContain("openpairing://api-catalog");
    const prompt = await client.getPrompt({ name: "run_next_round", arguments: { tournamentId: "t9" } });
    expect(JSON.stringify(prompt.messages)).toContain("t9");
  });
});

describe("rejectUnparseableJsonRpc", () => {
  const req = (method: string, body?: string, contentType = "application/json") =>
    new Request("http://localhost/api/mcp", {
      method,
      ...(body !== undefined ? { body } : {}),
      headers: contentType ? { "content-type": contentType } : {},
    });

  it("answers malformed JSON with a JSON-RPC -32700 parse error (400)", async () => {
    for (const bad of ["{not json", "", '{"jsonrpc":"2.0",']) {
      const res = await rejectUnparseableJsonRpc(req("POST", bad));
      expect(res, JSON.stringify(bad)).not.toBeNull();
      expect(res!.status).toBe(400);
      expect(await res!.json()).toEqual({
        jsonrpc: "2.0",
        error: { code: -32700, message: "Parse error" },
        id: null,
      });
    }
    const charset = await rejectUnparseableJsonRpc(req("POST", "{", "application/json; charset=utf-8"));
    expect(charset?.status).toBe(400);
  });

  it("passes valid JSON through with the body still readable", async () => {
    const r = req("POST", '{"jsonrpc":"2.0","id":1,"method":"ping"}');
    expect(await rejectUnparseableJsonRpc(r)).toBeNull();
    expect(await r.json()).toMatchObject({ method: "ping" });
  });

  it("ignores non-POST and non-JSON requests", async () => {
    expect(await rejectUnparseableJsonRpc(req("GET", undefined))).toBeNull();
    expect(await rejectUnparseableJsonRpc(req("DELETE", undefined))).toBeNull();
    expect(await rejectUnparseableJsonRpc(req("POST", "{", "text/plain"))).toBeNull();
  });
});

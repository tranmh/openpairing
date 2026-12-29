import { describe, it, expect, vi, beforeEach } from "vitest";

// The transport is mocked: these tests pin the route's own wiring (parse-error
// short-circuit before mcp-handler, auth wrapper around everything).
const mocks = vi.hoisted(() => ({
  inner: vi.fn(async () => new Response("handled", { status: 200 })),
  createMcpHandler: vi.fn(),
}));
vi.mock("mcp-handler", () => ({
  createMcpHandler: mocks.createMcpHandler,
  withMcpAuth: (h: (req: Request) => Promise<Response>) => h,
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/mcp/auth", () => ({ verifyMcpBearer: vi.fn() }));

import { POST } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createMcpHandler.mockReturnValue(mocks.inner);
});

describe("/api/mcp route", () => {
  it("answers malformed JSON with a JSON-RPC parse error and never reaches mcp-handler", async () => {
    const res = await POST(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{oops",
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null });
    expect(mocks.inner).not.toHaveBeenCalled();
  });

  it("hands well-formed JSON-RPC to mcp-handler", async () => {
    const res = await POST(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
      }),
    );
    expect(res.status).toBe(200);
    expect(mocks.inner).toHaveBeenCalledOnce();
  });
});

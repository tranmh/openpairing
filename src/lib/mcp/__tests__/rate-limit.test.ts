import { describe, it, expect, vi, beforeEach } from "vitest";

const mockConsume = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => mockConsume(...a),
}));
vi.mock("@/lib/api-token/verify", () => ({
  verifyApiToken: vi.fn(),
  touchApiToken: vi.fn(),
}));

import {
  MCP_RATE_LIMIT_MAX,
  MCP_RATE_LIMIT_WINDOW_MS,
  MCP_TOKEN_RATE_LIMIT_MAX,
  McpRateLimitError,
  clientIpFromHeaders,
  enforceMcpRateLimit,
} from "../rate-limit";
import * as tools from "../tools";

const authInfo = {
  token: "opk_x",
  clientId: "tok1",
  scopes: ["read"],
  extra: {
    token: "opk_x",
    tokenId: "tok1",
    userId: "u1",
    email: "a@x",
    role: "ARBITER",
    scope: "READ",
    allowDestructive: false,
  },
};

beforeEach(() => {
  mockConsume.mockReset();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

describe("enforceMcpRateLimit", () => {
  it("keys anonymous calls by IP at 30/min", async () => {
    await enforceMcpRateLimit("search_players", { "x-forwarded-for": "1.2.3.4, 10.0.0.1" });
    expect(mockConsume).toHaveBeenCalledWith(
      "mcp:search_players:1.2.3.4",
      MCP_RATE_LIMIT_MAX,
      MCP_RATE_LIMIT_WINDOW_MS,
    );
    expect(MCP_RATE_LIMIT_MAX).toBe(30);
  });

  it("keys anonymous calls without any IP header under 'unknown'", async () => {
    await enforceMcpRateLimit("search_players", {});
    expect(mockConsume).toHaveBeenCalledWith(
      "mcp:search_players:unknown",
      MCP_RATE_LIMIT_MAX,
      MCP_RATE_LIMIT_WINDOW_MS,
    );
  });

  it("keys authenticated calls by token id at 240/min", async () => {
    await enforceMcpRateLimit("whoami", { "x-forwarded-for": "1.2.3.4" }, authInfo);
    expect(mockConsume).toHaveBeenCalledWith(
      "mcp:whoami:token:tok1",
      MCP_TOKEN_RATE_LIMIT_MAX,
      MCP_RATE_LIMIT_WINDOW_MS,
    );
    expect(MCP_TOKEN_RATE_LIMIT_MAX).toBe(240);
  });

  it("falls back to the IP bucket when authInfo.extra is not a valid McpAuthInfo", async () => {
    await enforceMcpRateLimit("get_health", { "x-real-ip": "9.9.9.9" }, {
      ...authInfo,
      extra: { tokenId: "forged" },
    });
    expect(mockConsume).toHaveBeenCalledWith("mcp:get_health:9.9.9.9", 30, MCP_RATE_LIMIT_WINDOW_MS);
  });

  it("throws McpRateLimitError over budget", async () => {
    mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 1234 });
    const err = await enforceMcpRateLimit("x", undefined).catch((e) => e);
    expect(err).toBeInstanceOf(McpRateLimitError);
    expect(err.retryAfterMs).toBe(1234);
  });
});

describe("clientIpFromHeaders", () => {
  it("prefers x-forwarded-for, then x-real-ip, else undefined", () => {
    expect(clientIpFromHeaders({ "x-forwarded-for": ["5.5.5.5"] })).toBe("5.5.5.5");
    expect(clientIpFromHeaders({ "x-forwarded-for": "7.7.7.7, 10.0.0.1" })).toBe("7.7.7.7");
    expect(clientIpFromHeaders({ "x-real-ip": "6.6.6.6" })).toBe("6.6.6.6");
    expect(clientIpFromHeaders({ "x-forwarded-for": " , 1.1.1.1", "x-real-ip": "6.6.6.6" })).toBe("6.6.6.6");
    expect(clientIpFromHeaders(undefined)).toBeUndefined();
    expect(clientIpFromHeaders({})).toBeUndefined();
  });
});

describe("tools.ts re-exports", () => {
  it("keeps the old import path working", () => {
    expect(tools.enforceMcpRateLimit).toBe(enforceMcpRateLimit);
    expect(tools.McpRateLimitError).toBe(McpRateLimitError);
  });
});

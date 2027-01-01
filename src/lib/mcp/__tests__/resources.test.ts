import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";

vi.mock("@/lib/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  callApi: vi.fn(),
  enforceMcpRateLimit: vi.fn(),
  getPlayerRatingHistory: vi.fn(),
  getClubProfile: vi.fn(),
}));
vi.mock("../api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api-client")>()),
  callApi: mocks.callApi,
}));
vi.mock("../rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../rate-limit")>()),
  enforceMcpRateLimit: mocks.enforceMcpRateLimit,
}));
vi.mock("../tools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../tools")>()),
  getPlayerRatingHistory: mocks.getPlayerRatingHistory,
  getClubProfile: mocks.getClubProfile,
}));

import { McpRateLimitError } from "../rate-limit";
import { API_CATALOG_RESOURCE_URI, TOURNAMENT_RESOURCES, readTournamentResource, registerResources } from "../resources";
import { API_CATALOG } from "../api-catalog";
import { ALL_TOOLS } from "../registry";
import { requireToolAccess } from "../context";
import { TOKENS, json, makeCtx } from "./helpers";

type ReadCb = (uri: URL, a: unknown, b?: unknown) => Promise<{ contents: { uri: string; text: string }[] }>;
interface Registered {
  name: string;
  template: unknown;
  cb: ReadCb;
}

function captureResources(): Map<string, Registered> {
  const registered = new Map<string, Registered>();
  const server = {
    registerResource: (name: string, template: unknown, _meta: unknown, cb: ReadCb) => {
      registered.set(name, { name, template, cb });
    },
  };
  registerResources(server as never);
  return registered;
}

const authInfo = (token: (typeof TOKENS)[keyof typeof TOKENS]): AuthInfo | undefined =>
  token ? { token: token.token, clientId: token.tokenId, scopes: [], extra: { ...token } } : undefined;

const body = (r: { contents: { text: string }[] }) => JSON.parse(r.contents[0].text);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.enforceMcpRateLimit.mockResolvedValue(undefined);
});

describe("registerResources", () => {
  it("registers the public, tournament and catalogue resources", () => {
    expect([...captureResources().keys()].sort()).toEqual(
      [
        "api-catalog",
        "club",
        "player",
        "tournament-players",
        "tournament-round",
        "tournament-standings",
        "tournament-tournament",
      ].sort(),
    );
  });

  it("keeps players:// public and DB-direct", async () => {
    mocks.getPlayerRatingHistory.mockResolvedValue([{ rating: 1500 }]);
    const res = await captureResources().get("player")!.cb(new URL("players://P1"), { pkz: "P1" }, {});
    expect(body(res)).toEqual({ pkz: "P1", ratingHistory: [{ rating: 1500 }] });
    expect(mocks.enforceMcpRateLimit).toHaveBeenCalledWith("resource:players", undefined, undefined);
  });

  it("validates players:// input with the tool's schema (trimmed pkz, refuses blank)", async () => {
    mocks.getPlayerRatingHistory.mockResolvedValue([]);
    const cb = captureResources().get("player")!.cb;
    const res = await cb(new URL("players://P1"), { pkz: "%20P1%20" }, {});
    expect(mocks.getPlayerRatingHistory).toHaveBeenCalledWith({ pkz: "P1" });
    expect(body(res)).toEqual({ pkz: "P1", ratingHistory: [] });
    await expect(cb(new URL("players://x"), { pkz: "%20" }, {})).rejects.toThrow(/Invalid resource address/);
    expect(mocks.getPlayerRatingHistory).toHaveBeenCalledTimes(1);
  });

  it("gates tournament resources with the delegated tool's own access rule", async () => {
    const tool = TOURNAMENT_RESOURCES.standings.tool;
    const delegated = ALL_TOOLS.find((t) => t.name === tool)!;
    const cb = captureResources().get("tournament-standings")!.cb;
    const uri = new URL("tournaments://t1/standings");
    for (const token of [TOKENS.none, TOKENS.player, TOKENS.arbiterRead, TOKENS.admin]) {
      const expected = requireToolAccess({ auth: token }, delegated);
      mocks.callApi.mockResolvedValue(json({ standings: [] }));
      const p = cb(uri, { id: "t1" }, { authInfo: authInfo(token) });
      if (expected) await expect(p).rejects.toThrow(/resource tournaments:standings/);
      else await expect(p).resolves.toBeDefined();
    }
  });

  it("serves clubs://", async () => {
    mocks.getClubProfile.mockResolvedValue({ club: { name: "SC" }, topPlayers: [] });
    const res = await captureResources().get("club")!.cb(new URL("clubs://vkz%3A1"), { clubKey: "vkz%3A1" }, {});
    expect(mocks.getClubProfile).toHaveBeenCalledWith({ clubKey: "vkz:1" });
    expect(body(res)).toMatchObject({ club: { name: "SC" } });
  });

  it("refuses tournament resources without an arbiter/admin token", async () => {
    const cb = captureResources().get("tournament-tournament")!.cb;
    await expect(cb(new URL("tournaments://t1"), { id: "t1" }, {})).rejects.toThrow(/Authentication required/);
    await expect(
      cb(new URL("tournaments://t1"), { id: "t1" }, { authInfo: authInfo(TOKENS.player) }),
    ).rejects.toThrow(/Authentication required|Forbidden/);
    expect(mocks.callApi).not.toHaveBeenCalled();
  });

  it("reads a tournament round through REST with the caller's token", async () => {
    // Individual round: the REST route includes `teamPairings` only for team tournaments.
    mocks.callApi.mockResolvedValue(json({ roundNumber: 2, status: "PAIRED", pairings: [] }));
    const res = await captureResources()
      .get("tournament-round")!
      .cb(new URL("tournaments://t1/rounds/2"), { id: "t1", n: "2" }, { authInfo: authInfo(TOKENS.arbiterRead) });
    expect(mocks.callApi).toHaveBeenCalledWith(
      expect.objectContaining({ method: "GET", path: "/api/tournaments/t1/rounds/2", auth: TOKENS.arbiterRead }),
    );
    expect(body(res)).toEqual({ roundNumber: 2, status: "PAIRED", kind: "individual", pairings: [] });
  });

  it("maps rate-limit hits to an error", async () => {
    mocks.enforceMcpRateLimit.mockRejectedValue(new McpRateLimitError(5000));
    const cb = captureResources().get("tournament-standings")!.cb;
    await expect(
      cb(new URL("tournaments://t1/standings"), { id: "t1" }, { authInfo: authInfo(TOKENS.arbiterRead) }),
    ).rejects.toThrow(/retry after 5s/);
  });

  it("serves the API catalogue", async () => {
    const reg = captureResources().get("api-catalog")!;
    expect(reg.template).toBe(API_CATALOG_RESOURCE_URI);
    const res = await reg.cb(new URL(API_CATALOG_RESOURCE_URI), {});
    const rows = body(res) as { method: string; path: string }[];
    expect(rows).toHaveLength(API_CATALOG.length);
    expect(rows[0]).toEqual(expect.objectContaining({ method: expect.any(String), path: expect.any(String) }));
  });
});

describe("readTournamentResource", () => {
  it.each([
    ["tournament", "/api/tournaments/t%201"],
    ["standings", "/api/tournaments/t%201/standings"],
    ["players", "/api/tournaments/t%201/players"],
  ] as const)("%s → GET %s (trimmed)", async (kind, path) => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${path}`]: json(kind === "players" ? [{ id: "p", email: "x" }] : { id: "t" }) } });
    const out = await readTournamentResource(ctx, kind, { id: "t 1" });
    expect(ctx.calls[0].path).toBe(path);
    if (kind === "players") expect(out).toEqual([{ id: "p" }]);
  });

  it("rejects a non-numeric round and surfaces REST errors", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { "GET /api/tournaments/t1/rounds/9": json({ error: "Round not found" }, 404) } });
    await expect(readTournamentResource(ctx, "round", { id: "t1", n: "x" })).rejects.toThrow(/positive integer/);
    await expect(readTournamentResource(ctx, "round", { id: "t1", n: "9" })).rejects.toThrow("HTTP 404: Round not found");
  });

  it("documents every tournament resource template", () => {
    expect(Object.values(TOURNAMENT_RESOURCES).map((r) => r.template)).toEqual([
      "tournaments://{id}",
      "tournaments://{id}/standings",
      "tournaments://{id}/rounds/{n}",
      "tournaments://{id}/players",
    ]);
  });
});

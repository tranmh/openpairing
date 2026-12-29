import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

const mocks = vi.hoisted(() => ({
  searchPlayers: vi.fn(),
  getPlayerRatingHistory: vi.fn(),
  getHealth: vi.fn(),
}));
vi.mock("../../tools", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../tools")>();
  return {
    ...actual,
    searchPlayers: mocks.searchPlayers,
    getPlayerRatingHistory: mocks.getPlayerRatingHistory,
    getHealth: mocks.getHealth,
  };
});

import { tools, unwrapEnvelope } from "../../tools/public";
import { binary, json, makeCtx, resultJson, resultText, run, toolByName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const envelope = (type: string, data: unknown) => ({
  format: "openpairing-tournament-json",
  version: 1,
  generatedAt: "2026-01-01T00:00:00.000Z",
  tournament: { id: "t1", slug: "open", name: "Open", type, status: "IN_PROGRESS" },
  section: "x",
  data,
});

beforeEach(() => vi.clearAllMocks());

describe("public tool definitions", () => {
  it("exposes the 7 migrated + 17 REST tools, all public/lean, no register_for_tournament", () => {
    expect(tools).toHaveLength(24);
    for (const t of tools) {
      expect(t.tier).toBe("public");
      expect(t.profile).toBe("lean");
      expect(t.group).toBe("public");
    }
    expect(tools.find((t) => t.name === "register_for_tournament")).toBeUndefined();
  });

  it("gives every REST-backed tool catalogue-style rest templates", () => {
    const dbDirect = new Set([
      "search_players",
      "get_player_rating_history",
      "search_clubs",
      "get_club_profile",
      "search_legacy_tournaments",
      "get_legacy_tournament",
      "get_health",
    ]);
    for (const t of tools) {
      if (dbDirect.has(t.name)) {
        expect(t.rest).toEqual([]);
        continue;
      }
      expect(t.rest.length).toBeGreaterThan(0);
      for (const r of t.rest) {
        expect(r.method).toBe("GET");
        expect(r.path).toMatch(/^\/api\/public\//);
      }
    }
  });
});

describe("migrated DB-direct tools", () => {
  it("search_players wraps searchPlayers", async () => {
    mocks.searchPlayers.mockResolvedValue({ players: [], total: 0, legacyFallbackUsed: false });
    const ctx = makeCtx();
    const r = await run(tool("search_players"), { query: "Mueller" }, ctx);
    expect(mocks.searchPlayers).toHaveBeenCalledWith({ query: "Mueller" });
    expect(resultJson(r)).toEqual({ players: [], total: 0, legacyFallbackUsed: false });
    expect(ctx.calls).toHaveLength(0);
  });

  it("get_player_rating_history enforces pkz-or-fideId", async () => {
    await expect(run(tool("get_player_rating_history"), {}, makeCtx())).rejects.toThrow();
    mocks.getPlayerRatingHistory.mockResolvedValue([]);
    await run(tool("get_player_rating_history"), { pkz: "P1" }, makeCtx());
    expect(mocks.getPlayerRatingHistory).toHaveBeenCalledWith({ pkz: "P1" });
  });

  it("get_health wraps getHealth", async () => {
    mocks.getHealth.mockResolvedValue({ ok: true });
    expect(resultJson(await run(tool("get_health"), {}, makeCtx()))).toEqual({ ok: true });
  });
});

describe("tournament views", () => {
  it("list_public_tournaments joins multi-value filters and trims rows", async () => {
    const ctx = makeCtx({
      responses: {
        "GET /api/public/tournaments": json({
          items: [{ id: "t1", name: "Open", latitude: 1, heroImageUrl: "x", playerCount: 9, event: { id: "e", publicSlug: "fest" } }],
          total: 1,
          page: 1,
          pageSize: 12,
          facets: {},
        }),
      },
    });
    const r = await run(tool("list_public_tournaments"), { type: ["SWISS", "WAM"], status: ["IN_PROGRESS"], q: "x" }, ctx);
    expect(ctx.calls[0]).toMatchObject({
      method: "GET",
      path: "/api/public/tournaments",
      query: { q: "x", type: "SWISS,WAM", status: "IN_PROGRESS" },
      auth: null,
    });
    expect(resultJson(r)).toMatchObject({ items: [{ id: "t1", name: "Open", playerCount: 9, event: "fest" }], total: 1 });
    expect((resultJson(r) as { items: object[] }).items[0]).not.toHaveProperty("latitude");
  });

  it("get_public_tournament reads info.json (or the bundle) and unwraps the envelope", async () => {
    const ctx = makeCtx({
      responses: {
        "GET /api/public/tournaments/my%20open/info.json": json(envelope("SWISS", { name: "Open" })),
        "GET /api/public/tournaments/my%20open/tournament.json": json(envelope("SWISS", { players: [] })),
      },
    });
    const info = resultJson(await run(tool("get_public_tournament"), { slugOrId: "my open" }, ctx));
    expect(info).toEqual({ tournament: expect.objectContaining({ type: "SWISS" }), section: "x", data: { name: "Open" } });
    const full = resultJson(await run(tool("get_public_tournament"), { slugOrId: "my open", full: true }, ctx));
    expect(full).toMatchObject({ data: { players: [] } });
  });

  it("unwrapEnvelope leaves non-envelopes alone", () => {
    expect(unwrapEnvelope({ a: 1 })).toEqual({ a: 1 });
  });

  it("get_public_standings picks the team snapshot for team types", async () => {
    const ctx = makeCtx({
      responses: {
        "GET /api/public/tournaments/league/info.json": json(envelope("RR_TEAM", {})),
        "GET /api/public/tournaments/league/snapshot/team-standings": json({
          variant: "team",
          rows: [{ rank: 1, teamId: "t", name: "T", matchPoints: 2, gamePoints: 3, tiebreaks: [] }],
          tiebreakColumns: [],
        }),
      },
    });
    const r = await run(tool("get_public_standings"), { slugOrId: "league", round: 2, category: "c1" }, ctx);
    expect(ctx.calls.map((c) => c.path)).toEqual([
      "/api/public/tournaments/league/info.json",
      "/api/public/tournaments/league/snapshot/team-standings",
    ]);
    expect(ctx.calls[1].query).toEqual({ round: 2 });
    expect(resultJson(r)).toMatchObject({ variant: "team", rows: [{ teamId: "t", tb: {} }] });
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])("get_public_standings uses the individual snapshot for %s", async (type) => {
    const ctx = makeCtx({
      responses: {
        "GET /api/public/tournaments/open/info.json": json(envelope(type, {})),
        "GET /api/public/tournaments/open/snapshot/standings": json({ variant: "individual", rows: [], tiebreakColumns: [] }),
      },
    });
    await run(tool("get_public_standings"), { slugOrId: "open", category: "c1" }, ctx);
    expect(ctx.calls[1]).toMatchObject({ path: "/api/public/tournaments/open/snapshot/standings", query: { category: "c1" } });
  });

  it("get_public_standings passes a 404 from info.json through", async () => {
    const ctx = makeCtx({ responses: { "GET /api/public/tournaments/nope/info.json": json({ error: "Not found" }, 404) } });
    const r = await run(tool("get_public_standings"), { slugOrId: "nope" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "Not found" });
    expect(ctx.calls).toHaveLength(1);
  });

  it.each([
    ["get_public_pairings", { round: 3 }, "/pairings.json", { round: 3 }],
    ["get_public_crosstable", {}, "/crosstable.json", undefined],
    ["get_public_bracket", {}, "/bracket.json", undefined],
    ["get_public_players", {}, "/players.json", undefined],
    ["get_public_schedule", {}, "/schedule.json", undefined],
    ["get_public_player", { playerId: "p/1" }, "/players/p%2F1/player.json", undefined],
  ] as const)("%s calls the right public route", async (name, extra, suffix, query) => {
    const path = `/api/public/tournaments/open${suffix}`;
    const ctx = makeCtx({ responses: { [`GET ${path}`]: json(envelope("SWISS", { ok: 1 })) } });
    const r = await run(tool(name), { slugOrId: "open", ...extra }, ctx);
    expect(ctx.calls[0].path).toBe(path);
    if (query) expect(ctx.calls[0].query).toEqual(query);
    expect(resultJson(r)).toMatchObject({ data: { ok: 1 } });
  });

  it("get_public_games_pgn decodes the PGN body to text", async () => {
    const pgn = '[Event "Open"]\n\n1. e4 e5 *\n';
    const ctx = makeCtx({
      responses: {
        "GET /api/public/tournaments/open/games.pgn": binary(Buffer.from(pgn).toString("base64"), "application/x-chess-pgn"),
      },
    });
    const r = await run(tool("get_public_games_pgn"), { slugOrId: "open", round: 1 }, ctx);
    expect(resultText(r)).toBe(pgn);
    expect(ctx.calls[0].query).toEqual({ round: 1 });
  });

  it("get_public_audit joins enum filters", async () => {
    const ctx = makeCtx({ responses: { "GET /api/public/tournaments/open/audit": json({ items: [], nextCursor: null }) } });
    await run(tool("get_public_audit"), { slugOrId: "open", severity: ["INFO", "CRITICAL"], limit: 5 }, ctx);
    expect(ctx.calls[0].query).toEqual({ severity: "INFO,CRITICAL", limit: 5 });
  });

  it("get_public_event and get_legacy_player encode their keys", async () => {
    const ctx = makeCtx({
      responses: {
        "GET /api/public/events/fest%202026": json({ id: "e" }),
        "GET /api/public/dwz-archive/players/C0%2F123": json({ pkz: "x" }),
      },
    });
    expect(resultJson(await run(tool("get_public_event"), { slug: "fest 2026" }, ctx))).toEqual({ id: "e" });
    expect(resultJson(await run(tool("get_legacy_player"), { pkz: "C0/123" }, ctx))).toEqual({ pkz: "x" });
  });

  it("get_arbiter_profile combines stats and tournaments", async () => {
    const ctx = makeCtx({
      responses: {
        "GET /api/public/arbiters/jane/stats": json({ tournamentsHosted: 2 }),
        "GET /api/public/arbiters/jane/tournaments": json({ items: [{ id: "t", name: "T", longitude: 3 }], total: 1 }),
      },
    });
    const r = await run(tool("get_arbiter_profile"), { slugOrId: "jane", pageSize: 5 }, ctx);
    expect(ctx.calls[1].query).toEqual({ pageSize: 5 });
    expect(resultJson(r)).toEqual({ stats: { tournamentsHosted: 2 }, tournaments: { items: [{ id: "t", name: "T" }], total: 1 } });
  });

  it("get_arbiter_profile stops on a stats 404", async () => {
    const ctx = makeCtx({ responses: { "GET /api/public/arbiters/x/stats": json({ error: "Not found" }, 404) } });
    const r = await run(tool("get_arbiter_profile"), { slugOrId: "x" }, ctx);
    expect(r.isError).toBe(true);
    expect(ctx.calls).toHaveLength(1);
  });
});

describe("get_ranking_dataset", () => {
  it("maps datasets to routes and forwards raw string params", async () => {
    const ctx = makeCtx({ responses: { "GET /api/public/players/movers.json": json({ rows: [] }) } });
    const r = await run(tool("get_ranking_dataset"), { dataset: "movers", query: { window: "90", limit: 5, direction: "down" } }, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls[0]).toMatchObject({
      path: "/api/public/players/movers.json",
      query: { window: "90", limit: "5", direction: "down" },
    });
  });

  it("omits false booleans (z.coerce.boolean would read 'false' as true)", async () => {
    const ctx = makeCtx({ responses: { "GET /api/public/players/rankings.json": json({}) } });
    await run(tool("get_ranking_dataset"), { dataset: "rankings", query: { includeInactive: false, federation: "ger" } }, ctx);
    expect(ctx.calls[0].query).toEqual({ federation: "ger" });
  });

  it("rejects unknown keys and invalid values before calling REST", async () => {
    const ctx = makeCtx();
    const unknown = await run(tool("get_ranking_dataset"), { dataset: "percentile_map", query: { page: 2 } }, ctx);
    expect(unknown.isError).toBe(true);
    expect(unknown.structuredContent).toMatchObject({ code: "invalidQuery", unknown: ["page"] });
    const invalid = await run(tool("get_ranking_dataset"), { dataset: "movers", query: { window: "7" } }, ctx);
    expect(invalid.isError).toBe(true);
    expect(ctx.calls).toHaveLength(0);
  });

  it.each([
    ["rankings", "/api/public/players/rankings.json"],
    ["talents", "/api/public/players/talents.json"],
    ["talent_index", "/api/public/players/talent-index.json"],
    ["milestones", "/api/public/players/milestones.json"],
    ["movers", "/api/public/players/movers.json"],
    ["percentile_map", "/api/public/players/percentile-map.json"],
    ["perf_gap", "/api/public/players/perf-gap.json"],
    ["club_talent_pipeline", "/api/public/clubs/talent-pipeline.json"],
  ])("%s → %s", async (dataset, path) => {
    const ctx = makeCtx({ responses: { [`GET ${path}`]: json({}) } });
    await run(tool("get_ranking_dataset"), { dataset }, ctx);
    expect(ctx.calls[0].path).toBe(path);
  });
});

describe("feeds and clubs", () => {
  it.each([
    ["stats", "/api/public/stats"],
    ["activity", "/api/public/activity"],
    ["highlights", "/api/public/highlights"],
    ["leaderboards", "/api/public/leaderboards"],
    ["live_standings", "/api/public/live-standings"],
  ])("get_public_feed %s → %s", async (feed, path) => {
    const ctx = makeCtx({ responses: { [`GET ${path}`]: json({}) } });
    await run(tool("get_public_feed"), { feed }, ctx);
    expect(ctx.calls[0].path).toBe(path);
  });

  it("list_public_clubs forwards filters", async () => {
    const ctx = makeCtx({ responses: { "GET /api/public/clubs": json({ clubs: [] }) } });
    await run(tool("list_public_clubs"), { city: "Ulm", sort: "avgDwz_desc", pageSize: 10 }, ctx);
    expect(ctx.calls[0].query).toEqual({ city: "Ulm", sort: "avgDwz_desc", pageSize: 10 });
  });
});

import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { z } from "zod";
import { isDestructiveApiRoute } from "@/lib/api-token/scope";
import { findRoute, samplePathFor } from "../../api-catalog";
import { requireToolAccess, tierFailure } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { tools } from "../../tools/rounds";
import type { CallApiResult } from "../../types";
import { TOKENS, json, makeCtx, resultJson, run, toolByName, type ApiRequest, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const T = "/api/tournaments/t1";
const R3 = `${T}/rounds/3`;

const NAMES = [
  "generate_round",
  "preview_round",
  "get_round",
  "enter_results",
  "enter_board_results",
  "set_board_lineup",
  "reopen_round",
  "delete_round",
  "edit_pairings",
  "swap_colors",
  "regenerate_round",
  "fill_round_random",
  "get_round_exclusions",
  "set_round_exclusions",
  "resolve_tied_match",
  "set_starting_position",
  "get_standings",
];

const LADDER: Record<string, { below: TokenName; at: TokenName }> = {
  read: { below: "player", at: "arbiterRead" },
  write: { below: "arbiterRead", at: "arbiterWrite" },
  destructive: { below: "arbiterWrite", at: "arbiterDestructive" },
};

describe("rounds module definitions", () => {
  it("exposes exactly the 17 round tools, group rounds, profile lean", () => {
    expect(tools.map((t) => t.name).sort()).toEqual([...NAMES].sort());
    for (const t of tools) {
      expect(t.group).toBe("rounds");
      expect(t.profile).toBe("lean");
    }
  });

  it("satisfies the registry invariants", () => {
    expect(() => assertRegistryInvariants(tools)).not.toThrow();
  });

  it("every rest[] entry resolves to a catalogue route that lists the tool as curated", () => {
    for (const t of tools) {
      for (const r of t.rest) {
        const e = findRoute(r.method, r.path);
        expect(e, `${t.name}: ${r.method} ${r.path}`).toBeDefined();
        expect(e!.path).toBe(r.path);
        expect(e!.curated, t.name).toContain(t.name);
      }
    }
  });

  it("delete_round is the only destructive tool (derived from the REST mapping)", () => {
    for (const t of tools) {
      const destructive = t.rest.some((r) => isDestructiveApiRoute(r.method, samplePathFor(r.path)));
      expect(t.tier === "destructive", t.name).toBe(destructive);
      expect(t.annotations?.destructiveHint === true, t.name).toBe(destructive);
    }
    expect(tools.filter((t) => t.tier === "destructive").map((t) => t.name)).toEqual(["delete_round"]);
  });

  it("marks exactly the GET-only tools read-only", () => {
    for (const t of tools) {
      const getOnly = t.rest.every((r) => r.method === "GET");
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(getOnly);
    }
  });

  it("descriptions state per-type behaviour", () => {
    const d = (n: string) => tool(n).description;
    expect(d("generate_round")).toMatch(/ROUND_ROBIN, RR_TEAM, WAM: the WHOLE schedule/);
    expect(d("generate_round")).toMatch(/tiebreak rounds/);
    expect(d("generate_round")).toMatch(/previewHash/);
    expect(d("preview_round")).toMatch(/writes nothing/);
    expect(d("preview_round")).toMatch(/all seven/i);
    expect(d("delete_round")).toMatch(/ROUND_ROBIN, RR_TEAM, WAM: deletes ALL rounds/);
    expect(d("enter_board_results")).toMatch(/Team types only/);
    expect(d("set_board_lineup")).toMatch(/Team types only/);
    expect(d("resolve_tied_match")).toMatch(/KNOCKOUT and KNOCKOUT_TEAM only/);
  });

  it("set_starting_position keeps the exactly-one-of refinement", () => {
    const s = tool("set_starting_position").inputSchema as z.ZodObject;
    expect(s.safeParse({ tournamentId: "t1", roundNumber: 1 }).success).toBe(false);
    expect(s.safeParse({ tournamentId: "t1", roundNumber: 1, sp: 518, redraw: true }).success).toBe(false);
    expect(s.safeParse({ tournamentId: "t1", roundNumber: 1, sp: 518 }).success).toBe(true);
  });
});

describe("tier gating", () => {
  it.each(NAMES)("%s refuses the fixture below its tier and admits the one at it", (name) => {
    const t = tool(name);
    const rung = LADDER[t.tier];
    expect(rung, `${name} tier ${t.tier}`).toBeDefined();
    expect(tierFailure(TOKENS[rung.below], t.tier)).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS[rung.below] }, t)?.isError).toBe(true);
    expect(requireToolAccess({ auth: TOKENS[rung.at] }, t)).toBeNull();
    expect(requireToolAccess({ auth: null }, t)?.structuredContent).toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

describe("request shapes", () => {
  const cases: Array<[string, Record<string, unknown>, string, string, unknown, unknown?]> = [
    ["generate_round", { tournamentId: "t1" }, "POST", `${T}/rounds`, undefined, {}],
    ["generate_round", { tournamentId: "t1", force: true, manual: false, unratedLottery: true }, "POST", `${T}/rounds`, undefined, { force: "1", unratedLottery: "1" }],
    ["generate_round", { tournamentId: "t1", acknowledge: ["TOURNAMENT_COMPLETED", "ROUNDS_LIMIT_REACHED"] }, "POST", `${T}/rounds`, undefined, { ack: "TOURNAMENT_COMPLETED,ROUNDS_LIMIT_REACHED" }],
    ["generate_round", { tournamentId: "t1", acknowledge: [] }, "POST", `${T}/rounds`, undefined, {}],
    ["generate_round", { tournamentId: "t1", previewHash: "h", previewToken: "v1.p.m" }, "POST", `${T}/rounds`, { previewHash: "h", previewToken: "v1.p.m" }, {}],
    ["generate_round", { tournamentId: "t1", acknowledge: ["ROUNDS_LIMIT_REACHED"], previewHash: "h", previewToken: "v1.p.m" }, "POST", `${T}/rounds`, { previewHash: "h", previewToken: "v1.p.m" }, { ack: "ROUNDS_LIMIT_REACHED" }],
    ["preview_round", { tournamentId: "t1" }, "POST", `${T}/rounds`, undefined, { preview: "1" }],
    ["preview_round", { tournamentId: "t1", manual: true, acknowledge: ["ROUNDS_LIMIT_REACHED"] }, "POST", `${T}/rounds`, undefined, { preview: "1", manual: "1", ack: "ROUNDS_LIMIT_REACHED" }],
    ["get_round", { tournamentId: "t1", roundNumber: 3 }, "GET", R3, undefined],
    ["enter_results", { tournamentId: "t1", roundNumber: 3, results: [{ pairingId: "pa", result: "DRAW" }] }, "PATCH", R3, { results: [{ pairingId: "pa", result: "DRAW" }] }],
    ["enter_board_results", { tournamentId: "t1", roundNumber: 3, boardResults: [{ boardPairingId: "bp", result: "WHITE_WIN" }] }, "PATCH", R3, { boardResults: [{ boardPairingId: "bp", result: "WHITE_WIN" }] }],
    ["set_board_lineup", { tournamentId: "t1", roundNumber: 3, boardPlayerUpdates: [{ boardPairingId: "bp", whitePlayerId: "w", blackPlayerId: "b" }] }, "PATCH", R3, { boardPlayerUpdates: [{ boardPairingId: "bp", whitePlayerId: "w", blackPlayerId: "b" }] }],
    ["reopen_round", { tournamentId: "t1", roundNumber: 3 }, "PATCH", R3, { action: "reopen" }],
    ["delete_round", { tournamentId: "t1", roundNumber: 3 }, "DELETE", R3, undefined],
    ["delete_round", { tournamentId: "t1", roundNumber: 3, breakGlass: true }, "DELETE", R3, { breakGlass: true }],
    ["delete_round", { tournamentId: "t1", roundNumber: 3, breakGlass: false }, "DELETE", R3, undefined],
    ["edit_pairings", { tournamentId: "t1", roundNumber: 3, updates: [], deletions: ["pa"], additions: [{ whitePlayerId: "w", blackPlayerId: null, boardNumber: 9 }] }, "PATCH", `${R3}/pairings`, { updates: [], deletions: ["pa"], additions: [{ whitePlayerId: "w", blackPlayerId: null, boardNumber: 9 }] }],
    ["edit_pairings", { tournamentId: "t1", roundNumber: 3, deletions: ["pa"], breakGlass: true }, "PATCH", `${R3}/pairings`, { updates: [], deletions: ["pa"], additions: [], breakGlass: true }],
    ["edit_pairings", { tournamentId: "t1", roundNumber: 3, deletions: ["pa"], acknowledge: ["PLAYER_WITHDRAWN"] }, "PATCH", `${R3}/pairings`, { updates: [], deletions: ["pa"], additions: [], acknowledge: ["PLAYER_WITHDRAWN"] }],
    ["swap_colors", { tournamentId: "t1", roundNumber: 3, pairingIds: ["pa"], breakGlass: true }, "POST", `${R3}/pairings/swap-colors`, { pairingIds: ["pa"], breakGlass: true }],
    ["regenerate_round", { tournamentId: "t1", roundNumber: 3 }, "POST", `${R3}/regenerate`, undefined],
    ["regenerate_round", { tournamentId: "t1", roundNumber: 3, keepPaired: true }, "POST", `${R3}/regenerate`, { keepPaired: true }],
    ["regenerate_round", { tournamentId: "t1", roundNumber: 3, keepPaired: false }, "POST", `${R3}/regenerate`, undefined],
    ["fill_round_random", { tournamentId: "t1", roundNumber: 3 }, "POST", `${R3}/fill-random`, {}],
    ["fill_round_random", { tournamentId: "t1", roundNumber: 3, seed: 42, drawRate: 0.2, forfeitRate: 0, avoidTies: false, overwrite: true }, "POST", `${R3}/fill-random`, { seed: 42, drawRate: 0.2, forfeitRate: 0, avoidTies: false, overwrite: true }],
    ["get_round_exclusions", { tournamentId: "t1", roundNumber: 3 }, "GET", `${R3}/exclusions`, undefined],
    ["set_round_exclusions", { tournamentId: "t1", roundNumber: 3, playerIds: [] }, "PUT", `${R3}/exclusions`, { playerIds: [] }],
    ["resolve_tied_match", { tournamentId: "t1", roundNumber: 3, slotNumber: 2, winnerId: "p9" }, "POST", `${R3}/resolve-tied-match`, { slotNumber: 2, winnerId: "p9" }],
    ["set_starting_position", { tournamentId: "t1", roundNumber: 3, fen: "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w KQkq - 0 1", pairingId: "pa" }, "PUT", `${R3}/starting-position`, { fen: "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w KQkq - 0 1", pairingId: "pa" }],
    ["get_standings", { tournamentId: "t1" }, "GET", `${T}/standings`, undefined, {}],
    ["get_standings", { tournamentId: "t1", round: 4, stageId: "st1", view: "final" }, "GET", `${T}/standings`, undefined, { round: "4", stageId: "st1", view: "final" }],
  ];

  it.each(cases)("%s → exact method/path/body/query", async (name, args, method, path, body, query) => {
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${method} ${path}`]: json({ ok: true }) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method, path, auth: TOKENS.arbiterDestructive });
    expect(ctx.calls[0].body).toEqual(body);
    expect(ctx.calls[0].query).toEqual(query);
  });

  it.each(cases)("%s passes a REST 4xx through as isError", async (name, args, method, path) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${method} ${path}`]: json({ error: "Bad", code: "C", details: { x: 1 } }, 400) },
    });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Bad", code: "C", details: { x: 1 } });
  });
});

describe("trimming", () => {
  const individualRound = {
    id: "r3",
    roundNumber: 3,
    status: "PAIRED",
    tournamentId: "t1",
    pairings: [
      {
        id: "pa",
        boardNumber: 1,
        whitePlayerId: "w",
        blackPlayerId: "b",
        whitePlayer: { id: "w", name: "White", startingRank: 1, ratingNational: 2000, club: "noise" },
        blackPlayer: { id: "b", name: "Black", startingRank: 2 },
        result: "NOT_PLAYED",
      },
    ],
  };
  const teamRound = {
    id: "r3",
    roundNumber: 3,
    status: "PAIRED",
    pairings: [],
    teamPairings: [
      {
        id: "tp",
        homeTeam: { id: "h", name: "Home", shortName: "H", members: [] },
        awayTeam: { id: "a", name: "Away" },
        homeScore: 0,
        awayScore: 0,
        boardPairings: [{ id: "bp", boardNumber: 1, whitePlayer: { id: "w", name: "W" }, blackPlayer: { id: "b", name: "B" }, result: "NOT_PLAYED" }],
      },
    ],
  };

  it("get_round trims an individual round", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${R3}`]: json(individualRound) } });
    const out = resultJson(await run(tool("get_round"), { tournamentId: "t1", roundNumber: 3 }, ctx));
    expect(out).toEqual({
      id: "r3",
      roundNumber: 3,
      status: "PAIRED",
      kind: "individual",
      pairings: [
        {
          id: "pa",
          board: 1,
          white: { id: "w", name: "White", startingRank: 1, ratingNational: 2000 },
          black: { id: "b", name: "Black", startingRank: 2 },
          result: "NOT_PLAYED",
        },
      ],
    });
  });

  it("get_round trims a team round into matches with boards", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${R3}`]: json(teamRound) } });
    const out = resultJson(await run(tool("get_round"), { tournamentId: "t1", roundNumber: 3 }, ctx)) as {
      kind: string;
      matches: Array<{ boards: Array<{ id: string }> }>;
    };
    expect(out.kind).toBe("team");
    expect(out.matches[0]).toMatchObject({ id: "tp", home: { id: "h", name: "Home", shortName: "H" }, away: { id: "a" } });
    expect(out.matches[0].boards[0]).toMatchObject({ id: "bp", board: 1, result: "NOT_PLAYED" });
  });

  it("get_round verbose returns the raw body", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${R3}`]: json(individualRound) } });
    expect(resultJson(await run(tool("get_round"), { tournamentId: "t1", roundNumber: 3, verbose: true }, ctx))).toEqual(
      individualRound,
    );
  });

  it("get_standings folds tiebreaks into tb and honours verbose", async () => {
    const standings = {
      tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }],
      rows: [{ rank: 1, playerId: "p1", name: "A", score: 3, noisy: true, tiebreaks: [{ type: "BUCHHOLZ", value: 7.5 }] }],
    };
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/standings`]: json(standings) } });
    expect(resultJson(await run(tool("get_standings"), { tournamentId: "t1" }, ctx))).toEqual({
      tiebreakColumns: ["BH"],
      rows: [{ rank: 1, playerId: "p1", name: "A", score: 3, tb: { BH: 7.5 } }],
    });
    expect(resultJson(await run(tool("get_standings"), { tournamentId: "t1", verbose: true }, ctx))).toEqual(standings);
  });
});

// ─── Seven-type matrix (plan B6) ────────────────────────────────────────
//
// A fake REST layer that knows the tournament's type answers like the real
// routes do for type-specific operations. The tools never look at the type:
// the matrix asserts that each type's tool subset builds the right request,
// and that a type-mismatched call reaches REST unchanged and its 4xx comes
// back unchanged (never remapped onto another tool or route).

type Type = "SWISS" | "ROUND_ROBIN" | "WAM" | "KNOCKOUT" | "SWISS_TEAM" | "RR_TEAM" | "KNOCKOUT_TEAM";
const TEAM_TYPES = new Set<Type>(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);
const KO_TYPES = new Set<Type>(["KNOCKOUT", "KNOCKOUT_TEAM"]);
const SWAP_UNSUPPORTED = new Set<Type>(["KNOCKOUT", "KNOCKOUT_TEAM", "SWISS_TEAM", "RR_TEAM"]);

function fakeRest(type: Type) {
  return (req: ApiRequest): CallApiResult => {
    const key = `${req.method} ${req.path}`;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (key === `POST ${T}/rounds`) {
      const whole = type === "ROUND_ROBIN" || type === "RR_TEAM" || type === "WAM";
      return json({ generated: whole ? "schedule" : "next", type }, 201);
    }
    if (key === `PATCH ${R3}`) {
      if (body.action === "reopen") return json({ status: "IN_PROGRESS" });
      if (TEAM_TYPES.has(type)) {
        if ("boardPlayerUpdates" in body || "boardResults" in body) return json({ ok: "team" });
        return json({ error: "validationFailed", details: { boardResults: "Required" } }, 400);
      }
      if ("results" in body) return json({ ok: "individual" });
      return json({ error: "validationFailed", details: { results: "Required" } }, 400);
    }
    if (key === `DELETE ${R3}`) return json({ deleted: true });
    if (key === `POST ${R3}/pairings/swap-colors`) {
      return SWAP_UNSUPPORTED.has(type) ? json({ error: "swapColorsUnsupportedType" }, 400) : json({ ok: true });
    }
    if (key === `POST ${R3}/resolve-tied-match`) {
      return KO_TYPES.has(type) ? json({ resolutions: [body] }) : json({ error: "koTiedMatchNotFound" }, 404);
    }
    if (key === `PATCH ${R3}/pairings` || key === `POST ${R3}/regenerate` || key === `PUT ${R3}/exclusions`) {
      return json({ ok: true });
    }
    if (key === `PUT ${R3}/starting-position`) return json({ sp: 518 });
    return json({ error: `no fake for ${key}` }, 404);
  };
}

interface Call {
  tool: string;
  args: Record<string, unknown>;
  method: string;
  path: string;
  body?: unknown;
  query?: unknown;
}

const base = { tournamentId: "t1" };
const r3 = { tournamentId: "t1", roundNumber: 3 };
const generate: Call = { tool: "generate_round", args: base, method: "POST", path: `${T}/rounds`, query: {} };
const enterResults: Call = {
  tool: "enter_results",
  args: { ...r3, results: [{ pairingId: "pa", result: "WHITE_WIN" }] },
  method: "PATCH",
  path: R3,
  body: { results: [{ pairingId: "pa", result: "WHITE_WIN" }] },
};
const enterBoard: Call = {
  tool: "enter_board_results",
  args: { ...r3, boardResults: [{ boardPairingId: "bp", result: "DRAW" }] },
  method: "PATCH",
  path: R3,
  body: { boardResults: [{ boardPairingId: "bp", result: "DRAW" }] },
};
const lineup: Call = {
  tool: "set_board_lineup",
  args: { ...r3, boardPlayerUpdates: [{ boardPairingId: "bp", whitePlayerId: "w", blackPlayerId: "b" }] },
  method: "PATCH",
  path: R3,
  body: { boardPlayerUpdates: [{ boardPairingId: "bp", whitePlayerId: "w", blackPlayerId: "b" }] },
};
const reopen: Call = { tool: "reopen_round", args: r3, method: "PATCH", path: R3, body: { action: "reopen" } };
const del: Call = { tool: "delete_round", args: r3, method: "DELETE", path: R3 };
const swap: Call = {
  tool: "swap_colors",
  args: { ...r3, pairingIds: ["pa"] },
  method: "POST",
  path: `${R3}/pairings/swap-colors`,
  body: { pairingIds: ["pa"] },
};
const resolveKo = (winnerId: string): Call => ({
  tool: "resolve_tied_match",
  args: { ...r3, slotNumber: 1, winnerId },
  method: "POST",
  path: `${R3}/resolve-tied-match`,
  body: { slotNumber: 1, winnerId },
});

const MATRIX: Record<Type, { expected: Call[]; mismatched: Array<{ call: Call; status: number }> }> = {
  SWISS: {
    expected: [
      { ...generate, args: { ...base, force: true, manual: true }, query: { force: "1", manual: "1" } },
      { ...generate, args: { ...base, unratedLottery: true }, query: { unratedLottery: "1" } },
      enterResults,
      reopen,
      { ...del, args: { ...r3, breakGlass: true }, body: { breakGlass: true } },
      {
        tool: "edit_pairings",
        args: { ...r3, deletions: ["pa"] },
        method: "PATCH",
        path: `${R3}/pairings`,
        body: { updates: [], deletions: ["pa"], additions: [] },
      },
      swap,
      { tool: "regenerate_round", args: r3, method: "POST", path: `${R3}/regenerate` },
      {
        tool: "set_round_exclusions",
        args: { ...r3, playerIds: ["p1"] },
        method: "PUT",
        path: `${R3}/exclusions`,
        body: { playerIds: ["p1"] },
      },
      {
        tool: "set_starting_position",
        args: { ...r3, sp: 518 },
        method: "PUT",
        path: `${R3}/starting-position`,
        body: { sp: 518 },
      },
    ],
    mismatched: [
      { call: enterBoard, status: 400 },
      { call: lineup, status: 400 },
      { call: resolveKo("p1"), status: 404 },
    ],
  },
  ROUND_ROBIN: {
    expected: [generate, enterResults, reopen, del, swap],
    mismatched: [
      { call: enterBoard, status: 400 },
      { call: resolveKo("p1"), status: 404 },
    ],
  },
  WAM: {
    expected: [generate, enterResults, reopen, del, swap],
    mismatched: [
      { call: lineup, status: 400 },
      { call: resolveKo("p1"), status: 404 },
    ],
  },
  KNOCKOUT: {
    expected: [generate, enterResults, reopen, del, resolveKo("p1")],
    mismatched: [
      { call: swap, status: 400 },
      { call: enterBoard, status: 400 },
    ],
  },
  SWISS_TEAM: {
    expected: [generate, enterBoard, lineup, reopen, del],
    mismatched: [
      { call: enterResults, status: 400 },
      { call: swap, status: 400 },
      { call: resolveKo("team1"), status: 404 },
    ],
  },
  RR_TEAM: {
    expected: [generate, enterBoard, lineup, reopen, del],
    mismatched: [
      { call: enterResults, status: 400 },
      { call: swap, status: 400 },
    ],
  },
  KNOCKOUT_TEAM: {
    expected: [generate, enterBoard, lineup, reopen, del, resolveKo("team1")],
    mismatched: [
      { call: enterResults, status: 400 },
      { call: swap, status: 400 },
    ],
  },
};

async function exercise(type: Type, c: Call) {
  const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${c.method} ${c.path}`]: fakeRest(type) } });
  const result = await run(tool(c.tool), c.args, ctx);
  expect(ctx.calls, `${type} ${c.tool}`).toHaveLength(1);
  const sent = ctx.calls[0];
  expect(sent.method).toBe(c.method);
  expect(sent.path).toBe(c.path);
  expect(sent.body).toEqual(c.body);
  if (c.query !== undefined) expect(sent.query).toEqual(c.query);
  return { result, ctx };
}

describe("seven-type matrix (B6)", () => {
  it("covers every TournamentType", () => {
    expect(Object.keys(MATRIX).sort()).toEqual(
      ["KNOCKOUT", "KNOCKOUT_TEAM", "RR_TEAM", "ROUND_ROBIN", "SWISS", "SWISS_TEAM", "WAM"].sort(),
    );
  });

  describe.each(Object.keys(MATRIX) as Type[])("%s", (type) => {
    it.each(MATRIX[type].expected.map((c) => [c.tool, c] as const))(
      "%s builds the right request and succeeds",
      async (_name, c) => {
        const { result } = await exercise(type, c);
        expect(result.isError, `${type} ${c.tool}`).toBeUndefined();
      },
    );

    it("generate_round reports whole-schedule vs next-round semantics from REST", async () => {
      const { result } = await exercise(type, generate);
      const whole = type === "ROUND_ROBIN" || type === "RR_TEAM" || type === "WAM";
      expect(resultJson(result)).toEqual({ generated: whole ? "schedule" : "next", type });
    });

    it.each(MATRIX[type].mismatched.map((m) => [m.call.tool, m] as const))(
      "%s on the wrong type is passed through unchanged and its error returned as-is",
      async (_name, m) => {
        const { result, ctx } = await exercise(type, m.call);
        // Same single request the tool always builds: no remap onto another route/body.
        expect(ctx.calls[0].path).toBe(m.call.path);
        expect(result.isError).toBe(true);
        expect((result.structuredContent as { status: number }).status).toBe(m.status);
      },
    );
  });

  it("no tool's request depends on the tournament type", async () => {
    const allCalls = [generate, enterResults, enterBoard, lineup, reopen, del, swap, resolveKo("x")];
    for (const c of allCalls) {
      const sent = new Set<string>();
      for (const type of Object.keys(MATRIX) as Type[]) {
        const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${c.method} ${c.path}`]: fakeRest(type) } });
        await run(tool(c.tool), c.args, ctx);
        const { method, path, body, query } = ctx.calls[0];
        sent.add(JSON.stringify({ method, path, body, query }));
      }
      expect(sent.size, c.tool).toBe(1);
    }
  });
});

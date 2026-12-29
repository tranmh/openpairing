import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { z } from "zod";
import { isDestructiveApiRoute } from "@/lib/api-token/scope";
import { findRoute, samplePathFor } from "../../api-catalog";
import { requireToolAccess, tierFailure } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { filterPlayers, playerRowToForm, tools } from "../../tools/players";
import { TOKENS, json, makeCtx, resultJson, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const T = "/api/tournaments/t1";

const NAMES = [
  "list_players",
  "add_player",
  "add_players_bulk",
  "update_player",
  "patch_player",
  "remove_player",
  "remove_all_players",
  "set_all_players_active",
  "set_seeding",
  "resort_players",
  "move_players",
  "update_ratings_from_list",
  "reset_rating_snapshot",
  "get_player_dwz_history",
  "set_player_missed_rounds",
];

/** The fixture one rung below each tier, and one at it. */
const LADDER: Record<string, { below: TokenName; at: TokenName }> = {
  read: { below: "player", at: "arbiterRead" },
  write: { below: "arbiterRead", at: "arbiterWrite" },
  destructive: { below: "arbiterWrite", at: "arbiterDestructive" },
};

const storedRow = {
  id: "p1",
  tournamentId: "t1",
  startingRank: 3,
  name: "Anna Alt",
  email: null,
  title: "WFM",
  ratingNational: 1850,
  ratingInternational: 1900,
  ratingNationalAtStart: 1840,
  fideId: "123",
  nationalId: null,
  birthDate: "1990-04-02T00:00:00.000Z",
  federation: "GER",
  sex: "F",
  club: "SK Alt",
  clubNumber: null,
  klassenstufe: null,
  pkz: "1001",
  dwzIndex: 12,
  kFactor: null,
  group: "A",
  type: null,
  pointsAdd: 0,
  active: true,
  subgroupId: null,
};

describe("players module definitions", () => {
  it("exposes exactly the 15 player tools (B3 + Phase 4 missed rounds), group players, profile lean", () => {
    expect(tools.map((t) => t.name).sort()).toEqual([...NAMES].sort());
    for (const t of tools) {
      expect(t.group).toBe("players");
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
        expect(e!.curated, `${t.name}`).toContain(t.name);
        expect(findRoute(r.method, samplePathFor(r.path))).toBe(e);
      }
    }
  });

  it("derives the destructive tier from the REST mapping", () => {
    for (const t of tools) {
      const destructive = t.rest.some((r) => isDestructiveApiRoute(r.method, samplePathFor(r.path)));
      expect(t.tier === "destructive", t.name).toBe(destructive);
      expect(t.annotations?.destructiveHint === true, t.name).toBe(destructive);
    }
    expect(tools.filter((t) => t.tier === "destructive").map((t) => t.name).sort()).toEqual(
      ["remove_all_players", "remove_player", "reset_rating_snapshot"].sort(),
    );
  });

  it("marks exactly the GET-only tools read-only", () => {
    for (const t of tools) {
      const getOnly = t.rest.every((r) => r.method === "GET");
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(getOnly);
      if (getOnly) expect(t.tier).toBe("read");
    }
  });

  it("imports the REST Zod schemas (shape keys preserved)", () => {
    const shape = (name: string) => Object.keys((tool(name).inputSchema as z.ZodObject).shape);
    expect(shape("add_player")).toEqual(expect.arrayContaining(["tournamentId", "name", "ratingNational", "refreezeAtStart"]));
    expect(shape("add_player")).toEqual(expect.arrayContaining(["missedRounds", "acknowledge", "breakGlass"]));
    expect(shape("add_players_bulk")).toEqual(["tournamentId", "players", "missedRounds", "acknowledge", "breakGlass"]);
    expect(shape("patch_player")).toEqual(["tournamentId", "playerId", "active", "group", "subgroupId", "acknowledge"]);
    expect(shape("set_seeding")).toEqual(["tournamentId", "playerIds"]);
    expect(shape("move_players")).toEqual([
      "tournamentId",
      "destinationTournamentId",
      "playerIds",
      "missedRounds",
      "acknowledge",
      "breakGlass",
      "group",
    ]);
    expect(shape("set_player_missed_rounds")).toEqual([
      "tournamentId",
      "playerId",
      "missedRounds",
      "acknowledge",
      "breakGlass",
    ]);
    expect(shape("update_ratings_from_list")).toEqual(["tournamentId", "ratingListId"]);
    expect(shape("update_player")).toEqual(expect.arrayContaining(["playerId", "breakGlass", "refreezeAtStart"]));
  });

  it("update_player's input does not inject default ratings for omitted fields", () => {
    const parsed = (tool("update_player").inputSchema as z.ZodObject).parse({
      tournamentId: "t1",
      playerId: "p1",
      club: "X",
    });
    expect(parsed).toEqual({ tournamentId: "t1", playerId: "p1", club: "X" });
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
  const cases: Array<[string, Record<string, unknown>, string, string, unknown]> = [
    ["add_player", { tournamentId: "t1", name: "Bob", ratingNational: 1500, ratingInternational: 0 }, "POST", `${T}/players`, { name: "Bob", ratingNational: 1500, ratingInternational: 0 }],
    ["add_players_bulk", { tournamentId: "t1", players: [{ name: "A" }, { name: "B" }] }, "POST", `${T}/players/bulk`, { players: [{ name: "A", ratingNational: 0, ratingInternational: 0 }, { name: "B", ratingNational: 0, ratingInternational: 0 }] }],
    ["patch_player", { tournamentId: "t1", playerId: "p 1", active: false, group: null }, "PATCH", `${T}/players/p%201`, { active: false, group: null }],
    ["remove_player", { tournamentId: "t1", playerId: "p1" }, "DELETE", `${T}/players/p1`, undefined],
    ["remove_all_players", { tournamentId: "t1" }, "DELETE", `${T}/players`, undefined],
    ["set_all_players_active", { tournamentId: "t1", active: true }, "PATCH", `${T}/players/bulk-active`, { active: true }],
    ["set_seeding", { tournamentId: "t1", playerIds: ["a", "b"] }, "PATCH", `${T}/players/seeding`, { playerIds: ["a", "b"] }],
    ["resort_players", { tournamentId: "t1", mode: "RANDOM", confirmSlug: "open-2026" }, "POST", `${T}/players/resort`, { mode: "RANDOM", confirmSlug: "open-2026" }],
    ["resort_players", { tournamentId: "t1", mode: "RATING" }, "POST", `${T}/players/resort`, { mode: "RATING" }],
    ["move_players", { tournamentId: "t1", destinationTournamentId: "t2", playerIds: ["p1"] }, "POST", `${T}/players/move`, { destinationTournamentId: "t2", playerIds: ["p1"] }],
    ["update_ratings_from_list", { tournamentId: "t1", ratingListId: "rl1" }, "POST", `${T}/players/update-ratings`, { ratingListId: "rl1" }],
    ["reset_rating_snapshot", { tournamentId: "t1" }, "POST", `${T}/players/reset-rating-snapshot`, undefined],
    ["get_player_dwz_history", { tournamentId: "t1", playerId: "p1" }, "GET", `${T}/players/p1/dwz-history`, undefined],
    ["add_player", { tournamentId: "t1", name: "Late", missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] }, "POST", `${T}/players`, { name: "Late", ratingNational: 0, ratingInternational: 0, missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] }],
    ["move_players", { tournamentId: "t1", destinationTournamentId: "t2", playerIds: ["p1"], acknowledge: ["MOVE_SOURCE_STARTED"] }, "POST", `${T}/players/move`, { destinationTournamentId: "t2", playerIds: ["p1"], acknowledge: ["MOVE_SOURCE_STARTED"] }],
    ["set_player_missed_rounds", { tournamentId: "t1", playerId: "p1", missedRounds: [{ roundNumber: 2, result: null }] }, "PUT", `${T}/players/p1/missed-rounds`, { missedRounds: [{ roundNumber: 2, result: null }] }],
  ];

  it.each(cases)("%s → exact method/path/body", async (name, args, method, path, body) => {
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${method} ${path}`]: json({ ok: true }) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method, path, auth: TOKENS.arbiterDestructive });
    expect(ctx.calls[0].body).toEqual(body);
    expect(ctx.calls[0].query).toBeUndefined();
  });

  it.each(cases)("%s passes a REST 4xx through as isError", async (name, args, method, path) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${method} ${path}`]: json({ error: "Conflict", code: "X" }, 409) },
    });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, error: "Conflict", code: "X" });
  });
});

describe("list_players", () => {
  const rows = [
    { ...storedRow, id: "p1", group: "A", subgroupId: "s1", active: true },
    { ...storedRow, id: "p2", name: "Ben", group: null, subgroupId: null, active: false },
    { ...storedRow, id: "p3", name: "Cem", group: "B", subgroupId: "s1", active: true },
  ];
  const ctxWith = () => makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/players`]: json(rows) } });

  it("GETs the list and trims each row", async () => {
    const ctx = ctxWith();
    const r = await run(tool("list_players"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: `${T}/players` });
    expect(ctx.calls[0].query).toBeUndefined();
    const out = resultJson(r) as Array<Record<string, unknown>>;
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({
      id: "p1",
      startingRank: 3,
      name: "Anna Alt",
      title: "WFM",
      ratingInternational: 1900,
      ratingNational: 1850,
      fideId: "123",
      pkz: "1001",
      federation: "GER",
      club: "SK Alt",
      sex: "F",
      group: "A",
      subgroupId: "s1",
      active: true,
      pointsAdd: 0,
      birthYear: 1990,
    });
    expect(out[0]).not.toHaveProperty("tournamentId");
  });

  it("filters client-side by activeOnly, group and subgroupId", async () => {
    const ids = async (args: Record<string, unknown>) =>
      (resultJson(await run(tool("list_players"), { tournamentId: "t1", ...args }, ctxWith())) as Array<{ id: string }>).map(
        (p) => p.id,
      );
    expect(await ids({ activeOnly: true })).toEqual(["p1", "p3"]);
    expect(await ids({ group: "A" })).toEqual(["p1"]);
    expect(await ids({ group: "" })).toEqual(["p2"]);
    expect(await ids({ subgroupId: "s1", activeOnly: true })).toEqual(["p1", "p3"]);
    expect(await ids({ subgroupId: "" })).toEqual(["p2"]);
  });

  it("verbose returns full rows (still filtered)", async () => {
    const r = await run(tool("list_players"), { tournamentId: "t1", verbose: true, activeOnly: true }, ctxWith());
    const out = resultJson(r) as Array<Record<string, unknown>>;
    expect(out.map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(out[0]).toHaveProperty("tournamentId", "t1");
  });

  it("passes both remarks through the trim when REST sends them (tournament staff)", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/players`]: json([{ ...storedRow, publicRemark: "late", staffRemark: "pays on site" }]) },
    });
    const out = resultJson(await run(tool("list_players"), { tournamentId: "t1" }, ctx)) as Array<Record<string, unknown>>;
    expect(out[0]).toMatchObject({ publicRemark: "late", staffRemark: "pays on site" });
  });

  it("a read-only arbiter: REST strips the staff remark, the tool adds nothing back (trimmed and verbose)", async () => {
    // What GET /players answers a READ_ONLY caller (src/lib/player-read-only.ts).
    const { stripReadOnlyPlayerFields } = await import("@/lib/player-read-only");
    const restRow = stripReadOnlyPlayerFields({ ...storedRow, publicRemark: "late", staffRemark: "pays on site" });
    for (const verbose of [false, true]) {
      const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/players`]: json([restRow]) } });
      const r = await run(tool("list_players"), { tournamentId: "t1", verbose }, ctx);
      const out = resultJson(r) as Array<Record<string, unknown>>;
      expect(out[0]).not.toHaveProperty("staffRemark");
      expect(out[0]).toHaveProperty("publicRemark", "late");
      expect(JSON.stringify(out)).not.toContain("pays on site");
    }
  });

  it("filterPlayers tolerates non-array bodies", () => {
    expect(filterPlayers({ error: "x" }, { activeOnly: true })).toEqual({ error: "x" });
  });

  it("passes a 403 through", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/players`]: json({ error: "Forbidden" }, 403) } });
    const r = await run(tool("list_players"), { tournamentId: "t1" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 403, error: "Forbidden" });
  });
});

describe("update_player (GET + PUT merge)", () => {
  it("merges the given fields over the stored record and PUTs the full form", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: {
        [`GET ${T}/players`]: json([{ ...storedRow, id: "other" }, storedRow]),
        [`PUT ${T}/players/p1`]: json({ id: "p1", club: "SK Neu" }),
      },
    });
    const r = await run(tool("update_player"), { tournamentId: "t1", playerId: "p1", club: "SK Neu", refreezeAtStart: true }, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`GET ${T}/players`, `PUT ${T}/players/p1`]);
    expect(ctx.calls[1].body).toEqual({
      name: "Anna Alt",
      title: "WFM",
      ratingNational: 1850,
      ratingInternational: 1900,
      fideId: "123",
      birthDate: "1990-04-02",
      federation: "GER",
      sex: "F",
      club: "SK Neu",
      pkz: "1001",
      dwzIndex: 12,
      group: "A",
      pointsAdd: 0,
      refreezeAtStart: true,
    });
    expect(resultJson(r)).toEqual({ id: "p1", club: "SK Neu" });
  });

  it("forwards breakGlass only when true", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`GET ${T}/players`]: json([storedRow]), [`PUT ${T}/players/p1`]: json({}) },
    });
    await run(tool("update_player"), { tournamentId: "t1", playerId: "p1", ratingNational: 1900, breakGlass: true }, ctx);
    expect(ctx.calls[1].body).toMatchObject({ ratingNational: 1900, breakGlass: true });
    const ctx2 = makeCtx({
      auth: "arbiterWrite",
      responses: { [`GET ${T}/players`]: json([storedRow]), [`PUT ${T}/players/p1`]: json({}) },
    });
    await run(tool("update_player"), { tournamentId: "t1", playerId: "p1", breakGlass: false }, ctx2);
    expect(ctx2.calls[1].body).not.toHaveProperty("breakGlass");
  });

  it("returns 404 without a PUT when the player is not in the list", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`GET ${T}/players`]: json([storedRow]) } });
    const r = await run(tool("update_player"), { tournamentId: "t1", playerId: "nope", club: "X" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "playerNotFound" });
    expect(ctx.calls).toHaveLength(1);
  });

  it("passes a failing GET through without a PUT", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`GET ${T}/players`]: json({ error: "Not found" }, 404) } });
    const r = await run(tool("update_player"), { tournamentId: "t1", playerId: "p1" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "Not found" });
    expect(ctx.calls).toHaveLength(1);
  });

  it("passes a PUT 409 (FIDE mode lock) through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: {
        [`GET ${T}/players`]: json([storedRow]),
        [`PUT ${T}/players/p1`]: json({ error: "locked", code: "FIDE_MODE_LOCKED" }, 409),
      },
    });
    const r = await run(tool("update_player"), { tournamentId: "t1", playerId: "p1", title: "FM" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 409, code: "FIDE_MODE_LOCKED" });
  });

  it("playerRowToForm keeps only form keys, drops nulls, shortens birthDate", () => {
    expect(playerRowToForm({ id: "x", name: "N", email: null, birthDate: "2001-01-01T00:00:00.000Z", active: false, refreezeAtStart: true })).toEqual({
      name: "N",
      birthDate: "2001-01-01",
    });
  });
});

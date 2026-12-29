import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { z } from "zod";
import { isDestructiveApiRoute } from "@/lib/api-token/scope";
import { findRoute, samplePathFor } from "../../api-catalog";
import { requireToolAccess, tierFailure } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { tools } from "../../tools/teams";
import { TOKENS, json, makeCtx, resultJson, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const T = "/api/tournaments/t1";

const NAMES = [
  "list_teams",
  "create_team",
  "update_team",
  "delete_team",
  "set_team_members",
  "sort_teams",
  "list_team_registrations",
  "review_team_registration",
  "list_team_fixtures",
  "postpone_team_match",
  "move_team",
];
/** The league season operations are rare: profile full (core stays under its cap). */
const FULL_PROFILE = new Set(["move_team"]);

const LADDER: Record<string, { below: TokenName; at: TokenName }> = {
  read: { below: "player", at: "arbiterRead" },
  write: { below: "arbiterRead", at: "arbiterWrite" },
  destructive: { below: "arbiterWrite", at: "arbiterDestructive" },
};

describe("teams module definitions", () => {
  it("exposes exactly the team tools, group teams, profile core (move_team: full)", () => {
    expect(tools.map((t) => t.name).sort()).toEqual([...NAMES].sort());
    for (const t of tools) {
      expect(t.group).toBe("teams");
      expect(t.profile, t.name).toBe(FULL_PROFILE.has(t.name) ? "full" : "core");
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

  it("delete_team is the only destructive tool (derived from the REST mapping)", () => {
    for (const t of tools) {
      const destructive = t.rest.some((r) => isDestructiveApiRoute(r.method, samplePathFor(r.path)));
      expect(t.tier === "destructive", t.name).toBe(destructive);
      expect(t.annotations?.destructiveHint === true, t.name).toBe(destructive);
    }
    expect(tools.filter((t) => t.tier === "destructive").map((t) => t.name)).toEqual(["delete_team"]);
  });

  it("marks exactly the GET-only tools read-only", () => {
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(t.rest.every((r) => r.method === "GET"));
    }
  });

  it("names the team types in every description", () => {
    for (const t of tools) expect(t.description, t.name).toMatch(/[Tt]eam (types|tournament)|SWISS_TEAM/);
  });

  it("imports the REST Zod schemas", () => {
    const shape = (name: string) => Object.keys((tool(name).inputSchema as z.ZodObject).shape);
    expect(shape("create_team")).toEqual(["tournamentId", "name", "shortName", "missedRounds"]);
    expect(shape("update_team")).toEqual(["tournamentId", "teamId", "name", "shortName", "active", "withdrawnAfterRound", "acknowledge"]);
    expect(shape("set_team_members")).toEqual(["tournamentId", "teamId", "members"]);
    expect(shape("sort_teams")).toEqual(["tournamentId", "mode", "order", "sortingDisplay"]);
    expect(shape("move_team")).toEqual(["tournamentId", "teamId", "targetTournamentId"]);
    expect(shape("postpone_team_match")).toEqual(["tournamentId", "matchId", "scheduledAt", "directorRemark", "acknowledge"]);
    expect(shape("review_team_registration")).toEqual(["tournamentId", "registrationId", "status", "rejectionNote", "missedRounds"]);
    // update_team is a partial: name is optional.
    expect((tool("update_team").inputSchema as z.ZodObject).safeParse({ tournamentId: "t1", teamId: "x" }).success).toBe(true);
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
    ["list_teams", { tournamentId: "t1" }, "GET", `${T}/teams`, undefined],
    ["create_team", { tournamentId: "t1", name: "SK A", shortName: "A" }, "POST", `${T}/teams`, { name: "SK A", shortName: "A" }],
    ["update_team", { tournamentId: "t1", teamId: "tm 1", shortName: "B" }, "PATCH", `${T}/teams/tm%201`, { shortName: "B" }],
    ["delete_team", { tournamentId: "t1", teamId: "tm1" }, "DELETE", `${T}/teams/tm1`, undefined],
    ["set_team_members", { tournamentId: "t1", teamId: "tm1", members: [{ playerId: "p1", boardNumber: 1 }] }, "PUT", `${T}/teams/tm1/members`, { members: [{ playerId: "p1", boardNumber: 1 }] }],
    ["sort_teams", { tournamentId: "t1", mode: "manual", order: ["tm2", "tm1"] }, "POST", `${T}/teams/sort`, { mode: "manual", order: ["tm2", "tm1"] }],
    ["list_team_registrations", { tournamentId: "t1" }, "GET", `${T}/team-registrations`, undefined, {}],
    ["list_team_registrations", { tournamentId: "t1", status: "PENDING" }, "GET", `${T}/team-registrations`, undefined, { status: "PENDING" }],
    ["review_team_registration", { tournamentId: "t1", registrationId: "reg1", status: "REJECTED", rejectionNote: "full" }, "PATCH", `${T}/team-registrations/reg1`, { status: "REJECTED", rejectionNote: "full" }],
    ["list_team_fixtures", { tournamentId: "t1" }, "GET", `${T}/fixtures`, undefined, {}],
    ["list_team_fixtures", { tournamentId: "t1", teamId: "tm1" }, "GET", `${T}/fixtures`, undefined, { teamId: "tm1" }],
    ["postpone_team_match", { tournamentId: "t1", matchId: "m1", scheduledAt: "2027-02-07T14:00:00+01:00" }, "PATCH", `${T}/team-matches/m1`, { scheduledAt: "2027-02-07T14:00:00+01:00", postpone: true }],
    ["postpone_team_match", { tournamentId: "t1", matchId: "m1", scheduledAt: "2027-02-07T14:00:00+01:00", directorRemark: "Krankheit", acknowledge: ["POSTPONEMENT_PAST_NEXT_ROUND"] }, "PATCH", `${T}/team-matches/m1`, { scheduledAt: "2027-02-07T14:00:00+01:00", postpone: true, directorRemark: "Krankheit", acknowledge: ["POSTPONEMENT_PAST_NEXT_ROUND"] }],
    ["postpone_team_match", { tournamentId: "t1", matchId: "m1", scheduledAt: null }, "PATCH", `${T}/team-matches/m1`, { scheduledAt: null, clearPostponement: true }],
    ["move_team", { tournamentId: "t1", teamId: "tm1", targetTournamentId: "t2" }, "POST", `${T}/teams/tm1/move`, { targetTournamentId: "t2" }],
  ];

  it.each(cases)("%s → exact method/path/body/query", async (name, args, method, path, body, query) => {
    const response = { id: "x" };
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${method} ${path}`]: json(response) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBeUndefined();
    expect(resultJson(r)).toEqual(response);
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method, path, auth: TOKENS.arbiterDestructive });
    expect(ctx.calls[0].body).toEqual(body);
    expect(ctx.calls[0].query).toEqual(query);
  });

  it.each(cases)("%s passes a REST 4xx through as isError", async (name, args, method, path) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${method} ${path}`]: json({ error: "notTeamType" }, 400) },
    });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "notTeamType", code: null });
  });

  it("create_team on an individual tournament surfaces the REST 400 unchanged", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${T}/teams`]: json({ error: "Not a team tournament" }, 400) },
    });
    const r = await run(tool("create_team"), { tournamentId: "t1", name: "X" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: `${T}/teams`, body: { name: "X" } });
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Not a team tournament" });
  });
});

describe("postpone_team_match", () => {
  it("refuses a date-time without an offset before any call (the route's isoDateTime)", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite" });
    await expect(run(tool("postpone_team_match"), { tournamentId: "t1", matchId: "m1", scheduledAt: "2027-02-07T14:00" }, ctx)).rejects.toThrow();
    expect(ctx.calls).toHaveLength(0);
  });

  it("passes a POSTPONEMENT_* 409 block through with its code", async () => {
    const block = { code: "POSTPONEMENT_LAST_ROUND", overridable: true, ack: "POSTPONEMENT_LAST_ROUND" };
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`PATCH ${T}/team-matches/m1`]: json({ error: "Last round", code: "POSTPONEMENT_LAST_ROUND", block }, 409) },
    });
    const r = await run(tool("postpone_team_match"), { tournamentId: "t1", matchId: "m1", scheduledAt: "2027-05-01T10:00:00Z" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, code: "POSTPONEMENT_LAST_ROUND" });
  });
});

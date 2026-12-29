import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { z } from "zod";
import { eventFormSchema } from "@/lib/validations/event";
import { seasonRolloverSchema } from "@/lib/validations/league";
import { findRoute, samplePathFor } from "../../api-catalog";
import { requireToolAccess } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { tools } from "../../tools/events";
import { TOKENS, json, makeCtx, resultJson, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const E1 = "/api/events/e1";

const LADDER: Record<string, { below: TokenName; at: TokenName }> = {
  read: { below: "player", at: "arbiterRead" },
  write: { below: "arbiterRead", at: "arbiterWrite" },
  destructive: { below: "arbiterWrite", at: "arbiterDestructive" },
};

describe("event tool definitions", () => {
  it("exposes the event tools, group events / profile core (create_next_season: full)", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "create_event",
        "create_next_season",
        "delete_event",
        "get_event",
        "list_event_eligible_tournaments",
        "list_events",
        "update_event",
      ].sort(),
    );
    for (const t of tools) {
      expect(t.group).toBe("events");
      expect(t.profile, t.name).toBe(t.name === "create_next_season" ? "full" : "core");
    }
  });

  it("satisfies the registry invariants", () => {
    expect(() => assertRegistryInvariants(tools)).not.toThrow();
  });

  it("maps every rest[] entry to a catalogue route that curates the tool", () => {
    for (const t of tools) {
      for (const r of t.rest) {
        const entry = findRoute(r.method, samplePathFor(r.path));
        expect(entry, `${t.name}: ${r.method} ${r.path}`).toBeDefined();
        expect(entry!.path).toBe(r.path);
        expect(entry!.curated).toContain(t.name);
        if (entry!.destructive) expect(t.tier).toBe("destructive");
      }
    }
    expect(tool("delete_event").tier).toBe("destructive");
    expect(tool("delete_event").annotations?.destructiveHint).toBe(true);
  });

  it("reuses eventFormSchema for create_event", () => {
    expect(tool("create_event").inputSchema).toBe(eventFormSchema);
  });

  it.each(tools.map((t) => t.name))("%s: tier gate below / at", (name) => {
    const t = tool(name);
    const rung = LADDER[t.tier];
    expect(rung).toBeDefined();
    expect(requireToolAccess({ auth: TOKENS[rung.below] }, t)?.structuredContent).toMatchObject({ code: "FORBIDDEN" });
    expect(requireToolAccess({ auth: TOKENS[rung.at] }, t)).toBeNull();
    expect(requireToolAccess({ auth: null }, t)?.structuredContent).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(t.annotations?.readOnlyHint).toBe(t.rest.every((r) => r.method === "GET"));
  });
});

describe("single-call event tools", () => {
  const cases: Array<{ name: string; args: Record<string, unknown>; method: string; path: string; query?: unknown; body?: unknown }> = [
    {
      name: "list_events",
      args: { page: 2, pageSize: 20, q: "fest" },
      method: "GET",
      path: "/api/events",
      query: { page: 2, pageSize: 20, q: "fest" },
    },
    { name: "get_event", args: { eventId: "e1" }, method: "GET", path: E1 },
    {
      name: "create_event",
      args: { name: "Chess Fest", location: "Berlin", dateFrom: "2026-07-01" },
      method: "POST",
      path: "/api/events",
      body: { name: "Chess Fest", location: "Berlin", dateFrom: "2026-07-01" },
    },
    { name: "delete_event", args: { eventId: "e1" }, method: "DELETE", path: E1 },
    {
      name: "list_event_eligible_tournaments",
      args: { eventId: "e1" },
      method: "GET",
      path: `${E1}/eligible-tournaments`,
    },
  ];

  it.each(cases)("$name → $method $path", async ({ name, args, method, path, query, body }) => {
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${method} ${path}`]: json({ ok: 1 }) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method, path, auth: TOKENS.arbiterDestructive });
    if (query === undefined) expect(ctx.calls[0].query === undefined || Object.keys(ctx.calls[0].query).length === 0).toBe(true);
    else expect(ctx.calls[0].query).toEqual(query);
    expect(ctx.calls[0].body).toEqual(body);
  });

  it.each(cases)("$name passes a REST 4xx through", async ({ name, args, method, path }) => {
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${method} ${path}`]: json({ error: "forbidden" }, 403) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 403, error: "forbidden" });
  });

  it("list_events omits absent params", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { "GET /api/events": json({ items: [] }) } });
    await run(tool("list_events"), { q: "" }, ctx);
    expect(ctx.calls[0].query).toEqual({});
  });
});

describe("update_event", () => {
  const current = {
    id: "e1",
    name: "Chess Fest",
    publicSlug: "chess-fest",
    description: "Summer",
    location: null,
    latitude: null,
    longitude: 13.4,
    dateFrom: "2026-07-01T00:00:00.000Z",
    dateTo: null,
    organizer: "Club",
    website: null,
    email: null,
    heroImageUrl: null,
    createdById: "u1",
    tournaments: [{ id: "t1" }],
  };

  it("GETs the event, merges the given fields and PUTs the full form", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`GET ${E1}`]: json(current), [`PUT ${E1}`]: json({ id: "e1", location: "Berlin" }) },
    });
    const r = await run(tool("update_event"), { eventId: "e1", location: "Berlin", description: "" }, ctx);
    expect(ctx.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`GET ${E1}`, `PUT ${E1}`]);
    const body = ctx.calls[1].body as Record<string, unknown>;
    expect(body).toEqual({
      name: "Chess Fest",
      publicSlug: "chess-fest",
      description: "",
      location: "Berlin",
      latitude: null,
      longitude: 13.4,
      dateFrom: "2026-07-01T00:00:00.000Z",
      organizer: "Club",
    });
    expect(eventFormSchema.safeParse(body).success).toBe(true);
    expect(resultJson(r)).toEqual({ id: "e1", location: "Berlin" });
  });

  it("stops after a failing GET", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`GET ${E1}`]: json({ error: "notFound" }, 404) } });
    const r = await run(tool("update_event"), { eventId: "e1", name: "X" }, ctx);
    expect(ctx.calls).toHaveLength(1);
    expect(r.structuredContent).toMatchObject({ status: 404 });
  });

  it("passes a slug conflict 409 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: {
        [`GET ${E1}`]: json(current),
        [`PUT ${E1}`]: json({ error: "slugAlreadyInUse", details: { field: "publicSlug" } }, 409),
      },
    });
    const r = await run(tool("update_event"), { eventId: "e1", publicSlug: "taken" }, ctx);
    expect(ctx.calls[1].body).toMatchObject({ publicSlug: "taken" });
    expect(r.structuredContent).toMatchObject({ status: 409, error: "slugAlreadyInUse" });
  });
});

describe("create_next_season", () => {
  const ROLLOVER = "/api/league/seasons/e1/rollover";
  const inputs = {
    name: "Saison 2027/28",
    placements: [{ teamId: "tm1", divisionId: "d2" }, { teamId: "tm9", divisionId: null }],
    tieDecisions: { d1: ["tm3", "tm4"] },
    relegatedIn: { d2: 1 },
    declinedPromotions: ["tm5"],
    declinedReprieves: ["tm6"],
    carrySquads: false,
  };

  it("takes exactly the rollover body (seasonRolloverSchema) plus eventId", () => {
    expect(Object.keys((tool("create_next_season").inputSchema as z.ZodObject).shape).sort()).toEqual(
      [...Object.keys(seasonRolloverSchema.shape), "eventId"].sort(),
    );
  });

  it("previews by default: preview true, nothing written", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`POST ${ROLLOVER}`]: json({ season: {}, plan: { refusals: [] } }) } });
    const r = await run(tool("create_next_season"), { eventId: "e1", ...inputs }, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: ROLLOVER, body: { ...inputs, preview: true } });
  });

  it("creates only on preview: false, with the § 11 inputs as given", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`POST ${ROLLOVER}`]: json({ eventId: "e2" }, 201) } });
    const r = await run(tool("create_next_season"), { eventId: "e1", preview: false, ...inputs }, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls[0].body).toEqual({ ...inputs, preview: false });
  });

  it("passes a 409 with the plan's refusals through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${ROLLOVER}`]: json({ error: "refused", plan: { refusals: [{ code: "ZONE_UNDECIDED" }] } }, 409) },
    });
    const r = await run(tool("create_next_season"), { eventId: "e1", preview: false, name: "S" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, error: "refused" });
  });
});

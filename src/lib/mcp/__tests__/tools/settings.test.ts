import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { createReportLayoutSchema } from "@/lib/validations/report-layout";
import { findRoute, samplePathFor } from "../../api-catalog";
import { requireToolAccess } from "../../context";
import { assertRegistryInvariants, toolInputObject } from "../../registry";
import { SETTINGS_SECTIONS, tools } from "../../tools/settings";
import { TOKENS, empty, json, makeCtx, resultJson, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const T1 = "/api/tournaments/t1";

const LADDER: Record<string, { below: TokenName; at: TokenName }> = {
  read: { below: "player", at: "arbiterRead" },
  write: { below: "arbiterRead", at: "arbiterWrite" },
};

describe("settings tool definitions", () => {
  it("exposes the six settings tools with the B8 profiles", () => {
    expect(Object.fromEntries(tools.map((t) => [t.name, t.profile]))).toEqual({
      get_tournament_settings: "lean",
      set_tournament_settings: "lean",
      list_report_layouts: "full",
      create_report_layout: "full",
      update_report_layout: "full",
      delete_report_layout: "full",
    });
    for (const t of tools) expect(t.group).toBe("settings");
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
        expect(entry!.destructive).toBe(false);
      }
    }
    expect(tool("get_tournament_settings").rest).toHaveLength(5);
    expect(tool("set_tournament_settings").rest).toHaveLength(5);
  });

  it("keeps the top-level input a plain object and reuses the layout schema", () => {
    for (const t of tools) expect(toolInputObject(t)).not.toBeNull();
    const create = tool("create_report_layout").inputSchema as typeof createReportLayoutSchema;
    expect(Object.keys(create.shape)).toEqual([...Object.keys(createReportLayoutSchema.shape), "tournamentId"]);
  });

  it("annotates read-only and idempotent tools", () => {
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(t.rest.every((r) => r.method === "GET"));
      expect(t.annotations?.destructiveHint).toBeUndefined();
    }
  });

  it.each(tools.map((t) => t.name))("%s: tier gate below / at", (name) => {
    const t = tool(name);
    const rung = LADDER[t.tier];
    expect(rung).toBeDefined();
    expect(requireToolAccess({ auth: TOKENS[rung.below] }, t)?.structuredContent).toMatchObject({ code: "FORBIDDEN" });
    expect(requireToolAccess({ auth: TOKENS[rung.at] }, t)).toBeNull();
    expect(requireToolAccess({ auth: null }, t)?.structuredContent).toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

describe("get_tournament_settings", () => {
  it.each(Object.entries(SETTINGS_SECTIONS))("section %s → GET T/%s", async (section, segment) => {
    const path = `${T1}/${segment}`;
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${path}`]: json([{ x: 1 }]) } });
    const r = await run(tool("get_tournament_settings"), { tournamentId: "t1", section }, ctx);
    expect(ctx.calls).toEqual([expect.objectContaining({ method: "GET", path, auth: TOKENS.arbiterRead })]);
    expect(ctx.calls[0].body).toBeUndefined();
    expect(resultJson(r)).toEqual([{ x: 1 }]);
  });

  it("passes a 403 through", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T1}/prizes`]: json({ error: "forbidden" }, 403) } });
    const r = await run(tool("get_tournament_settings"), { tournamentId: "t1", section: "prizes" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 403, error: "forbidden" });
  });
});

describe("set_tournament_settings", () => {
  const cases = [
    {
      settings: { section: "tiebreaks", tiebreaks: [{ type: "BUCHHOLZ", priority: 1 }] },
      path: `${T1}/tiebreaks`,
      body: { tiebreaks: [{ type: "BUCHHOLZ", priority: 1 }] },
    },
    {
      settings: { section: "categories", categories: [{ type: "AGE", name: "U12", maxValue: 2014, priority: 0 }] },
      path: `${T1}/categories`,
      body: { categories: [{ type: "AGE", name: "U12", maxValue: 2014, priority: 0 }] },
    },
    {
      settings: { section: "forbidden_pairs", pairs: [{ player1Id: "a", player2Id: "b" }] },
      path: `${T1}/forbidden-pairs`,
      body: { pairs: [{ player1Id: "a", player2Id: "b" }] },
    },
    {
      settings: { section: "prizes", prizes: [{ place: 1, amount: 100 }] },
      path: `${T1}/prizes`,
      body: { prizes: [{ place: 1, amount: 100 }] },
    },
    {
      settings: { section: "schedule", schedules: [{ roundNumber: 1, dateTime: "2026-05-01T09:00:00Z" }] },
      path: `${T1}/schedule`,
      body: { schedules: [{ roundNumber: 1, dateTime: "2026-05-01T09:00:00Z" }] },
    },
  ];

  it.each(cases)("$settings.section → PUT $path without the discriminator", async ({ settings, path, body }) => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PUT ${path}`]: json({ ok: true }) } });
    const r = await run(tool("set_tournament_settings"), { tournamentId: "t1", settings }, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method: "PUT", path });
    expect(ctx.calls[0].body).toEqual(body);
  });

  it("the input schema validates each branch with the route schema", () => {
    const schema = tool("set_tournament_settings").inputSchema as unknown as Record<string, { safeParse: (v: unknown) => { success: boolean } }>;
    expect(schema.settings.safeParse(cases[0].settings).success).toBe(true);
    expect(schema.settings.safeParse({ section: "forbidden_pairs", pairs: [{ player1Id: "a", player2Id: "a" }] }).success).toBe(false);
    expect(schema.settings.safeParse({ section: "nope" }).success).toBe(false);
  });

  it("passes a 400 (round beyond tournament rounds) through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`PUT ${T1}/schedule`]: json({ error: "Round 9 exceeds 7" }, 400) },
    });
    const r = await run(tool("set_tournament_settings"), { tournamentId: "t1", settings: cases[4].settings }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Round 9 exceeds 7" });
  });
});

describe("report layouts", () => {
  const LAYOUT = "/api/tournaments/t1/report-layouts";

  it("list_report_layouts forwards reportType", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${LAYOUT}`]: json([]) } });
    await run(tool("list_report_layouts"), { tournamentId: "t1", reportType: "standings" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: LAYOUT, query: { reportType: "standings" } });
    const ctx2 = makeCtx({ auth: "arbiterRead", responses: { [`GET ${LAYOUT}`]: json([]) } });
    await run(tool("list_report_layouts"), { tournamentId: "t1" }, ctx2);
    expect(ctx2.calls[0].query).toEqual({});
  });

  it("create_report_layout POSTs the layout without tournamentId", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`POST ${LAYOUT}`]: json({ id: "l1" }, 201) } });
    const args = {
      tournamentId: "t1",
      name: "Compact",
      reportType: "standings",
      columns: [{ key: "rank", label: "Rk", visible: true }],
      fontSize: 10,
    };
    const r = await run(tool("create_report_layout"), args, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: LAYOUT });
    expect(ctx.calls[0].body).toEqual({
      name: "Compact",
      reportType: "standings",
      columns: [{ key: "rank", label: "Rk", visible: true }],
      fontSize: 10,
      fontFamily: "sans-serif",
      linesPerPage: 40,
      isDefault: false,
    });
    expect(resultJson(r)).toEqual({ id: "l1" });
  });

  it("update_report_layout PATCHes only the given fields", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PATCH ${LAYOUT}/l1`]: json({ id: "l1" }) } });
    await run(tool("update_report_layout"), { tournamentId: "t1", layoutId: "l1", isDefault: true }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "PATCH", path: `${LAYOUT}/l1` });
    expect(ctx.calls[0].body).toEqual({ isDefault: true });
  });

  it("delete_report_layout maps 204 to ok", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`DELETE ${LAYOUT}/l1`]: empty(204) } });
    const r = await run(tool("delete_report_layout"), { tournamentId: "t1", layoutId: "l1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "DELETE", path: `${LAYOUT}/l1` });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(resultJson(r)).toEqual({ ok: true, status: 204 });
  });

  it.each([
    ["list_report_layouts", { tournamentId: "t1" }, `GET ${LAYOUT}`],
    ["create_report_layout", { tournamentId: "t1", name: "x", reportType: "s", columns: [{ key: "rank", label: "Rk", visible: true }] }, `POST ${LAYOUT}`],
    ["update_report_layout", { tournamentId: "t1", layoutId: "l1" }, `PATCH ${LAYOUT}/l1`],
    ["delete_report_layout", { tournamentId: "t1", layoutId: "l1" }, `DELETE ${LAYOUT}/l1`],
  ] as const)("%s passes a 404 through", async (name, args, key) => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [key]: json({ error: "notFound" }, 404) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "notFound" });
  });
});

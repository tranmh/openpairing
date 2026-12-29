import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  fromPresetSchema,
  stageCloseSchema,
  stageCreateSchema,
  stageReorderSchema,
  stageUpdateSchema,
} from "@/lib/validations/stage";
import { subgroupMembersSchema, subgroupNameSchema } from "@/lib/validations/subgroup";
import { wamGroupsCreateSchema } from "@/lib/validations/wam";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tools } from "../../tools/stages";
import { buildContext, requireToolAccess } from "../../context";
import type { CallApiOptions } from "../../api-client";
import { expandPreset } from "@/lib/stages/presets";
import { bundleTranslator } from "@/test/bundle-translator";
import { findRoute } from "../../api-catalog";
import { ApiCallError } from "../../api-client";
import { assertRegistryInvariants, toolInputObject } from "../../registry";
import type { McpTier, ToolDefinition } from "../../types";
import { TOKENS, json, makeCtx, resultJson, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);

/** Parse args through the tool's input schema (what the SDK does) and run the handler. */
function runParsed(t: ToolDefinition, args: Record<string, unknown>, ctx: ReturnType<typeof makeCtx>) {
  const parsed = toolInputObject(t)!.parse(args) as Record<string, unknown>;
  return run(t, parsed, ctx);
}

const TIER_RANK: Record<McpTier, number> = {
  public: 0,
  player: 1,
  read: 2,
  write: 3,
  destructive: 4,
  admin: 5,
  super_admin: 6,
};

/** [token just below the tier, token exactly at the tier]. */
const TIER_FIXTURES: Partial<Record<McpTier, [TokenName, TokenName]>> = {
  player: ["none", "player"],
  read: ["player", "arbiterRead"],
  write: ["arbiterRead", "arbiterWrite"],
  destructive: ["arbiterWrite", "arbiterDestructive"],
};

const T = "/api/tournaments/t1";
const swissConfig = { pairingSystem: "SWISS" };
const topK = { kind: "TOP_K", k: 8, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" };

interface Case {
  name: string;
  args: Record<string, unknown>;
  method: string;
  path: string;
  body?: unknown;
}

const CASES: Case[] = [
  { name: "list_stages", args: { tournamentId: "t1" }, method: "GET", path: `${T}/stages` },
  {
    name: "create_stage",
    args: { tournamentId: "t1", name: "Qualifier", rounds: 5, config: swissConfig, transitionRule: topK },
    method: "POST",
    path: `${T}/stages`,
    body: { name: "Qualifier", rounds: 5, config: swissConfig, transitionRule: topK },
  },
  {
    name: "update_stage",
    args: { tournamentId: "t1", stageId: "s 1", name: "Final", transitionRule: null },
    method: "PATCH",
    path: `${T}/stages/s%201`,
    body: { name: "Final", transitionRule: null },
  },
  { name: "delete_stage", args: { tournamentId: "t1", stageId: "s1" }, method: "DELETE", path: `${T}/stages/s1` },
  {
    name: "reorder_stages",
    args: { tournamentId: "t1", orderedStageIds: ["s2", "s1"] },
    method: "PUT",
    path: `${T}/stages/reorder`,
    body: { orderedStageIds: ["s2", "s1"] },
  },
  {
    name: "apply_stage_preset",
    args: { tournamentId: "t1", preset: "SWISS_TO_KO", registrationCount: 32, totalRounds: 7 },
    method: "POST",
    path: `${T}/stages/from-preset`,
    body: { preset: "SWISS_TO_KO", registrationCount: 32, totalRounds: 7 },
  },
  {
    name: "preview_stage_qualifiers",
    args: { tournamentId: "t1", stageId: "s1" },
    method: "GET",
    path: `${T}/stages/s1/qualifiers`,
  },
  {
    name: "close_stage",
    args: {
      tournamentId: "t1",
      stageId: "s1",
      previewHash: "abc",
      confirmedQualifierIds: ["p1", "p2"],
      manualSeedOverrides: [
        { entrantId: "p1", seed: 2 },
        { entrantId: "p2", seed: 1 },
      ],
    },
    method: "POST",
    path: `${T}/stages/s1/close`,
    body: {
      previewHash: "abc",
      confirmedQualifierIds: ["p1", "p2"],
      manualSeedOverrides: [
        { entrantId: "p1", seed: 2 },
        { entrantId: "p2", seed: 1 },
      ],
    },
  },
  { name: "reopen_stage", args: { tournamentId: "t1", stageId: "s1" }, method: "POST", path: `${T}/stages/s1/reopen` },
  { name: "list_subgroups", args: { tournamentId: "t1" }, method: "GET", path: `${T}/subgroups` },
  {
    name: "create_subgroup",
    args: { tournamentId: "t1", name: "Juniors" },
    method: "POST",
    path: `${T}/subgroups`,
    body: { name: "Juniors" },
  },
  {
    name: "rename_subgroup",
    args: { tournamentId: "t1", subgroupId: "g1", name: "Seniors" },
    method: "PATCH",
    path: `${T}/subgroups/g1`,
    body: { name: "Seniors" },
  },
  { name: "delete_subgroup", args: { tournamentId: "t1", subgroupId: "g1" }, method: "DELETE", path: `${T}/subgroups/g1` },
  {
    name: "set_subgroup_members",
    args: { tournamentId: "t1", subgroupId: "g1", playerIds: ["p1", "p2"] },
    method: "PUT",
    path: `${T}/subgroups/g1/players`,
    body: { playerIds: ["p1", "p2"] },
  },
  {
    name: "create_wam_groups",
    args: { tournamentId: "t1", method: "SERPENTINE" },
    method: "POST",
    path: `${T}/wam-groups`,
    body: { method: "SERPENTINE" },
  },
  { name: "clear_wam_groups", args: { tournamentId: "t1" }, method: "DELETE", path: `${T}/wam-groups` },
];

describe("stage tool definitions", () => {
  it("exposes exactly the 16 B3 stage tools, all group stages / profile core", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(CASES.map((c) => c.name).sort());
    expect(tools).toHaveLength(16);
    for (const t of tools) {
      expect(t.group).toBe("stages");
      expect(t.profile).toBe("core");
    }
  });

  it("satisfies the registry invariants", () => {
    expect(() => assertRegistryInvariants(tools)).not.toThrow();
  });

  it("maps every rest[] entry to a catalogue route that curates the tool, at or above its tier", () => {
    for (const t of tools) {
      for (const r of t.rest) {
        const entry = findRoute(r.method, r.path);
        expect(entry, `${t.name} ${r.method} ${r.path}`).toBeDefined();
        expect(entry!.path).toBe(r.path);
        expect(entry!.curated).toContain(t.name);
        expect(TIER_RANK[t.tier]).toBeGreaterThanOrEqual(TIER_RANK[entry!.tier]);
        if (entry!.destructive) expect(t.tier).toBe("destructive");
      }
    }
  });

  it("derives destructive tiers from scope.ts", () => {
    const destructive = tools.filter((t) => t.tier === "destructive").map((t) => t.name).sort();
    expect(destructive).toEqual(["apply_stage_preset", "clear_wam_groups", "delete_stage", "delete_subgroup"]);
    for (const t of tools) {
      expect(t.annotations?.destructiveHint === true).toBe(t.tier === "destructive");
      expect(t.annotations?.readOnlyHint === true).toBe(t.rest.every((r) => r.method === "GET"));
    }
  });

  it("reuses the REST Zod schemas (shape-extended with path params)", () => {
    const shapeOf = (name: string) => (tool(name).inputSchema as unknown as { shape: Record<string, unknown> }).shape;
    for (const [name, schema] of [
      ["create_stage", stageCreateSchema],
      ["update_stage", stageUpdateSchema],
      ["reorder_stages", stageReorderSchema],
      ["apply_stage_preset", fromPresetSchema],
      ["close_stage", stageCloseSchema],
      ["create_subgroup", subgroupNameSchema],
      ["rename_subgroup", subgroupNameSchema],
      ["set_subgroup_members", subgroupMembersSchema],
      ["create_wam_groups", wamGroupsCreateSchema],
    ] as const) {
      for (const [key, field] of Object.entries(schema.shape)) expect(shapeOf(name)[key], `${name}.${key}`).toBe(field);
    }
  });

  it("close_stage requires previewHash and says where it comes from", () => {
    expect(tool("close_stage").description).toContain("preview_stage_qualifiers");
    expect(() => toolInputObject(tool("close_stage"))!.parse({ tournamentId: "t1", stageId: "s1" })).toThrow();
  });

  it("create_wam_groups rejects an unknown method before REST", () => {
    expect(() =>
      toolInputObject(tool("create_wam_groups"))!.parse({ tournamentId: "t1", method: "ZIGZAG" }),
    ).toThrow();
  });
});

describe("stage tool tier gating", () => {
  it.each(tools.map((t) => [t.name, t.tier] as const))("%s (%s)", (name, tier) => {
    const [below, at] = TIER_FIXTURES[tier]!;
    expect(requireToolAccess({ auth: TOKENS[below] }, tool(name))).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS[at] }, tool(name))).toBeNull();
  });
});

describe("stage tool REST mapping", () => {
  it.each(CASES.map((c) => [c.name, c] as const))("%s", async (_name, c) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${c.method} ${c.path}`]: json({ ok: true, echo: c.name }) },
    });
    const r = await runParsed(tool(c.name), c.args, ctx);
    expect(r.isError).toBeUndefined();
    expect(resultJson(r)).toEqual({ ok: true, echo: c.name });
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method: c.method, path: c.path, auth: TOKENS.arbiterDestructive });
    expect(ctx.calls[0].query).toBeUndefined();
    expect(ctx.calls[0].body).toEqual(c.body);
  });

  it("create_stage applies the schema default rounds = 0", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`POST ${T}/stages`]: json({ id: "s9" }, 201) } });
    await runParsed(
      tool("create_stage"),
      { tournamentId: "t1", name: "KO", config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" }, transitionRule: null },
      ctx,
    );
    expect(ctx.calls[0].body).toEqual({
      name: "KO",
      rounds: 0,
      config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
      transitionRule: null,
    });
  });

  it.each(CASES.map((c) => [c.name, c] as const))("%s passes a REST 4xx through as isError", async (_name, c) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${c.method} ${c.path}`]: json({ error: "pipelineLocked", details: [{ path: [] }] }, 409) },
    });
    const r = await runParsed(tool(c.name), c.args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, error: "pipelineLocked", details: [{ path: [] }] });
  });

  it("close_stage surfaces a STALE_PREVIEW 409 with its code", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`POST ${T}/stages/s1/close`]: json({ error: "stale", code: "STALE_PREVIEW" }, 409) },
    });
    const r = await runParsed(tool("close_stage"), { tournamentId: "t1", stageId: "s1", previewHash: "old" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 409, code: "STALE_PREVIEW" });
  });

  it("maps a thrown ApiCallError (timeout, bad path) to an error result", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite" });
    ctx.callApi = async () => {
      throw new ApiCallError(504, "Upstream timeout", undefined, "timeout");
    };
    const r = await runParsed(tool("list_stages"), { tournamentId: "t1" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 504, code: "timeout" });
  });
});

/**
 * Stage names are persisted DATA (public pages, exports), not a transient
 * message, so `apply_stage_preset` must not let them follow the MCP transport
 * default ("en", chosen so LLMs read errors well). The REST route names the
 * stages in the `x-openpairing-name-locale` header's locale when one is sent
 * and in the request (cookie) locale otherwise; the fake REST below models
 * exactly that contract (the route test pins the route side, api-client.test
 * the header). Error messages keep using the MCP locale.
 */
describe("apply_stage_preset: stage-name locale", () => {
  const bundleFor = (locale: string) =>
    JSON.parse(readFileSync(join(__dirname, `../../../../../messages/${locale}.json`), "utf-8"));

  function fakeRestCtx(headers: Record<string, string> = {}) {
    const dispatched: CallApiOptions[] = [];
    const ctx = buildContext(
      { requestInfo: { headers } },
      {
        callApi: async (o) => {
          dispatched.push(o);
          const body = o.body as { preset: "SWISS_TO_KO" | "GROUPS_TO_KO" | "SWISS_TO_PLACEMENT" };
          const nameLocale = o.nameLocale ?? o.locale ?? "en";
          const names = expandPreset(body.preset, bundleTranslator(bundleFor(nameLocale), "stages"));
          return json({ stages: names.map((d) => ({ name: d.name })) }, 201);
        },
      },
    );
    return { ctx, dispatched };
  }
  const names = (r: Awaited<ReturnType<typeof run>>) =>
    (resultJson(r) as { stages: { name: string }[] }).stages.map((s) => s.name);

  it("no locale stated anywhere → the application default locale (German names, as before)", async () => {
    const { ctx, dispatched } = fakeRestCtx();
    const r = await run(tool("apply_stage_preset"), { tournamentId: "t1", preset: "SWISS_TO_KO" }, ctx);
    expect(names(r)).toEqual(["Vorrunde", "K.o.-Runde"]);
    // Errors keep the MCP default.
    expect(dispatched[0].locale).toBe("en");
  });

  it("an explicit locale argument wins: locale \"en\" → English names", async () => {
    const { ctx, dispatched } = fakeRestCtx();
    const r = await run(
      tool("apply_stage_preset"),
      { tournamentId: "t1", preset: "GROUPS_TO_KO", locale: "en" },
      ctx,
    );
    expect(names(r)).toEqual(["Group stage", "Knockout stage"]);
    expect(dispatched[0].locale).toBe("en");
    // The argument is the tool's, not a REST body field.
    expect(dispatched[0].body).toEqual({ preset: "GROUPS_TO_KO" });
  });

  it("the argument also beats a locale the client sent", async () => {
    const { ctx } = fakeRestCtx({ cookie: "NEXT_LOCALE=fr" });
    const r = await run(tool("apply_stage_preset"), { tournamentId: "t1", preset: "SWISS_TO_KO", locale: "de" }, ctx);
    expect(names(r)).toEqual(["Vorrunde", "K.o.-Runde"]);
  });

  it("a locale the MCP client really sent (Accept-Language) is honoured without the argument", async () => {
    const { ctx } = fakeRestCtx({ "accept-language": "en-US,en;q=0.9" });
    const r = await run(tool("apply_stage_preset"), { tournamentId: "t1", preset: "SWISS_TO_PLACEMENT" }, ctx);
    expect(names(r)).toEqual(["Qualifier", "Placement stage"]);
  });

  it("rejects a locale that is not one of the supported bundles", () => {
    expect(() =>
      toolInputObject(tool("apply_stage_preset"))!.parse({ tournamentId: "t1", preset: "SWISS_TO_KO", locale: "xx" }),
    ).toThrow();
  });

  it("documents the locale behaviour in the tool description", () => {
    expect(tool("apply_stage_preset").description).toMatch(/locale/);
  });
});

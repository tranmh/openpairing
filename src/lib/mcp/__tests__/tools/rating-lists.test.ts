import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { fideImportSchema } from "@/lib/validations/rating-list";
import { tools } from "../../tools/rating-lists";
import { requireToolAccess } from "../../context";
import { findRoute } from "../../api-catalog";
import { ApiCallError } from "../../api-client";
import { assertRegistryInvariants, toolInputObject } from "../../registry";
import type { McpTier, ToolDefinition } from "../../types";
import { TOKENS, json, makeCtx, resultJson, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);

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

const TIER_FIXTURES: Partial<Record<McpTier, [TokenName, TokenName]>> = {
  player: ["none", "player"],
  read: ["player", "arbiterRead"],
  write: ["arbiterRead", "arbiterWrite"],
  destructive: ["arbiterWrite", "arbiterDestructive"],
};

interface Case {
  name: string;
  args: Record<string, unknown>;
  method: string;
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
}

const CASES: Case[] = [
  {
    name: "list_rating_lists",
    args: { nonEmpty: true },
    method: "GET",
    path: "/api/rating-lists",
    query: { nonEmpty: "1" },
  },
  {
    name: "search_rating_list",
    args: { q: "Mueller, Hans", club: "SK Musterstadt", type: "DWZ", limit: 25, offset: 25 },
    method: "GET",
    path: "/api/rating-lists/search",
    query: { q: "Mueller, Hans", club: "SK Musterstadt", type: "DWZ", limit: 25, offset: 25 },
  },
  {
    name: "import_fide_rating_list",
    args: { type: "FIDE_RAPID" },
    method: "POST",
    path: "/api/rating-lists",
    body: { type: "FIDE_RAPID" },
  },
  { name: "delete_rating_list", args: { ratingListId: "rl1" }, method: "DELETE", path: "/api/rating-lists/rl1" },
];

describe("rating-list tool definitions", () => {
  it("exposes exactly the 4 B3 rating-list tools, all group rating_lists / profile core", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(CASES.map((c) => c.name).sort());
    for (const t of tools) {
      expect(t.group).toBe("rating_lists");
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

  it("tiers the lookups like the catalogue (player) and calls them an arbiter rating lookup", () => {
    expect(tool("list_rating_lists").tier).toBe("player");
    expect(tool("search_rating_list").tier).toBe("player");
    expect(tool("import_fide_rating_list").tier).toBe("write");
    expect(tool("delete_rating_list").tier).toBe("destructive");
    expect(tool("list_rating_lists").description).toContain("Arbiter rating lookup");
    expect(tool("search_rating_list").description).toContain("Arbiter rating lookup");
    expect(tool("list_rating_lists").annotations?.readOnlyHint).toBe(true);
    expect(tool("search_rating_list").annotations?.readOnlyHint).toBe(true);
    expect(tool("delete_rating_list").annotations?.destructiveHint).toBe(true);
  });

  it("imports fideImportSchema as the import tool's input", () => {
    expect(tool("import_fide_rating_list").inputSchema).toBe(fideImportSchema);
  });

  it("search_rating_list needs a 2-char q or club and a known type", () => {
    const parse = (args: Record<string, unknown>) => () => toolInputObject(tool("search_rating_list"))!.parse(args);
    expect(parse({})).toThrow();
    expect(parse({ q: "a" })).toThrow();
    expect(parse({ q: "ab" })).not.toThrow();
    expect(parse({ club: "SK" })).not.toThrow();
    expect(parse({ q: "ab", type: "ELO" })).toThrow();
    expect(parse({ q: "ab", limit: 401 })).toThrow();
  });
});

describe("rating-list tool tier gating", () => {
  it.each(tools.map((t) => [t.name, t.tier] as const))("%s (%s)", (name, tier) => {
    const [below, at] = TIER_FIXTURES[tier]!;
    expect(requireToolAccess({ auth: TOKENS[below] }, tool(name))).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS[at] }, tool(name))).toBeNull();
  });
});

describe("rating-list tool REST mapping", () => {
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
    if (c.method === "GET") expect(ctx.calls[0].query).toEqual(c.query ?? {});
    else expect(ctx.calls[0].query).toBeUndefined();
    expect(ctx.calls[0].body).toEqual(c.body);
  });

  it("omits unset search params and nonEmpty=false", async () => {
    const ctx = makeCtx({
      auth: "player",
      responses: {
        "GET /api/rating-lists": json([]),
        "GET /api/rating-lists/search": json({ entries: [], hasMore: false }),
      },
    });
    await runParsed(tool("list_rating_lists"), { nonEmpty: false }, ctx);
    await runParsed(tool("search_rating_list"), { club: "SK Musterstadt" }, ctx);
    expect(ctx.calls[0].query).toEqual({});
    expect(ctx.calls[1].query).toEqual({ club: "SK Musterstadt" });
  });

  it.each(CASES.map((c) => [c.name, c] as const))("%s passes a REST 4xx through as isError", async (_name, c) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${c.method} ${c.path}`]: json({ error: "Rating list not found" }, 404) },
    });
    const r = await runParsed(tool(c.name), c.args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "Rating list not found" });
  });

  it("maps a thrown ApiCallError (FIDE download timeout) to an error result", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite" });
    ctx.callApi = async () => {
      throw new ApiCallError(504, "Upstream timeout", undefined, "timeout");
    };
    const r = await runParsed(tool("import_fide_rating_list"), { type: "FIDE_STANDARD" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 504, code: "timeout" });
  });
});

import { describe, it, expect, vi, afterEach } from "vitest";
import { z } from "zod";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  ALL_TOOLS,
  MAX_DESCRIPTION_LENGTH,
  MAX_TOOLS_LIST_BYTES,
  PROFILE_CAPS,
  REST_EXEMPT_TOOLS,
  assertRegistryInvariants,
  profileFromRequest,
  registryViolations,
  selectTools,
  toolInputJsonSchema,
  toolInputObject,
  toolsListPayload,
} from "../registry";
import { API_CATALOG } from "../api-catalog";
import { defineTool, type McpTier, type RestRef, type ToolDefinition } from "../types";
import { jsonResult } from "../result";

const TIER_RANK: Record<McpTier, number> = {
  public: 0,
  player: 1,
  read: 2,
  write: 3,
  destructive: 4,
  admin: 5,
  super_admin: 6,
};

describe("registry invariants", () => {
  it("holds for ALL_TOOLS", () => {
    expect(registryViolations()).toEqual([]);
    expect(() => assertRegistryInvariants()).not.toThrow();
  });

  it("has unique snake_case names", () => {
    const names = ALL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
  });

  it("keeps descriptions within 400 chars", () => {
    for (const t of ALL_TOOLS) expect(t.description.length, t.name).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
  });

  it("maps every non-exempt tool to REST", () => {
    for (const t of ALL_TOOLS) {
      if (REST_EXEMPT_TOOLS.has(t.name)) continue;
      expect(t.rest.length, t.name).toBeGreaterThan(0);
    }
  });

  it("only maps REST routes that exist in the catalogue, at a tier no lower than the route's", () => {
    const byKey = new Map(API_CATALOG.map((e) => [`${e.method} ${e.path}`, e]));
    for (const t of ALL_TOOLS) {
      for (const r of t.rest) {
        const entry = byKey.get(`${r.method} ${r.path}`);
        expect(entry, `${t.name}: ${r.method} ${r.path} not in API_CATALOG`).toBeDefined();
        if (entry) {
          expect(TIER_RANK[t.tier], `${t.name} tier ${t.tier} < route tier ${entry.tier}`).toBeGreaterThanOrEqual(
            TIER_RANK[entry.tier],
          );
        }
      }
    }
  });

  it("converts every inputSchema to JSON Schema (Zod v4) as an object", () => {
    for (const t of ALL_TOOLS) {
      const schema = toolInputJsonSchema(t);
      expect(schema.type, t.name).toBe("object");
    }
  });

  it("keeps the full tools/list payload under 300 KB", () => {
    const bytes = Buffer.byteLength(JSON.stringify({ tools: toolsListPayload("full") }), "utf8");
    expect(bytes).toBeLessThan(MAX_TOOLS_LIST_BYTES);
  });
});

describe("registryViolations catches bad definitions", () => {
  const base = {
    title: "T",
    description: "d",
    group: "tournaments" as const,
    profile: "core" as const,
    tier: "write" as McpTier,
    inputSchema: {},
    rest: [{ method: "GET", path: "/api/tournaments/{id}" }] as RestRef[],
    annotations: { readOnlyHint: true } as { readOnlyHint?: boolean },
    handler: async () => jsonResult(null),
  };
  const mk = (over: Partial<typeof base> & { name: string; inputSchema?: unknown }) =>
    defineTool({ ...base, ...over } as never) as ToolDefinition;

  it("flags names, descriptions, rest, destructive tiers and schemas", () => {
    const problems = registryViolations([
      mk({ name: "BadName" }),
      mk({ name: "dup" }),
      mk({ name: "dup" }),
      mk({ name: "long_desc", description: "x".repeat(401) }),
      mk({ name: "no_rest", rest: [] }),
      mk({ name: "colon_path", rest: [{ method: "GET", path: "/api/tournaments/:id" }] }),
      mk({ name: "delete_it", rest: [{ method: "DELETE", path: "/api/tournaments/{id}" }] }),
      mk({ name: "union_input", inputSchema: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]) }),
      mk({ name: "date_input", inputSchema: { when: z.date() } }),
    ]);
    const joined = problems.join("\n");
    expect(joined).toContain("BadName: name is not snake_case");
    expect(joined).toContain("dup: duplicate name");
    expect(joined).toContain("long_desc: description 401");
    expect(joined).toContain("no_rest: rest[] is empty");
    expect(joined).toContain("colon_path: rest path");
    expect(joined).toContain("delete_it: wraps a destructive route but tier is write");
    expect(joined).toContain("union_input: inputSchema must be a raw shape or z.object");
    expect(joined).toContain("date_input: z.toJSONSchema failed");
  });

  it("enforces readOnlyHint ⇔ every rest[] call is a GET", () => {
    const POST_ROUND = { method: "POST", path: "/api/tournaments/{id}/rounds" } as RestRef;
    const GET_T = { method: "GET", path: "/api/tournaments/{id}" } as RestRef;
    const problems = registryViolations([
      mk({ name: "lying_read", rest: [GET_T, POST_ROUND], annotations: { readOnlyHint: true } }),
      mk({ name: "unmarked_read", rest: [GET_T], annotations: { readOnlyHint: false } }),
      mk({ name: "no_annotations_read", rest: [GET_T], annotations: undefined }),
      mk({ name: "honest_write", rest: [GET_T, POST_ROUND], annotations: { readOnlyHint: false } }),
      mk({ name: "honest_read", rest: [GET_T], annotations: { readOnlyHint: true } }),
    ]).join("\n");
    expect(problems).toContain("lying_read: readOnlyHint is true but rest[] has a non-GET call");
    expect(problems).toContain("unmarked_read: every rest[] call is a GET but readOnlyHint is not true");
    expect(problems).toContain("no_annotations_read: every rest[] call is a GET but readOnlyHint is not true");
    expect(problems).not.toContain("honest_write");
    expect(problems).not.toContain("honest_read");
  });

  it("skips the readOnlyHint rule for REST-exempt tools (empty rest[])", () => {
    const exempt = [...REST_EXEMPT_TOOLS][0];
    expect(
      registryViolations([mk({ name: exempt, rest: [], annotations: { readOnlyHint: false } })]).join("\n"),
    ).not.toContain("readOnlyHint");
  });

  it("flags profile caps", () => {
    const many = Array.from({ length: PROFILE_CAPS.lean + 1 }, (_, i) =>
      mk({ name: `t_${i}`, profile: "lean" } as never),
    );
    expect(registryViolations(many).join("\n")).toContain(`profile lean: ${PROFILE_CAPS.lean + 1} tools`);
  });

  it("accepts refined z.object input schemas", () => {
    const refined = mk({
      name: "refined",
      inputSchema: z.object({ a: z.string().optional(), b: z.string().optional() }).refine((v) => v.a || v.b),
    });
    expect(toolInputObject(refined)).not.toBeNull();
    expect(registryViolations([refined])).toEqual([]);
  });
});

describe("profiles", () => {
  it("nests lean ⊂ core ⊂ full within the caps", () => {
    const lean = selectTools("lean");
    const core = selectTools("core");
    const full = selectTools("full");
    expect(full).toHaveLength(ALL_TOOLS.length);
    for (const t of lean) expect(core).toContain(t);
    for (const t of core) expect(full).toContain(t);
    expect(lean.length).toBeLessThanOrEqual(PROFILE_CAPS.lean);
    expect(core.length).toBeLessThanOrEqual(PROFILE_CAPS.core);
  });

  it("includes the public tools and whoami in lean", () => {
    const names = selectTools("lean").map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["search_players", "get_public_standings", "whoami"]));
    expect(names).not.toContain("get_my_profile");
  });
});

describe("profileFromRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefers ?profile=, then MCP_TOOL_PROFILE, then core", () => {
    vi.stubEnv("MCP_TOOL_PROFILE", "full");
    expect(profileFromRequest(new Request("http://x/api/mcp?profile=lean"))).toBe("lean");
    expect(profileFromRequest(new Request("http://x/api/mcp?profile=LEAN"))).toBe("lean");
    expect(profileFromRequest(new Request("http://x/api/mcp?profile=bogus"))).toBe("full");
    expect(profileFromRequest(new Request("http://x/api/mcp"))).toBe("full");
    vi.stubEnv("MCP_TOOL_PROFILE", "nonsense");
    expect(profileFromRequest(new Request("http://x/api/mcp"))).toBe("core");
    vi.stubEnv("MCP_TOOL_PROFILE", "");
    expect(profileFromRequest({ url: "/api/mcp?profile=full" })).toBe("full");
    expect(profileFromRequest({ url: "/api/mcp" })).toBe("core");
  });
});

import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { addCollaboratorSchema, updateCollaboratorSchema } from "@/lib/validations/collaborator";
import { manualCheckInSchema } from "@/lib/validations/check-in";
import { disputeListQuerySchema, disputeResolutionSchema } from "@/lib/validations/dispute";
import { bulkRegistrationActionSchema, registrationApprovalSchema } from "@/lib/validations/registration";
import { resultSubmissionApprovalSchema } from "@/lib/validations/result-submission";
import { tools } from "../../tools/operations";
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

const T = "/api/tournaments/t1";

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
    name: "list_registrations",
    args: { tournamentId: "t1", status: "PENDING" },
    method: "GET",
    path: `${T}/registrations`,
    query: { status: "PENDING" },
  },
  {
    name: "review_registration",
    args: { tournamentId: "t1", registrationId: "r1", status: "REJECTED", rejectionNote: "full" },
    method: "PATCH",
    path: `${T}/registrations/r1`,
    body: { status: "REJECTED", rejectionNote: "full" },
  },
  {
    name: "review_registrations_bulk",
    args: { tournamentId: "t1", ids: ["r1", "r2"], status: "APPROVED" },
    method: "POST",
    path: `${T}/registrations/bulk`,
    body: { ids: ["r1", "r2"], status: "APPROVED" },
  },
  { name: "list_check_ins", args: { tournamentId: "t1" }, method: "GET", path: `${T}/check-ins` },
  {
    name: "check_in_player",
    args: { tournamentId: "t1", playerId: "p1" },
    method: "POST",
    path: `${T}/check-ins/manual`,
    body: { playerId: "p1" },
  },
  { name: "mark_absent_players", args: { tournamentId: "t1" }, method: "POST", path: `${T}/check-ins/mark-absent` },
  {
    name: "list_result_submissions",
    args: { tournamentId: "t1", roundNumber: 3 },
    method: "GET",
    path: `${T}/result-submissions`,
    query: { roundNumber: 3 },
  },
  {
    name: "review_result_submission",
    args: { tournamentId: "t1", submissionId: "rs1", action: "OVERRIDE", result: "DRAW" },
    method: "PATCH",
    path: `${T}/result-submissions/rs1`,
    body: { action: "OVERRIDE", result: "DRAW" },
  },
  {
    name: "list_disputes",
    args: { tournamentId: "t1", status: "RESOLVED" },
    method: "GET",
    path: `${T}/disputes`,
    query: { status: "RESOLVED" },
  },
  {
    name: "resolve_dispute",
    args: { tournamentId: "t1", disputeId: "d1", status: "RESOLVED", resolution: "Scoresheet checked", finalResult: "WHITE_WIN" },
    method: "PATCH",
    path: `${T}/disputes/d1`,
    body: { status: "RESOLVED", resolution: "Scoresheet checked", finalResult: "WHITE_WIN" },
  },
  { name: "create_invite_token", args: { tournamentId: "t1" }, method: "POST", path: `${T}/invite-token` },
  { name: "revoke_invite_token", args: { tournamentId: "t1" }, method: "DELETE", path: `${T}/invite-token` },
  { name: "list_collaborators", args: { tournamentId: "t1" }, method: "GET", path: `${T}/collaborators` },
  {
    name: "add_collaborator",
    args: { tournamentId: "t1", userId: "u2", permission: "OPERATIONS" },
    method: "POST",
    path: `${T}/collaborators`,
    body: { userId: "u2", permission: "OPERATIONS" },
  },
  {
    name: "update_collaborator",
    args: { tournamentId: "t1", collaboratorId: "c1", permission: "FULL" },
    method: "PUT",
    path: `${T}/collaborators/c1`,
    body: { permission: "FULL" },
  },
  {
    name: "remove_collaborator",
    args: { tournamentId: "t1", collaboratorId: "c1" },
    method: "DELETE",
    path: `${T}/collaborators/c1`,
  },
  {
    name: "search_users",
    args: { q: "Schmidt", limit: 20, offset: 40, excludeIds: ["u2", "u3"] },
    method: "GET",
    path: "/api/users/search",
    query: { q: "Schmidt", limit: 20, offset: 40, excludeIds: "u2,u3" },
  },
];

describe("operations tool definitions", () => {
  it("exposes exactly the 17 B3 operations tools, all group operations / profile core", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(CASES.map((c) => c.name).sort());
    expect(tools).toHaveLength(17);
    for (const t of tools) {
      expect(t.group).toBe("operations");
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

  it("has no destructive tools (collaborator removal and invite rotation are write)", () => {
    for (const t of tools) {
      expect(t.tier === "read" || t.tier === "write").toBe(true);
      expect(t.annotations?.destructiveHint).toBeUndefined();
      expect(t.annotations?.readOnlyHint === true).toBe(t.rest.every((r) => r.method === "GET"));
      expect(t.tier === "read").toBe(t.rest.every((r) => r.method === "GET"));
    }
  });

  it("reuses the REST Zod schemas (shape-extended with path params)", () => {
    const shapeOf = (name: string) => (tool(name).inputSchema as unknown as { shape: Record<string, unknown> }).shape;
    for (const [name, schema] of [
      ["review_registration", registrationApprovalSchema],
      ["review_registrations_bulk", bulkRegistrationActionSchema],
      ["check_in_player", manualCheckInSchema],
      ["review_result_submission", resultSubmissionApprovalSchema],
      ["list_disputes", disputeListQuerySchema],
      ["resolve_dispute", disputeResolutionSchema],
      ["add_collaborator", addCollaboratorSchema],
      ["update_collaborator", updateCollaboratorSchema],
    ] as const) {
      for (const [key, field] of Object.entries(schema.shape)) expect(shapeOf(name)[key], `${name}.${key}`).toBe(field);
    }
  });

  it("validates inputs before REST", () => {
    const parse = (name: string, args: Record<string, unknown>) => () => toolInputObject(tool(name))!.parse(args);
    expect(parse("search_users", { q: "a" })).toThrow();
    expect(parse("search_users", { q: "ab", limit: 51 })).toThrow();
    expect(parse("list_disputes", { tournamentId: "t1", status: "OPEN" })).toThrow();
    expect(parse("review_registrations_bulk", { tournamentId: "t1", ids: [], status: "APPROVED" })).toThrow();
    expect(parse("add_collaborator", { tournamentId: "t1", userId: "u", permission: "OWNER" })).toThrow();
  });
});

describe("operations tool tier gating", () => {
  it.each(tools.map((t) => [t.name, t.tier] as const))("%s (%s)", (name, tier) => {
    const [below, at] = TIER_FIXTURES[tier]!;
    expect(requireToolAccess({ auth: TOKENS[below] }, tool(name))).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS[at] }, tool(name))).toBeNull();
  });
});

describe("operations tool REST mapping", () => {
  it.each(CASES.map((c) => [c.name, c] as const))("%s", async (_name, c) => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`${c.method} ${c.path}`]: json({ ok: true, echo: c.name }) },
    });
    const r = await runParsed(tool(c.name), c.args, ctx);
    expect(r.isError).toBeUndefined();
    expect(resultJson(r)).toEqual({ ok: true, echo: c.name });
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({ method: c.method, path: c.path, auth: TOKENS.arbiterWrite });
    expect(ctx.calls[0].query).toEqual(c.query);
    expect(ctx.calls[0].body).toEqual(c.body);
  });

  it("omits optional query filters", async () => {
    for (const [name, path] of [
      ["list_registrations", `${T}/registrations`],
      ["list_result_submissions", `${T}/result-submissions`],
      ["list_disputes", `${T}/disputes`],
    ] as const) {
      const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${path}`]: json([]) } });
      await runParsed(tool(name), { tournamentId: "t1" }, ctx);
      expect(ctx.calls[0].query, name).toEqual({});
    }
    const ctx = makeCtx({ auth: "arbiterRead", responses: { "GET /api/users/search": json({ entries: [], total: 0 }) } });
    await runParsed(tool("search_users"), { q: "Mu", excludeIds: [] }, ctx);
    expect(ctx.calls[0].query).toEqual({ q: "Mu" });
  });

  it.each(CASES.map((c) => [c.name, c] as const))("%s passes a REST 4xx through as isError", async (_name, c) => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`${c.method} ${c.path}`]: json({ error: "Forbidden" }, 403) },
    });
    const r = await runParsed(tool(c.name), c.args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 403, error: "Forbidden" });
  });

  it("maps a thrown ApiCallError to an error result", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite" });
    ctx.callApi = async () => {
      throw new ApiCallError(499, "Request aborted", undefined, "aborted");
    };
    const r = await runParsed(tool("list_collaborators"), { tournamentId: "t1" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 499, code: "aborted" });
  });
});

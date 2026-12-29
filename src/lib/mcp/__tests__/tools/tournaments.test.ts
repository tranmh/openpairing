import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { importUrlSchema } from "@/lib/validations/import-url";
import { tournamentDefaults, tournamentFormSchema } from "@/lib/validations/tournament";
import { findRoute, samplePathFor } from "../../api-catalog";
import { requireToolAccess } from "../../context";
import { assertRegistryInvariants, toolInputJsonSchema } from "../../registry";
import { COMMON_TOURNAMENT_FIELDS, formValuesFromRecord, tools } from "../../tools/tournaments";
import { TOKENS, empty, inputObjectSchema, json, makeCtx, resultJson, resultText, run, toolByName, type TokenName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const T1 = "/api/tournaments/t1";

const NAMES = [
  "list_tournaments",
  "get_tournament",
  "create_tournament",
  "update_tournament",
  "set_tournament_status",
  "convert_tournament_type",
  "auto_assign_groups",
  "delete_tournament",
  "copy_tournament",
  "split_tournament",
  "reset_tournament",
  "import_tournament_backup",
  "import_tournament_from_url",
  "import_tournament_file",
  "update_tournament_from_swt",
  "get_tournament_checklist",
  "get_impact_summary",
  "get_opponent_history",
  "get_audit_log",
  "attach_tournament_to_event",
  "issue_walkin_slips",
];

/** Token just below and at each tier. */
const LADDER: Record<string, { below: TokenName; at: TokenName }> = {
  read: { below: "player", at: "arbiterRead" },
  write: { below: "arbiterRead", at: "arbiterWrite" },
  destructive: { below: "arbiterWrite", at: "arbiterDestructive" },
};

describe("tournament tool definitions", () => {
  it("exposes exactly the 21 B3 tools, all group tournaments / profile lean", () => {
    expect(tools.map((t) => t.name).sort()).toEqual([...NAMES].sort());
    for (const t of tools) {
      expect(t.group).toBe("tournaments");
      expect(t.profile).toBe("lean");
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
        expect(entry!.curated, `${t.name}: ${r.method} ${r.path}`).toContain(t.name);
        if (entry!.destructive) expect(t.tier).toBe("destructive");
      }
    }
  });

  it("marks GET-only tools readOnly and destructive tools destructiveHint", () => {
    for (const t of tools) {
      const getOnly = t.rest.every((r) => r.method === "GET");
      expect(t.annotations?.readOnlyHint, t.name).toBe(getOnly);
      expect(t.annotations?.destructiveHint === true, t.name).toBe(t.tier === "destructive");
    }
  });

  it("reuses the REST Zod schemas", () => {
    expect(tool("import_tournament_from_url").inputSchema).toBe(importUrlSchema);
    const create = tool("create_tournament").inputSchema as Record<string, unknown>;
    expect(create.type).toBe(tournamentFormSchema.shape.type);
  });

  it("keeps create/update schemas small (common fields + extra)", () => {
    const create = toolInputJsonSchema(tool("create_tournament")) as { properties: object; required: string[] };
    expect(Object.keys(create.properties)).toHaveLength(COMMON_TOURNAMENT_FIELDS.length + 1);
    expect(create.required.sort()).toEqual(["name", "type"]);
    const update = toolInputJsonSchema(tool("update_tournament")) as { properties: object; required: string[] };
    expect(update.required).toEqual(["tournamentId"]);
    expect(Object.keys(update.properties)).toEqual(expect.arrayContaining(["breakGlass", "extra"]));
  });

  it.each(NAMES)("%s: tier gate rejects the token just below and admits the tier", (name) => {
    const t = tool(name);
    const rung = LADDER[t.tier];
    expect(rung, `${name} tier ${t.tier}`).toBeDefined();
    expect(requireToolAccess({ auth: TOKENS[rung.below] }, t)?.structuredContent).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(requireToolAccess({ auth: TOKENS[rung.at] }, t)).toBeNull();
    expect(requireToolAccess({ auth: null }, t)?.structuredContent).toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

describe("single-call tools: exact REST request", () => {
  const cases: Array<{
    name: string;
    args: Record<string, unknown>;
    method: string;
    path: string;
    query?: unknown;
    body?: unknown;
  }> = [
    {
      name: "list_tournaments",
      args: { scope: "all", page: 2, pageSize: 10, q: "open" },
      method: "GET",
      path: "/api/tournaments",
      query: { scope: "all", page: 2, pageSize: 10, q: "open" },
    },
    { name: "get_tournament", args: { tournamentId: "t1" }, method: "GET", path: T1 },
    {
      name: "set_tournament_status",
      args: { tournamentId: "t1", status: "COMPLETED" },
      method: "PUT",
      path: T1,
      body: { action: "setStatus", status: "COMPLETED" },
    },
    {
      name: "convert_tournament_type",
      args: { tournamentId: "t1", applyRecommendedTiebreaks: true },
      method: "PUT",
      path: T1,
      body: { action: "convertType", applyRecommendedTiebreaks: true },
    },
    {
      name: "convert_tournament_type",
      args: { tournamentId: "t1", targetType: "KNOCKOUT" },
      method: "PUT",
      path: T1,
      body: { action: "convertType", targetType: "KNOCKOUT" },
    },
    // After rounds were played (docs/plans/arbiter-flexibility.md, Phase 3).
    {
      name: "convert_tournament_type",
      args: { tournamentId: "t1", targetType: "SWISS", totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] },
      method: "PUT",
      path: T1,
      body: { action: "convertType", targetType: "SWISS", totalRounds: 5, acknowledge: ["CONVERT_AFTER_ROUNDS"] },
    },
    {
      name: "convert_tournament_type",
      args: { tournamentId: "t1", targetType: "KNOCKOUT", cutSize: 8, acknowledge: ["CONVERT_AFTER_ROUNDS"] },
      method: "PUT",
      path: T1,
      body: { action: "convertType", targetType: "KNOCKOUT", cutSize: 8, acknowledge: ["CONVERT_AFTER_ROUNDS"] },
    },
    {
      name: "auto_assign_groups",
      args: { tournamentId: "t1" },
      method: "PUT",
      path: T1,
      body: { action: "autoAssignGroups" },
    },
    {
      name: "delete_tournament",
      args: { tournamentId: "t1", confirmSlug: "my-open" },
      method: "DELETE",
      path: T1,
      query: { confirmSlug: "my-open" },
    },
    { name: "copy_tournament", args: { tournamentId: "t1" }, method: "POST", path: `${T1}/copy` },
    {
      name: "copy_tournament",
      args: { tournamentId: "t1", test: true, withRounds: true },
      method: "POST",
      path: `${T1}/copy`,
      body: { test: true, withRounds: true },
    },
    {
      name: "split_tournament",
      args: { tournamentId: "t1", splitBy: "category" },
      method: "POST",
      path: `${T1}/split`,
      body: { splitBy: "category" },
    },
    {
      name: "reset_tournament",
      args: { tournamentId: "t1", confirmSlug: "my-open" },
      method: "POST",
      path: `${T1}/reset`,
      body: { confirmSlug: "my-open" },
    },
    {
      name: "import_tournament_from_url",
      args: { url: "https://chess-results.com/x.trf", ratedFide: false, ratedNational: true },
      method: "POST",
      path: "/api/tournaments/import-url",
      body: { url: "https://chess-results.com/x.trf", ratedFide: false, ratedNational: true },
    },
    { name: "get_tournament_checklist", args: { tournamentId: "t1" }, method: "GET", path: `${T1}/checklist` },
    { name: "get_impact_summary", args: { tournamentId: "t1" }, method: "GET", path: `${T1}/impact-summary` },
    {
      name: "get_opponent_history",
      args: { tournamentId: "t1", excludeRound: 3 },
      method: "GET",
      path: `${T1}/opponent-history`,
      query: { excludeRound: 3 },
    },
    {
      name: "get_audit_log",
      args: {
        tournamentId: "t1",
        severity: ["NOTICE", "CRITICAL"],
        actorKind: ["USER"],
        entityType: "round",
        from: "2026-01-01T00:00:00Z",
        cursor: "c1",
        limit: 50,
      },
      method: "GET",
      path: `${T1}/audit`,
      query: {
        severity: "NOTICE,CRITICAL",
        actorKind: "USER",
        entityType: "round",
        from: "2026-01-01T00:00:00Z",
        cursor: "c1",
        limit: 50,
      },
    },
    {
      name: "attach_tournament_to_event",
      args: { tournamentId: "t1", eventId: null },
      method: "PUT",
      path: `${T1}/event`,
      body: { eventId: null },
    },
    { name: "issue_walkin_slips", args: { tournamentId: "t1" }, method: "POST", path: `${T1}/walkin-slips` },
  ];

  it.each(cases)("$name → $method $path", async ({ name, args, method, path, query, body }) => {
    const ctx = makeCtx({ auth: "arbiterDestructive", responses: { [`${method} ${path}`]: json({ ok: 1 }) } });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    const call = ctx.calls[0];
    expect(call.method).toBe(method);
    expect(call.path).toBe(path);
    if (query === undefined) expect(call.query === undefined || Object.keys(call.query).length === 0).toBe(true);
    else expect(call.query).toEqual(query);
    expect(call.body).toEqual(body);
    expect(call.auth).toBe(TOKENS.arbiterDestructive);
  });

  it.each(cases)("$name passes a REST 4xx through as isError", async ({ name, args, method, path }) => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`${method} ${path}`]: json({ error: "Nope", details: [{ path: ["x"] }] }, 400) },
    });
    const r = await run(tool(name), args, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Nope" });
  });

  it("convert_tournament_type rejects a targetType outside the seven tournament types", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite" });
    await expect(
      run(tool("convert_tournament_type"), { tournamentId: "t1", targetType: "SCHEVENINGEN" }, ctx),
    ).rejects.toThrow();
    expect(ctx.calls).toHaveLength(0);
  });

  it("convert_tournament_type reuses the form's type enum for targetType", () => {
    const shape = tool("convert_tournament_type").inputSchema as Record<string, { unwrap?: () => unknown }>;
    expect(shape.targetType.unwrap?.()).toBe(tournamentFormSchema.shape.type);
  });

  it("percent-encodes the tournament id", async () => {
    const ctx = makeCtx({ auth: "arbiterRead" });
    await run(tool("get_tournament_checklist"), { tournamentId: "a/b c" }, ctx);
    expect(ctx.calls[0].path).toBe("/api/tournaments/a%2Fb%20c/checklist");
  });

  it("list_tournaments sends only the query schema's defaults when no params are given", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { "GET /api/tournaments": json({ tournaments: [] }) } });
    await run(tool("list_tournaments"), {}, ctx);
    // Same values REST would default to; `q` stays absent.
    expect(ctx.calls[0].query).toEqual({ scope: "mine", page: 1, pageSize: 24 });
  });
});

describe("get_tournament trimming", () => {
  const full = {
    id: "t1",
    name: "Open",
    type: "SWISS",
    status: "IN_PROGRESS",
    registrationToken: "secret",
    players: [{ id: "p1", active: true }, { id: "p2", active: false }],
    teams: [],
    roundsList: [{ roundNumber: 1, status: "COMPLETED", id: "r1" }],
    tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ", priority: 1 }],
    createdBy: { name: "Arb", email: "a@x" },
  };

  it("returns the compact form by default", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T1}`]: json(full) } });
    const out = resultJson(await run(tool("get_tournament"), { tournamentId: "t1" }, ctx)) as Record<string, unknown>;
    expect(out).toMatchObject({
      id: "t1",
      playerCount: 2,
      activePlayerCount: 1,
      teamCount: 0,
      roundsList: [{ roundNumber: 1, status: "COMPLETED" }],
      tiebreaks: ["BUCHHOLZ"],
      createdBy: "Arb",
    });
    expect(out).not.toHaveProperty("players");
    expect(out).not.toHaveProperty("registrationToken");
  });

  it("verbose returns the raw body", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T1}`]: json(full) } });
    const out = resultJson(await run(tool("get_tournament"), { tournamentId: "t1", verbose: true }, ctx));
    expect(out).toEqual(full);
  });
});

describe("create_tournament", () => {
  it("merges the args (and extra) over tournamentDefaults", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments": json({ id: "new", name: "KO Cup", players: [] }, 201) },
    });
    const r = await run(
      tool("create_tournament"),
      { name: "KO Cup", type: "KNOCKOUT", rounds: 5, extra: { koTiebreakPolicy: "MANUAL", rounds: 99 } },
      ctx,
    );
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: "/api/tournaments" });
    expect(ctx.calls[0].body).toEqual({
      ...tournamentDefaults,
      koTiebreakPolicy: "MANUAL",
      name: "KO Cup",
      type: "KNOCKOUT",
      rounds: 5,
    });
    expect(ctx.calls[0].body).not.toHaveProperty("extra");
    // The merged body passes the REST schema.
    expect(tournamentFormSchema.safeParse(ctx.calls[0].body).success).toBe(true);
    expect(resultJson(r)).toEqual({ id: "new", name: "KO Cup", playerCount: 0, activePlayerCount: 0 });
  });

  it("lets extra override a form default the caller did not pass as a top-level field", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { "POST /api/tournaments": json({ id: "new" }, 201) } });
    await run(tool("create_tournament"), { name: "Draft Open", type: "SWISS", extra: { visibility: "DRAFT" } }, ctx);
    expect(ctx.calls[0].body).toMatchObject({ visibility: "DRAFT", name: "Draft Open", type: "SWISS" });
  });

  it("applies the form defaults for omitted keys", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { "POST /api/tournaments": json({ id: "new" }, 201) } });
    await run(tool("create_tournament"), { name: "X", type: "SWISS" }, ctx);
    expect(ctx.calls[0].body).toEqual({ ...tournamentDefaults, name: "X", type: "SWISS" });
  });

  it("passes a 400 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments": json({ error: "validationFailed", details: [] }, 400) },
    });
    const r = await run(tool("create_tournament"), { name: "X", type: "SWISS" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "validationFailed" });
  });
});

describe("update_tournament", () => {
  it("PUTs only the given fields, no read-modify-write (F-B11)", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PUT ${T1}`]: json({ id: "t1", rounds: 9 }) } });
    const r = await run(
      tool("update_tournament"),
      { tournamentId: "t1", rounds: 9, breakGlass: true, extra: { autoBackup: false } },
      ctx,
    );
    expect(ctx.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`PUT ${T1}`]);
    expect(ctx.calls[0].body).toEqual({ rounds: 9, autoBackup: false, breakGlass: true });
    expect(resultJson(r)).toEqual({ id: "t1", rounds: 9 });
  });

  it("sends no visibility when only other fields change (a DRAFT stays DRAFT)", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PUT ${T1}`]: json({ id: "t1" }) } });
    await run(tool("update_tournament"), { tournamentId: "t1", rounds: 9 }, ctx);
    expect(ctx.calls[0].body).toEqual({ rounds: 9 });
  });

  it("parses { tournamentId, rounds } to exactly those keys", () => {
    const parsed = inputObjectSchema(tool("update_tournament")).parse({ tournamentId: "t1", rounds: 9 });
    expect(parsed).toEqual({ tournamentId: "t1", rounds: 9 });
  });

  it("does not send breakGlass unless asked", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`PUT ${T1}`]: json({}) } });
    await run(tool("update_tournament"), { tournamentId: "t1", name: "Renamed" }, ctx);
    expect(ctx.calls[0].body).toEqual({ name: "Renamed" });
  });

  it("passes a validation 400 and a FIDE-mode 409 from the PUT through", async () => {
    const bad = makeCtx({
      auth: "arbiterWrite",
      responses: { [`PUT ${T1}`]: json({ error: "validationFailed", details: [] }, 400) },
    });
    const r400 = await run(tool("update_tournament"), { tournamentId: "t1", clubProtection: false }, bad);
    expect(r400.structuredContent).toMatchObject({ status: 400, error: "validationFailed" });
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { [`PUT ${T1}`]: json({ error: "locked", code: "FIDE_MODE_LOCKED" }, 409) },
    });
    const r = await run(tool("update_tournament"), { tournamentId: "t1", pairingAlgorithm: "BURSTEIN" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 409, code: "FIDE_MODE_LOCKED" });
  });
});

describe("formValuesFromRecord", () => {
  it("keeps only schema keys and drops nulls the field rejects", () => {
    const out = formValuesFromRecord(
      { name: "X", remarks: null, eventId: null, chess960Sp: null, extraneous: 1 },
      tournamentFormSchema.shape,
    );
    expect(out).toEqual({ name: "X", eventId: null, chess960Sp: null });
    expect(formValuesFromRecord(null, tournamentFormSchema.shape)).toEqual({});
  });
});

describe("import_tournament_backup", () => {
  it("POSTs the backup payload unchanged", async () => {
    const backup = {
      version: "1",
      exportedAt: "2026-01-01",
      tournament: { name: "B", type: "SWISS", status: "SETUP" },
      players: [],
    };
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { "POST /api/tournaments/import": json({ id: "n" }, 201) } });
    const r = await run(tool("import_tournament_backup"), { backup }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: "/api/tournaments/import", body: backup });
    expect(resultJson(r)).toEqual({ id: "n" });
  });

  it("passes the REST invalidBackupFormat 400 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments/import": json({ error: "invalidBackupFormat", details: {} }, 400) },
    });
    const r = await run(tool("import_tournament_backup"), { backup: { version: "1" } }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "invalidBackupFormat" });
  });
});

describe("update_tournament_from_swt", () => {
  it("posts the file to the tournament's swt-import with preview and the acknowledgements", async () => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { "POST /api/tournaments/t1/swt-import": json({ preview: true, unchanged: false }) },
    });
    const r = await run(
      tool("update_tournament_from_swt"),
      { tournamentId: "t1", contentBase64: "AAEC/w==", preview: true, acknowledge: ["SWT_OVERWRITE", "SWT_OVERWRITE_FILE_BEHIND"] },
      ctx,
    );
    expect(r.isError).toBeUndefined();
    expect(ctx.calls[0]).toMatchObject({
      method: "POST",
      path: "/api/tournaments/t1/swt-import",
      query: { preview: "1", ack: "SWT_OVERWRITE,SWT_OVERWRITE_FILE_BEHIND" },
      files: [{ field: "file", filename: "tournament.swt", contentType: "application/octet-stream", base64: "AAEC/w==" }],
    });
  });
});

describe("import_tournament_file", () => {
  it("uploads TRF text as multipart to trf-import", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments/trf-import": json({ id: "n", publicSlug: "s", warnings: [] }, 201) },
    });
    const r = await run(
      tool("import_tournament_file"),
      { format: "trf", content: "012 Open\n", ratedFide: true, typeOverride: "ROUND_ROBIN" },
      ctx,
    );
    expect(r.isError).toBeUndefined();
    expect(ctx.calls[0]).toMatchObject({
      method: "POST",
      path: "/api/tournaments/trf-import",
      body: { ratedFide: "true", ratedNational: "false", typeOverride: "ROUND_ROBIN" },
      files: [
        {
          field: "file",
          filename: "tournament.trf",
          contentType: "text/plain",
          base64: Buffer.from("012 Open\n").toString("base64"),
        },
      ],
    });
  });

  it("uploads base64 SWI to swi-import with the given filename", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { "POST /api/tournaments/swi-import": json({ id: "n" }, 201) } });
    await run(
      tool("import_tournament_file"),
      { format: "swi", contentBase64: "PHg+", filename: "open.swi", fallbackName: "Open" },
      ctx,
    );
    expect(ctx.calls[0]).toMatchObject({
      path: "/api/tournaments/swi-import",
      body: { ratedFide: "false", ratedNational: "false", fallbackName: "Open" },
      files: [{ field: "file", filename: "open.swi", contentType: "application/xml", base64: "PHg+" }],
    });
  });

  it("uploads a base64 SwissChess .SWT as binary multipart to swt-import", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments/swt-import": json({ id: "n", publicSlug: "s", warnings: [] }, 201) },
    });
    const r = await run(
      tool("import_tournament_file"),
      { format: "swt", contentBase64: "AAEC/w==", typeOverride: "ROUND_ROBIN" },
      ctx,
    );
    expect(r.isError).toBeUndefined();
    expect(ctx.calls).toHaveLength(1);
    expect(ctx.calls[0]).toMatchObject({
      method: "POST",
      path: "/api/tournaments/swt-import",
      body: { ratedFide: "false", ratedNational: "false", typeOverride: "ROUND_ROBIN" },
      files: [
        { field: "file", filename: "tournament.swt", contentType: "application/octet-stream", base64: "AAEC/w==" },
      ],
    });
  });

  it("refuses a .SWT sent as text content (UTF-8 would corrupt the binary)", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite" });
    const r = await run(tool("import_tournament_file"), { format: "swt", content: "\u0000\u0001" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ code: "invalidArguments" });
    expect(resultText(r)).toContain("contentBase64");
    expect(ctx.calls).toHaveLength(0);
  });

  it("requires exactly one of content / contentBase64", async () => {
    for (const args of [{ format: "trf" }, { format: "trf", content: "a", contentBase64: "YQ==" }]) {
      const ctx = makeCtx({ auth: "arbiterWrite" });
      const r = await run(tool("import_tournament_file"), args, ctx);
      expect(r.isError).toBe(true);
      expect(ctx.calls).toHaveLength(0);
    }
  });

  it("passes a parser 400 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: { "POST /api/tournaments/trf-import": json({ error: "Team TRF rejected", code: "TEAM_TOURNAMENT" }, 400) },
    });
    const r = await run(tool("import_tournament_file"), { format: "trf", content: "x" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 400, code: "TEAM_TOURNAMENT" });
  });
});

describe("empty responses", () => {
  it("map to ok", async () => {
    const ctx = makeCtx({ auth: "arbiterWrite", responses: { [`POST ${T1}/copy`]: empty(204) } });
    expect(resultJson(await run(tool("copy_tournament"), { tournamentId: "t1" }, ctx))).toEqual({ ok: true, status: 204 });
  });
});

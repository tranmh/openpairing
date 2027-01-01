import { describe, it, expect, vi } from "vitest";
import { z } from "zod";

vi.mock("@/lib/db", () => ({ db: {} }));

import { backupSchema } from "@/lib/validations/backup";
import { REPORT_TYPES } from "@/lib/reports/format";
import { tools, EXCEL_REPORT_TYPES, restUrl, summarizeBackup } from "../../tools/exports";
import { requireToolAccess, tierFailure } from "../../context";
import { assertRegistryInvariants } from "../../registry";
import { findRoute } from "../../api-catalog";
import { ApiCallError } from "../../api-client";
import { MCP_MAX_FILE_BYTES } from "../../result";
import { TOKENS, binary, json, makeCtx, resultJson, resultText, run, text, toolByName } from "../helpers";

const tool = (name: string) => toolByName(tools, name);
const T = "/api/tournaments/t1";

describe("exports tool definitions", () => {
  it("exposes the 12 export/backup tools", () => {
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "create_backup",
        "delete_backup",
        "export_backup",
        "export_dwz_xml",
        "export_excel",
        "export_rating_report",
        "export_swt",
        "export_trf",
        "get_backup",
        "list_backups",
        "restore_backup",
        "restore_from_payload",
      ].sort(),
    );
    for (const t of tools) expect(t.group).toBe("exports");
  });

  it("satisfies the registry invariants", () => {
    expect(() => assertRegistryInvariants(tools)).not.toThrow();
  });

  it("maps every rest[] entry to a catalogue route that curates the tool", () => {
    for (const t of tools) {
      expect(t.rest.length).toBeGreaterThan(0);
      for (const r of t.rest) {
        const entry = findRoute(r.method, r.path);
        expect(entry, `${t.name} ${r.method} ${r.path}`).toBeDefined();
        expect(entry!.path).toBe(r.path);
        expect(entry!.curated).toContain(t.name);
      }
    }
  });

  it("derives destructive tiers from the catalogue and marks GET tools read-only", () => {
    for (const t of tools) {
      const destructive = t.rest.some((r) => findRoute(r.method, r.path)?.destructive);
      expect(t.tier === "destructive", t.name).toBe(destructive);
      expect(t.annotations?.destructiveHint === true, t.name).toBe(destructive);
      const allGet = t.rest.every((r) => r.method === "GET");
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(allGet);
    }
    expect(tool("restore_backup").tier).toBe("destructive");
    expect(tool("delete_backup").tier).toBe("destructive");
    expect(tool("restore_from_payload").tier).toBe("destructive");
    expect(tool("create_backup").tier).toBe("write");
  });

  it("puts exports and list/create backups in lean, the rest of backup management in full", () => {
    const lean = ["export_trf", "export_dwz_xml", "export_swt", "export_excel", "export_rating_report", "export_backup", "list_backups", "create_backup"];
    for (const t of tools) expect(t.profile, t.name).toBe(lean.includes(t.name) ? "lean" : "full");
  });

  it("only offers report types the Excel route can build", () => {
    const keys = REPORT_TYPES.map((r) => r.key);
    for (const k of EXCEL_REPORT_TYPES) expect(keys).toContain(k);
  });

});

describe("tier gating", () => {
  it("read tools: arbiter READ passes, an unknown role and anonymous do not", () => {
    for (const name of ["export_trf", "export_swt", "export_excel", "export_backup", "list_backups", "get_backup"]) {
      expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool(name)), name).toBeNull();
      expect(tierFailure(TOKENS.player, tool(name).tier)).toBe("FORBIDDEN");
      expect(requireToolAccess({ auth: null }, tool(name))?.structuredContent).toMatchObject({
        code: "UNAUTHENTICATED",
      });
    }
  });

  it("create_backup needs READ_WRITE", () => {
    expect(requireToolAccess({ auth: TOKENS.arbiterRead }, tool("create_backup"))).not.toBeNull();
    expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool("create_backup"))).toBeNull();
  });

  it("destructive tools need allowDestructive", () => {
    for (const name of ["restore_backup", "delete_backup", "restore_from_payload"]) {
      expect(requireToolAccess({ auth: TOKENS.arbiterWrite }, tool(name))?.structuredContent, name).toMatchObject({
        code: "FORBIDDEN",
        required: "destructive",
      });
      expect(requireToolAccess({ auth: TOKENS.arbiterDestructive }, tool(name)), name).toBeNull();
    }
  });
});

describe("text exports", () => {
  it("export_trf GETs with the stageId query and returns text", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/trf`]: text("012 Open\n", "text/plain; charset=utf-8") },
    });
    const r = await run(tool("export_trf"), { tournamentId: "t1", stageId: "s1" }, ctx);
    expect(ctx.calls).toEqual([
      expect.objectContaining({ method: "GET", path: `${T}/export/trf`, query: { stageId: "s1" } }),
    ]);
    expect(ctx.calls[0].body).toBeUndefined();
    expect(resultText(r)).toBe("012 Open\n");
  });

  it("export_trf without stageId sends an empty query and passes a plain-text 400 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/trf`]: text("Stage required", "text/plain", 400) },
    });
    const r = await run(tool("export_trf"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls[0].query).toEqual({});
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Stage required" });
  });

  it("export_dwz_xml returns the XML text", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/dwz`]: text("<xml/>", "application/xml") },
    });
    const r = await run(tool("export_dwz_xml"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: `${T}/export/dwz` });
    expect(resultText(r)).toBe("<xml/>");
  });
});

describe("binary exports", () => {
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  it("export_excel single report → type + round query, embedded file", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/excel`]: binary("UEsDBA==", XLSX, "open-standings-round-3.xlsx") },
    });
    const r = await run(tool("export_excel"), { tournamentId: "t1", type: "standings", round: 3 }, ctx);
    expect(ctx.calls[0]).toMatchObject({
      method: "GET",
      path: `${T}/export/excel`,
      query: { type: "standings", round: 3 },
    });
    expect(r.isError).toBeUndefined();
    expect(r.content[1]).toMatchObject({
      type: "resource",
      resource: { uri: "openpairing://files/open-standings-round-3.xlsx", mimeType: XLSX, blob: "UEsDBA==" },
    });
  });

  it("export_swt GETs with stageId / group and returns the .swt as an embedded binary resource", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/swt`]: binary("U1dU", "application/octet-stream", "open-vorrunde.swt") },
    });
    const r = await run(tool("export_swt"), { tournamentId: "t1", stageId: "s1" }, ctx);
    expect(ctx.calls).toEqual([
      expect.objectContaining({ method: "GET", path: `${T}/export/swt`, query: { stageId: "s1" } }),
    ]);
    expect(r.isError).toBeUndefined();
    expect(r.content[1]).toMatchObject({
      type: "resource",
      resource: { uri: "openpairing://files/open-vorrunde.swt", mimeType: "application/octet-stream", blob: "U1dU" },
    });
  });

  it("export_swt of all WAM groups is a zip; `group` asks for one group's file", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/swt`]: [binary("UEsDBA==", "application/zip", "wam-swt.zip"), binary("U1dU", "application/octet-stream")] },
    });
    const zip = await run(tool("export_swt"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls[0].query).toEqual({});
    expect(zip.content[1]).toMatchObject({ resource: { uri: "openpairing://files/wam-swt.zip", mimeType: "application/zip" } });
    const one = await run(tool("export_swt"), { tournamentId: "t1", group: "Gruppe 1" }, ctx);
    expect(ctx.calls[1].query).toEqual({ group: "Gruppe 1" });
    // No Content-Disposition → the tool's fallback filename.
    expect(one.content[1]).toMatchObject({ resource: { uri: "openpairing://files/t1.swt" } });
  });

  it("export_swt passes the route's plain-text 400 (knockout) through", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/swt`]: text("Knockout cannot be exported", "text/plain", 400) },
    });
    const r = await run(tool("export_swt"), { tournamentId: "t1" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, error: "Knockout cannot be exported" });
  });

  it("export_excel bulk → bulk=true and reports=type[:round],…", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/export/excel`]: binary("UEsDBA==", XLSX) } });
    const r = await run(
      tool("export_excel"),
      { tournamentId: "t1", reports: [{ type: "pairings", round: 2 }, { type: "crosstable" }] },
      ctx,
    );
    expect(ctx.calls[0].query).toEqual({ bulk: "true", reports: "pairings:2,crosstable" });
    // No Content-Disposition → the tool's fallback filename.
    expect(r.content[1]).toMatchObject({ resource: { uri: "openpairing://files/t1-bulk.xlsx" } });
  });

  it("export_excel input requires type or reports", () => {
    const schema = tool("export_excel").inputSchema as { safeParse: (v: unknown) => { success: boolean } };
    expect(schema.safeParse({ tournamentId: "t1" }).success).toBe(false);
    expect(schema.safeParse({ tournamentId: "t1", type: "name-cards" }).success).toBe(false);
    expect(schema.safeParse({ tournamentId: "t1", type: "it3" }).success).toBe(true);
  });

  it("export_excel bulk: a round-specific entry needs a round (no silent skip)", () => {
    const schema = tool("export_excel").inputSchema as unknown as z.ZodType;
    for (const type of ["pairings", "results", "standings", "standings-2col"]) {
      const res = schema.safeParse({ tournamentId: "t1", reports: [{ type: "starting-rank" }, { type }] });
      expect(res.success, type).toBe(false);
      const issue = res.error!.issues[0];
      expect(issue.path, type).toEqual(["reports", 1, "round"]);
      expect(issue.message, type).toContain(`\`${type}\` needs a \`round\``);
    }
    expect(schema.safeParse({ tournamentId: "t1", reports: [{ type: "standings", round: 2 }, { type: "crosstable" }] }).success).toBe(true);
    // Single mode still defaults the round to the latest completed one.
    expect(schema.safeParse({ tournamentId: "t1", type: "standings" }).success).toBe(true);
  });

  it("export_excel says in its description that bulk round-specific entries need a round", () => {
    expect(tool("export_excel").description).toMatch(/bulk.*round/i);
  });

  it("export_excel says that a report the tournament does not offer is refused (REST's 400 passed through)", () => {
    expect(tool("export_excel").description).toMatch(/not offered/i);
  });

  it("export_excel over the 4 MB cap names the REST URL", async () => {
    const big = "A".repeat(Math.ceil(((MCP_MAX_FILE_BYTES + 10) * 4) / 3));
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/export/excel`]: binary(big, XLSX) } });
    const r = await run(tool("export_excel"), { tournamentId: "t1", type: "crosstable" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ code: "fileTooLarge", restPath: `${T}/export/excel?type=crosstable` });
    expect(resultText(r)).toContain(`GET ${T}/export/excel?type=crosstable`);
  });

  it("restUrl appends the query exactly as sent (arrays repeated, absent keys dropped)", () => {
    expect(restUrl({ path: `${T}/export/trf` })).toBe(`${T}/export/trf`);
    expect(restUrl({ path: `${T}/export/excel`, query: {} })).toBe(`${T}/export/excel`);
    expect(
      restUrl({ path: `${T}/export/excel`, query: { bulk: "true", reports: "pairings:2,crosstable", round: undefined } }),
    ).toBe(`${T}/export/excel?bulk=true&reports=pairings%3A2%2Ccrosstable`);
    expect(restUrl({ path: "/api/x", query: { a: ["1", "2"], b: 3, c: false } })).toBe("/api/x?a=1&a=2&b=3&c=false");
  });

  it("export_excel passes a KO standings 400 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/excel`]: text("Not for knockout", "text/plain", 400) },
    });
    const r = await run(tool("export_excel"), { tournamentId: "t1", type: "standings" }, ctx);
    expect(r.structuredContent).toMatchObject({ status: 400 });
  });

  it("export_rating_report returns an embedded workbook", async () => {
    const ctx = makeCtx({
      auth: "arbiterRead",
      responses: { [`GET ${T}/export/rating-report`]: binary("UEsDBA==", XLSX) },
    });
    const r = await run(tool("export_rating_report"), { tournamentId: "t1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: `${T}/export/rating-report` });
    expect(r.content[1]).toMatchObject({ resource: { uri: "openpairing://files/t1-rating-report.xlsx" } });
  });

  it("maps a dispatcher size-cap error", async () => {
    const ctx = makeCtx({ auth: "arbiterRead" });
    ctx.callApi = async () => {
      throw new ApiCallError(502, "Response too large", undefined, "responseTooLarge");
    };
    const r = await run(tool("export_rating_report"), { tournamentId: "t1" }, ctx);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 502, code: "responseTooLarge" });
  });
});

const BACKUP = {
  version: "1",
  exportedAt: "2026-01-01T00:00:00.000Z",
  tournament: { name: "Open", type: "SWISS", status: "IN_PROGRESS", rounds: 7 },
  players: [{ startingRank: 1 }, { startingRank: 2 }, { startingRank: 3 }],
  teams: [{ startingRank: 1, members: [{}, {}] }],
  rounds: [
    { roundNumber: 1, pairings: [{}, {}] },
    { roundNumber: 2, pairings: [{}] },
  ],
  tiebreakConfigs: [],
};

describe("backups", () => {
  it("export_backup returns the full JSON by default", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/export/backup`]: json(BACKUP) } });
    const r = await run(tool("export_backup"), { tournamentId: "t1" }, ctx);
    expect(resultJson(r)).toEqual(BACKUP);
  });

  it("export_backup summary:true returns counts only", async () => {
    const ctx = makeCtx({ auth: "arbiterRead", responses: { [`GET ${T}/export/backup`]: json(BACKUP) } });
    const r = await run(tool("export_backup"), { tournamentId: "t1", summary: true }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "GET", path: `${T}/export/backup` });
    expect(resultJson(r)).toEqual({
      version: "1",
      exportedAt: "2026-01-01T00:00:00.000Z",
      tournament: { name: "Open", type: "SWISS", status: "IN_PROGRESS", rounds: 7 },
      counts: {
        players: 3,
        teams: 1,
        rounds: 2,
        tiebreakConfigs: 0,
        "rounds.pairings": 3,
        "teams.members": 2,
      },
    });
  });

  it("summarizeBackup tolerates non-objects", () => {
    expect(summarizeBackup(null)).toBeNull();
    expect(summarizeBackup([1])).toEqual([1]);
  });

  it("list_backups / create_backup / get_backup hit the right routes", async () => {
    const ctx = makeCtx({
      auth: "arbiterWrite",
      responses: {
        [`GET ${T}/backups`]: json([{ id: "b1", trigger: "MANUAL" }]),
        [`POST ${T}/backups`]: json({ id: "b2", trigger: "MANUAL" }, 201),
        [`GET ${T}/backups/b%201`]: json(BACKUP),
      },
    });
    expect(resultJson(await run(tool("list_backups"), { tournamentId: "t1" }, ctx))).toEqual([
      { id: "b1", trigger: "MANUAL" },
    ]);
    expect(resultJson(await run(tool("create_backup"), { tournamentId: "t1" }, ctx))).toEqual({
      id: "b2",
      trigger: "MANUAL",
    });
    const g = await run(tool("get_backup"), { tournamentId: "t1", backupId: "b 1", summary: true }, ctx);
    expect((resultJson(g) as { counts: Record<string, number> }).counts.players).toBe(3);
    expect(ctx.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `GET ${T}/backups`,
      `POST ${T}/backups`,
      `GET ${T}/backups/b%201`,
    ]);
    for (const c of ctx.calls) expect(c.body).toBeUndefined();
  });

  it("restore_backup POSTs without a body and passes 404 through", async () => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`POST ${T}/backups/b1`]: json({ error: "Not found" }, 404) },
    });
    const r = await run(tool("restore_backup"), { tournamentId: "t1", backupId: "b1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: `${T}/backups/b1` });
    expect(ctx.calls[0].body).toBeUndefined();
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 404, error: "Not found" });
  });

  it("delete_backup DELETEs the backup", async () => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`DELETE ${T}/backups/b1`]: json({ success: true }) },
    });
    const r = await run(tool("delete_backup"), { tournamentId: "t1", backupId: "b1" }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "DELETE", path: `${T}/backups/b1` });
    expect(resultJson(r)).toEqual({ success: true });
  });

  const VALID_BACKUP = {
    version: "1",
    exportedAt: "2026-01-01T00:00:00.000Z",
    tournament: {
      name: "Open",
      type: "SWISS",
      status: "SETUP",
      timeControlType: "STANDARD",
      rounds: 7,
      ratedFide: false,
      ratedNational: true,
      pointsForBye: 1,
    },
    players: [{ startingRank: 1, name: "A" }],
  };

  it("the valid fixture matches backupSchema", () => {
    expect(backupSchema.safeParse(VALID_BACKUP).success).toBe(true);
  });

  it("restore_from_payload POSTs the backup as the body and passes REST errors through", async () => {
    const ctx = makeCtx({
      auth: "arbiterDestructive",
      responses: { [`POST ${T}/restore`]: [json({ success: true }), json({ error: "Forbidden" }, 403)] },
    });
    const ok = await run(tool("restore_from_payload"), { tournamentId: "t1", backup: VALID_BACKUP }, ctx);
    expect(ctx.calls[0]).toMatchObject({ method: "POST", path: `${T}/restore`, body: VALID_BACKUP });
    expect(resultJson(ok)).toEqual({ success: true });
    const denied = await run(tool("restore_from_payload"), { tournamentId: "t1", backup: VALID_BACKUP }, ctx);
    expect(denied.structuredContent).toMatchObject({ status: 403, error: "Forbidden" });
  });

  it("restore_from_payload refuses a payload that fails backupSchema before calling REST", async () => {
    const ctx = makeCtx({ auth: "arbiterDestructive" });
    const r = await run(tool("restore_from_payload"), { tournamentId: "t1", backup: BACKUP }, ctx);
    expect(ctx.calls).toHaveLength(0);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ status: 400, code: "invalidBackupFormat" });
  });
});

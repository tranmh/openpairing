// Export / backup MCP tools (docs/plans/mcp-full-surface.md B3 "Exports").
// Thin wrappers over /api/tournaments/{id}/export/** and /backups/**; the REST
// layer keeps every guard (read vs mutation access, config permission for
// restores, per-type export gates), so a wrong-type export comes back as the
// route's own 4xx text, unchanged.
//
// Result kinds: TRF and DWZ XML are text; Excel / rating report / SwissChess
// .SWT (a zip for all WAM groups) are binary (embedded file, 4 MB cap naming
// the REST URL); backups are JSON, where
// `summary: true` returns counts instead of the full payload.
//
// Destructive (scope.ts): restore_backup, delete_backup, restore_from_payload.

import { z } from "zod";
import { backupSchema } from "@/lib/validations/backup";
import { swtExportQuerySchema, trfExportQuerySchema } from "@/lib/validations/standings-query";
import { REPORT_TYPES } from "@/lib/reports/format";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { fill, qs } from "../http";
import { apiErrorResult, apiResult, errorResult, type ApiResultOptions } from "../result";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const EXPORT_TRF = `${T}/export/trf`;
const EXPORT_DWZ = `${T}/export/dwz`;
const EXPORT_SWT = `${T}/export/swt`;
const EXPORT_EXCEL = `${T}/export/excel`;
const EXPORT_RATING_REPORT = `${T}/export/rating-report`;
const EXPORT_BACKUP = `${T}/export/backup`;
const BACKUPS = `${T}/backups`;
const BACKUP = `${T}/backups/{backupId}`;
const RESTORE = `${T}/restore`;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const backupId = z.string().trim().min(1).describe("Backup id from list_backups");
const summary = z
  .boolean()
  .optional()
  .describe("true → only tournament name/type/status and record counts instead of the full JSON payload");

/**
 * Report types the Excel route can actually build (`REPORT_TYPES` minus the
 * PDF-only name-cards / game-protocols / match-protocols / prize-list /
 * official-dwz (the admin-only official DWZ evaluation), which
 * the workbook builder has no case for).
 */
export const EXCEL_REPORT_TYPES = [
  "starting-rank",
  "alphabetical",
  "pairings",
  "results",
  "standings",
  "standings-2col",
  "crosstable",
  "progress",
  "statistics",
  "norm-list",
  "it1",
  "it3",
  "arbiter-report",
  "player-cards",
  "rating-report",
  // Team leagues: a division of a league season only (else 400 reportUnavailable).
  "league-top-scorers",
  "league-team-season",
] as const;

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

/** `path?query` exactly as requested, so a too-large-file error names a URL that works. */
export function restUrl(req: Pick<ApiReq, "path" | "query">): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (v === undefined || v === null) continue;
    for (const item of Array.isArray(v) ? v : [v]) params.append(k, String(item));
  }
  const search = params.toString();
  return search ? `${req.path}?${search}` : req.path;
}

async function call(ctx: McpContext, req: ApiReq, opts: ApiResultOptions = {}) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: restUrl(req), restMethod: req.method, ...opts });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

/** `{ id }` for the `{id}` placeholder plus any other path params from args. */
function pathOf(template: string, args: { tournamentId: string } & Record<string, unknown>): string {
  return fill(template, { ...args, id: args.tournamentId });
}

/**
 * Compact view of a backup payload: identity plus the length of every array
 * (top level, and the pairings / team pairings / team members nested in it).
 * Pure and tolerant: unknown shapes yield what can be counted.
 */
export function summarizeBackup(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const p = payload as Record<string, unknown>;
  const t = (p.tournament && typeof p.tournament === "object" ? p.tournament : {}) as Record<string, unknown>;
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(p)) {
    if (Array.isArray(value)) counts[key] = value.length;
  }
  const sumNested = (key: string, child: string) => {
    const list = p[key];
    if (!Array.isArray(list)) return;
    let total = 0;
    let seen = false;
    for (const item of list) {
      const nested = item && typeof item === "object" ? (item as Record<string, unknown>)[child] : undefined;
      if (Array.isArray(nested)) {
        total += nested.length;
        seen = true;
      }
    }
    if (seen) counts[`${key}.${child}`] = total;
  };
  sumNested("rounds", "pairings");
  sumNested("rounds", "teamPairings");
  sumNested("teams", "members");
  sumNested("stages", "slots");
  return {
    version: p.version ?? null,
    exportedAt: p.exportedAt ?? null,
    tournament: {
      name: t.name ?? null,
      type: t.type ?? null,
      status: t.status ?? null,
      rounds: t.rounds ?? null,
    },
    counts,
  };
}

type TournamentArgs = { tournamentId: string };
type BackupArgs = TournamentArgs & { backupId: string };
type SummaryArgs = { summary?: boolean };
type SwtArgs = TournamentArgs & { stageId?: string; group?: string };
type ExcelArgs = TournamentArgs & {
  type?: (typeof EXCEL_REPORT_TYPES)[number];
  round?: number;
  reports?: Array<{ type: (typeof EXCEL_REPORT_TYPES)[number]; round?: number }>;
};

const excelReportType = z.enum(EXCEL_REPORT_TYPES);

/** `REPORT_TYPES[].roundSpecific` among the Excel types. */
const ROUND_SPECIFIC_EXCEL_TYPES = new Set<string>(
  REPORT_TYPES.filter((r) => r.roundSpecific).map((r) => r.key),
);

const exportExcelInput = z
  .object({
    tournamentId,
    type: excelReportType
      .optional()
      .describe("Single report to export (required unless `reports` is given)"),
    round: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Round for round-specific reports (pairings, results, standings*); default: latest completed"),
    reports: z
      .array(
        z
          .object({
            type: excelReportType,
            round: z
              .number()
              .int()
              .positive()
              .optional()
              .describe(
                "Round of the entry; required for the round-specific types (pairings, results, standings, standings-2col), ignored by the others",
              ),
          })
          // REST refuses such an entry (400) rather than guess a round.
          .superRefine((e, ctx) => {
            if (e.round === undefined && ROUND_SPECIFIC_EXCEL_TYPES.has(e.type)) {
              ctx.addIssue({
                code: "custom",
                path: ["round"],
                message: `Bulk entry \`${e.type}\` needs a \`round\`: round-specific types (pairings, results, standings, standings-2col) need one per entry in bulk mode`,
              });
            }
          }),
      )
      .min(1)
      .optional()
      .describe("Bulk mode: several reports as sheets of one workbook (sent as ?bulk=true&reports=type[:round],…)"),
  })
  .refine((a) => a.type !== undefined || (a.reports !== undefined && a.reports.length > 0), {
    message: "Give either `type` (single report) or `reports` (bulk)",
    path: ["type"],
  });

export const tools: ToolDefinition[] = [
  defineTool({
    name: "export_trf",
    title: "Export TRF",
    description:
      "FIDE TRF16 file (text) for SWISS and ROUND_ROBIN tournaments (other types → 400). Multi-stage pipelines need `stageId` (Swiss/RR stages only); the stage is written as its own event with renumbered rounds. Completed rounds only. Read-only.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: trfExportQuerySchema.extend({ tournamentId }),
    rest: [{ method: "GET", path: EXPORT_TRF }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs & { stageId?: string }, ctx) =>
      call(ctx, {
        method: "GET",
        path: pathOf(EXPORT_TRF, args),
        query: qs({ stageId: args.stageId }),
      }),
  }),
  defineTool({
    name: "export_dwz_xml",
    title: "Export DWZ XML",
    description:
      "DSB DWZ rating report XML (text) of all completed rounds, individual and team types (KO tiebreak playoffs excluded). Missing data (location, time control, birth years, …) comes back as a 400 listing every issue. Read-only.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: EXPORT_DWZ }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) => call(ctx, { method: "GET", path: pathOf(EXPORT_DWZ, args) }),
  }),
  defineTool({
    name: "export_swt",
    title: "Export SwissChess .SWT",
    description:
      "SwissChess .SWT file of an individual or team Swiss / round-robin tournament, open round included, as an embedded binary file. Pipelines need `stageId` (Swiss/RR stages, and a WAM stage 0: its group zip). WAM: one file per group, a zip of all without `group`. Knockout types → 400. Experimental until confirmed in SwissChess. Read-only.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: swtExportQuerySchema.pick({ stageId: true, group: true }).extend({
      tournamentId,
      group: swtExportQuerySchema.shape.group.describe("WAM only: a group name (Player.group) → that group's single .swt instead of the zip"),
    }),
    rest: [{ method: "GET", path: EXPORT_SWT }],
    annotations: READ_ONLY,
    handler: async (args: SwtArgs, ctx) =>
      call(
        ctx,
        { method: "GET", path: pathOf(EXPORT_SWT, args), query: qs({ stageId: args.stageId, group: args.group }) },
        { filename: `${args.tournamentId}.swt` },
      ),
  }),
  defineTool({
    name: "export_excel",
    title: "Export Excel report",
    description:
      "Excel workbook (.xlsx, ≤ 4 MB) of one report (`type`, optional `round`) or several as sheets (`reports`; bulk entries of pairings/results/standings* need a `round`). All seven types; a report not offered for the tournament on the reports page (e.g. player-cards for teams) → 400; a knockout's standings/crosstable are ranked by the bracket; pipelines get per-stage sheets. Read-only.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: exportExcelInput,
    rest: [{ method: "GET", path: EXPORT_EXCEL }],
    annotations: READ_ONLY,
    handler: async (args: ExcelArgs, ctx) => {
      const path = pathOf(EXPORT_EXCEL, args);
      const bulk = args.reports && args.reports.length > 0;
      const query = bulk
        ? qs({
            bulk: "true",
            reports: args.reports!.map((r) => (r.round ? `${r.type}:${r.round}` : r.type)).join(","),
          })
        : qs({ type: args.type, round: args.round });
      const label = bulk ? "bulk" : (args.type ?? "report");
      return call(
        ctx,
        { method: "GET", path, query },
        { filename: `${args.tournamentId}-${label}.xlsx` },
      );
    },
  }),
  defineTool({
    name: "export_rating_report",
    title: "Export rating report",
    description:
      "FIDE rating report workbook (.xlsx, embedded file ≤ 4 MB) with the rated games of the tournament, for submission to the rating officer. Individual and team types. Read-only.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: EXPORT_RATING_REPORT }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) =>
      call(
        ctx,
        { method: "GET", path: pathOf(EXPORT_RATING_REPORT, args) },
        { filename: `${args.tournamentId}-rating-report.xlsx` },
      ),
  }),
  defineTool({
    name: "export_backup",
    title: "Export backup JSON",
    description:
      "Full tournament backup JSON built now (players, teams, stages, rounds, pairings, configs), any tournament type. Large: pass `summary: true` for counts only (summary still transfers the full backup over the loopback, 8 MB cap). Needs manage access (403 for read-only co-arbiters). Read-only; restore with restore_from_payload.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId, summary },
    rest: [{ method: "GET", path: EXPORT_BACKUP }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs & SummaryArgs, ctx) =>
      call(
        ctx,
        { method: "GET", path: pathOf(EXPORT_BACKUP, args) },
        args.summary ? { trim: summarizeBackup } : {},
      ),
  }),
  defineTool({
    name: "list_backups",
    title: "List backups",
    description:
      "Stored backups of a tournament, newest first: id, trigger (MANUAL, automatic before rounds/restores, …), roundNumber, createdAt. Any tournament type. Read-only.",
    group: "exports",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: BACKUPS }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) => call(ctx, { method: "GET", path: pathOf(BACKUPS, args) }),
  }),
  defineTool({
    name: "create_backup",
    title: "Create backup",
    description:
      "Store a MANUAL backup of the tournament's current state (any type) and return its id/createdAt. Adds a backup row; changes no tournament data.",
    group: "exports",
    profile: "lean",
    tier: "write",
    inputSchema: { tournamentId },
    rest: [{ method: "POST", path: BACKUPS }],
    annotations: WRITE,
    handler: async (args: TournamentArgs, ctx) => call(ctx, { method: "POST", path: pathOf(BACKUPS, args) }),
  }),
  defineTool({
    name: "get_backup",
    title: "Get backup",
    description:
      "Payload of one stored backup (full tournament JSON). Pass `summary: true` for counts only (summary still transfers the full backup over the loopback, 8 MB cap). Read-only.",
    group: "exports",
    profile: "full",
    tier: "read",
    inputSchema: { tournamentId, backupId, summary },
    rest: [{ method: "GET", path: BACKUP }],
    annotations: READ_ONLY,
    handler: async (args: BackupArgs & SummaryArgs, ctx) =>
      call(ctx, { method: "GET", path: pathOf(BACKUP, args) }, args.summary ? { trim: summarizeBackup } : {}),
  }),
  defineTool({
    name: "restore_backup",
    title: "Restore backup",
    description:
      "DESTRUCTIVE: replace ALL current tournament data (players, teams, stages, rounds, results, configs) with a stored backup. A BEFORE_RESTORE backup is taken first. Needs config permission. A test copy's backup over a real tournament: 409 RESTORE_TEST_COPY_OVER_REAL (never overridable) — import_tournament_backup it instead.",
    group: "exports",
    profile: "full",
    tier: "destructive",
    inputSchema: { tournamentId, backupId },
    rest: [{ method: "POST", path: BACKUP }],
    annotations: DESTRUCTIVE,
    handler: async (args: BackupArgs, ctx) => call(ctx, { method: "POST", path: pathOf(BACKUP, args) }),
  }),
  defineTool({
    name: "delete_backup",
    title: "Delete backup",
    description: "DESTRUCTIVE: permanently delete one stored backup. Tournament data is not touched.",
    group: "exports",
    profile: "full",
    tier: "destructive",
    inputSchema: { tournamentId, backupId },
    rest: [{ method: "DELETE", path: BACKUP }],
    annotations: { ...DESTRUCTIVE, idempotentHint: true },
    handler: async (args: BackupArgs, ctx) => call(ctx, { method: "DELETE", path: pathOf(BACKUP, args) }),
  }),
  defineTool({
    name: "restore_from_payload",
    title: "Restore from backup payload",
    description:
      "DESTRUCTIVE: replace ALL tournament data with a backup payload (export_backup / get_backup JSON, as `backup`). BEFORE_RESTORE backup first; audit-logged. Another tournament's backup: 409 RESTORE_OTHER_TOURNAMENT, accept with `acknowledge: [\"RESTORE_OTHER_TOURNAMENT\"]` inside `backup`. A test copy's over a real one: 409 RESTORE_TEST_COPY_OVER_REAL (never overridable). Else import_tournament_backup.",
    group: "exports",
    profile: "full",
    tier: "destructive",
    // backupSchema accepts `Date` objects (in-process round trip), which JSON
    // Schema cannot express, so the tool takes a plain object and validates it
    // against backupSchema before the hop; REST parses the same schema again.
    inputSchema: {
      tournamentId,
      backup: z
        .record(z.string(), z.unknown())
        .describe("Backup JSON as produced by export_backup / get_backup (version, exportedAt, tournament, players, …)"),
    },
    rest: [{ method: "POST", path: RESTORE }],
    annotations: DESTRUCTIVE,
    handler: async (args: TournamentArgs & { backup: Record<string, unknown> }, ctx) => {
      const parsed = backupSchema.safeParse(args.backup);
      if (!parsed.success) {
        return errorResult("Invalid backup payload: it does not match the backup format of export_backup.", {
          status: 400,
          error: "invalidBackupFormat",
          code: "invalidBackupFormat",
          details: z.flattenError(parsed.error),
        });
      }
      return call(ctx, { method: "POST", path: pathOf(RESTORE, args), body: args.backup });
    },
  }),
];

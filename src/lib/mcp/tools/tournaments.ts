// Tournament MCP tools (docs/plans/mcp-full-surface.md B3 "Tournaments").
//
// Every tool wraps one REST route under /api/tournaments/** (update_tournament
// wraps two: GET then PUT) through the loopback `ctx.callApi`, so auth,
// validation, audit and auto-backup stay identical to the UI. Tiers mirror
// the catalogue; `delete_tournament` and `reset_tournament` are destructive
// (derived from scope.ts). create/update expose only the ~25 common form
// fields plus `extra` (merged into the body, REST validates it) so tools/list
// stays small (B8).

import { z } from "zod";
import { isTeamSystem } from "@/lib/tournament-types";
import { AuditActorKind, AuditSeverity } from "@/generated/prisma/enums";
import { importUrlSchema } from "@/lib/validations/import-url";
import { opponentHistoryQuerySchema } from "@/lib/validations/standings-query";
import { tournamentListQuerySchema } from "@/lib/validations/tournament-list-query";
import {
  tournamentDefaults,
  tournamentConvertTypeSchema,
  tournamentFormSchema,
  type TournamentFormValues,
} from "@/lib/validations/tournament";
import { trfImportSchema } from "@/lib/validations/trf-import";
import { tournamentCopySchema } from "@/lib/validations/tournament-copy";
import { fill, qs } from "../http";
import { apiResult, errorResult } from "../result";
import { trimTournament } from "../trim";
import { defineTool, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const ALL_TYPES = "All seven types (SWISS, ROUND_ROBIN, WAM, KNOCKOUT, SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM)";

const tournamentId = z.string().trim().min(1).describe("Tournament id (from list_tournaments)");
const verbose = z.boolean().optional().describe("Return the raw REST body instead of the compact form");
const extra = z
  .record(z.string(), z.unknown())
  .optional()
  .describe("Any other tournament-form field (e.g. koTiebreakPolicy, chess960, resultEntryMode); merged into the body, validated by REST");

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Path of the tournament route for a tool's `tournamentId` argument. */
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const tPath = (args: { tournamentId: string }, suffix = "") => fill(T + suffix, { id: args.tournamentId });

// ─── Tournament form subset (B8) ─────────────────────────────────────────

const FORM = tournamentFormSchema.shape;

/** The ~25 most-used tournament form fields; everything else goes through `extra`. */
export const COMMON_TOURNAMENT_FIELDS = [
  "name",
  "type",
  "rounds",
  "timeControlType",
  "timeControl",
  "dateFrom",
  "dateTo",
  "location",
  "organizer",
  "federation",
  "chiefArbiter",
  "visibility",
  "publicSlug",
  "ratedFide",
  "ratedNational",
  "pointsForBye",
  "boardCount",
  "pairingEngine",
  "pairingAlgorithm",
  "accelerationType",
  "rrMode",
  "koBracketFormat",
  "koGrandFinalMode",
  "koGamesPerMatch",
  "koRoundGames",
  "koPlayAllGames",
  "isMatch",
  "matchFirstWhite",
  "matchSections",
  "koRoundSections",
  "encounterSections",
  "roundPhases",
  "koAllStartUpper",
  "wamGameForm",
  "koUpperStartCount",
  "koLowerStartCount",
  "koArmageddonBidding",
  "koArmageddonMaxSeconds",
  "koSeedingMethod",
  "encounterGames",
  "encounterMode",
  "encounterDrawsAllowed",
  "encounterPointsWin",
  "encounterPointsDraw",
  "encounterPointsLoss",
  "encounterScoring",
  "registrationOpen",
  "eventId",
] as const satisfies readonly (keyof typeof FORM)[];

type CommonField = (typeof COMMON_TOURNAMENT_FIELDS)[number];

type WithoutDefault<S> = S extends z.ZodDefault<infer I> ? I : S;

/**
 * Optional, default-free copies of the common form fields. Zod v4 keeps a
 * `.default(x)` even inside `.optional()`, so `FORM.visibility.optional()`
 * would still parse an omitted key to "PUBLISHED" and update_tournament would
 * silently publish a DRAFT tournament. Unwrap the default first; create
 * applies `tournamentDefaults` itself, only for keys the caller left out.
 */
const optionalCommonShape = Object.fromEntries(
  COMMON_TOURNAMENT_FIELDS.map((k) => {
    const base: z.ZodType = FORM[k];
    const inner = base instanceof z.ZodDefault ? (base.unwrap() as z.ZodType) : base;
    return [k, inner.optional()];
  }),
) as { [K in CommonField]: z.ZodOptional<WithoutDefault<(typeof FORM)[K]>> };

const createShape = {
  ...optionalCommonShape,
  name: FORM.name,
  type: FORM.type,
  extra,
};

const updateShape = {
  tournamentId,
  ...optionalCommonShape,
  breakGlass: z
    .boolean()
    .optional()
    .describe("FIDE-mode tournaments: confirm a locked settings change, which irreversibly revokes FIDE mode"),
  extra,
};

/**
 * Project a tournament/event record (REST GET body) onto a form schema shape:
 * only the form's keys, and `null` dropped where the field does not accept
 * it (so an unset optional string stays unset instead of failing validation).
 */
export function formValuesFromRecord(record: unknown, shape: Record<string, z.ZodType>): Obj {
  const out: Obj = {};
  if (!isObj(record)) return out;
  for (const [key, schema] of Object.entries(shape)) {
    const v = record[key];
    if (v === undefined) continue;
    if (v === null && !schema.safeParse(null).success) continue;
    out[key] = v;
  }
  return out;
}

/** Drop the given keys and every undefined value. */
function withoutKeys(args: Obj, keys: readonly string[]): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(args)) {
    if (v !== undefined && !keys.includes(k)) out[k] = v;
  }
  return out;
}

// ─── Import helpers ──────────────────────────────────────────────────────

const IMPORT_ENDPOINT = {
  trf: { path: "/api/tournaments/trf-import", contentType: "text/plain", filename: "tournament.trf" },
  swi: { path: "/api/tournaments/swi-import", contentType: "application/xml", filename: "tournament.swi" },
  swt: { path: "/api/tournaments/swt-import", contentType: "application/octet-stream", filename: "tournament.swt" },
} as const;

const importFileShape = {
  format: z
    .enum(["trf", "swi", "swt"])
    .describe("trf = FIDE TRF16 text; swi = portal64godwz SWI-XML; swt = SwissChess .SWT binary (contentBase64 only)"),
  content: z.string().min(1).optional().describe("File content as text (give this or contentBase64)"),
  contentBase64: z.string().min(1).optional().describe("File content base64-encoded (give this or content)"),
  filename: z.string().trim().min(1).max(200).optional(),
  ...trfImportSchema.shape,
  typeOverride: z
    .enum(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"])
    .optional()
    .describe("Create only. SWISS / ROUND_ROBIN for every format; SWISS_TEAM / RR_TEAM for a team .SWT file"),
};

const updateFromSwtShape = {
  tournamentId,
  contentBase64: z.string().min(1).describe("The tournament's SwissChess .SWT file, base64-encoded"),
  filename: z.string().trim().min(1).max(200).optional(),
  preview: z.boolean().optional().describe("Answer the change report and the confirmations to give; write nothing"),
  acknowledge: z
    .array(z.string())
    .optional()
    .describe(
      "Confirmations accepted: SWT_OVERWRITE, SWT_OVERWRITE_COMPLETED, SWT_OVERWRITE_OTHER_TOURNAMENT, SWT_OVERWRITE_FILE_BEHIND, SWT_OVERWRITE_REMOVES_LINKED, SWT_OVERWRITE_LEAGUE_DATA",
    ),
};

type ImportFileArgs = {
  format: keyof typeof IMPORT_ENDPOINT;
  content?: string;
  contentBase64?: string;
  filename?: string;
  ratedFide?: boolean;
  ratedNational?: boolean;
  fallbackName?: string;
  typeOverride?: "SWISS" | "ROUND_ROBIN" | "SWISS_TEAM" | "RR_TEAM";
};

// ─── Tools ───────────────────────────────────────────────────────────────

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_tournaments",
    title: "List tournaments",
    description:
      "Paginated tournaments the token owner can see: id, name, slug, type, status, dates, rounds, player count, access (OWNER/FULL/OPERATIONS/READ_ONLY). scope=mine (default: own + collaborations) or all (arbiters read-only, admins full). pageSize ≤ 60; q = name search. " +
      ALL_TYPES +
      ".",
    group: "tournaments",
    profile: "lean",
    tier: "read",
    inputSchema: tournamentListQuerySchema.shape,
    rest: [{ method: "GET", path: "/api/tournaments" }],
    annotations: READ_ONLY,
    handler: async (args: { scope?: string; page?: number; pageSize?: number; q?: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: "/api/tournaments",
          query: qs({ scope: args.scope, page: args.page, pageSize: args.pageSize, q: args.q || undefined }),
        }),
      ),
  }),
  defineTool({
    name: "get_tournament",
    title: "Get tournament",
    description:
      "One tournament's settings plus player/team counts, rounds (number + status) and tiebreak order. Compact by default; verbose=true returns the full REST body incl. every player row. " +
      ALL_TYPES +
      ".",
    group: "tournaments",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId, verbose },
    rest: [{ method: "GET", path: T }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string; verbose?: boolean }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: tPath(args) }), {
        trim: args.verbose ? undefined : trimTournament,
      }),
  }),
  defineTool({
    name: "create_tournament",
    title: "Create tournament",
    description:
      "Create a tournament of any of the seven types. Only name + type are required; every other field defaults to the UI wizard's defaults (7 rounds, standard time control, bbpPairings Dutch, KO single-elimination by rating). Seeds the type's recommended tiebreaks and stage 0. Other form fields go in `extra`. A taken publicSlug: 409 PUBLIC_SLUG_TAKEN. Returns the new tournament.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: createShape,
    rest: [{ method: "POST", path: "/api/tournaments" }],
    annotations: WRITE,
    handler: async (args: Obj & { extra?: Obj }, ctx) => {
      // Form defaults only fill keys the caller did not supply: the parsed
      // args carry no injected defaults (see optionalCommonShape), so an
      // `extra.visibility` is not overridden by "PUBLISHED".
      const body = { ...tournamentDefaults, ...(args.extra ?? {}), ...withoutKeys(args, ["extra"]) };
      return apiResult(await ctx.callApi({ method: "POST", path: "/api/tournaments", body }), {
        trim: trimTournament,
      });
    },
  }),
  defineTool({
    name: "update_tournament",
    title: "Update tournament settings",
    description:
      "Change tournament settings: PUTs only the given fields (plus `extra`); the rest keep their stored values; cross-field rules are checked on the merged record. Type changes are refused (use convert_tournament_type); rounds cannot shrink below generated rounds; KO bracket and Chess960 lock after round 1; FIDE-mode locks need breakGlass; a taken publicSlug: 409 PUBLIC_SLUG_TAKEN. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: updateShape,
    rest: [{ method: "PUT", path: T }],
    annotations: { ...WRITE, idempotentHint: true },
    // The settings PUT writes only the fields its body names and validates
    // the body as the stored record with those fields over it (follow-up
    // F-B11), so no read-modify-write: a GET first would race a concurrent
    // change and echo stored values back.
    handler: async (args: Obj & { tournamentId: string; breakGlass?: boolean; extra?: Obj }, ctx) => {
      const body: Obj = {
        ...(args.extra ?? {}),
        ...withoutKeys(args, ["tournamentId", "breakGlass", "extra"]),
        ...(args.breakGlass ? { breakGlass: true } : {}),
      };
      return apiResult(await ctx.callApi({ method: "PUT", path: tPath(args), body }));
    },
  }),
  defineTool({
    name: "set_tournament_status",
    title: "Set tournament status",
    description:
      "Manually mark a tournament COMPLETED (finished) or reopen it as IN_PROGRESS, independent of round completion. COMPLETED needs a completed round or an entered result (else 400, code completeNeedsPlayedRound). Audited. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: { tournamentId, status: z.enum(["COMPLETED", "IN_PROGRESS"]) },
    rest: [{ method: "PUT", path: T }],
    annotations: { ...WRITE, idempotentHint: true },
    handler: async (args: { tournamentId: string; status: "COMPLETED" | "IN_PROGRESS" }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "PUT", path: tPath(args), body: { action: "setStatus", status: args.status } }),
      ),
  }),
  defineTool({
    name: "convert_tournament_type",
    title: "Convert tournament type",
    description:
      "Convert to targetType of the same family (all seven types). After rounds: played kept, unplayed deleted; RR↔Swiss by hand (totalRounds), Swiss/RR/WAM→KO appends a KO stage (cutSize, WAM per group); 409 explains blocks — resend with acknowledge (e.g. CONVERT_AFTER_ROUNDS). KO→any, any→WAM refused. STAGE_TYPE_MISMATCH: target = type re-syncs the stage, = stage system keeps all rounds. Backup, audit.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: {
      tournamentId,
      targetType: tournamentFormSchema.shape.type.optional(),
      applyRecommendedTiebreaks: z.boolean().optional(),
      totalRounds: tournamentConvertTypeSchema.shape.totalRounds.describe(
        "After rounds were played, Swiss / round-robin target: planned rounds in total (≥ played + 1)",
      ),
      cutSize: tournamentConvertTypeSchema.shape.cutSize.describe(
        "After rounds were played, knockout target: how many of the current standings enter the appended KO stage",
      ),
      acknowledge: z
        .array(z.string())
        .optional()
        .describe(
          "Block codes to accept (a 409 names block.ack and conversion: kept / deleted rounds): CONVERT_AFTER_ROUNDS, CONVERT_WAM_GROUPS_UNEVEN, CONVERT_KEEP_PAIRING_SYSTEM, CONVERT_REPLACES_STAGE_PLAN (a stage plan before round 1), FIDE_MODE_LOCKED (leaving Swiss in FIDE mode revokes it)",
        ),
    },
    rest: [{ method: "PUT", path: T }],
    annotations: WRITE,
    handler: async (
      args: {
        tournamentId: string;
        targetType?: TournamentFormValues["type"];
        applyRecommendedTiebreaks?: boolean;
        totalRounds?: number;
        cutSize?: number;
        acknowledge?: string[];
      },
      ctx,
    ) =>
      apiResult(
        await ctx.callApi({
          method: "PUT",
          path: tPath(args),
          body: {
            action: "convertType",
            ...(args.targetType !== undefined ? { targetType: args.targetType } : {}),
            ...(args.applyRecommendedTiebreaks !== undefined
              ? { applyRecommendedTiebreaks: args.applyRecommendedTiebreaks }
              : {}),
            ...(args.totalRounds !== undefined ? { totalRounds: args.totalRounds } : {}),
            ...(args.cutSize !== undefined ? { cutSize: args.cutSize } : {}),
            ...(args.acknowledge?.length ? { acknowledge: args.acknowledge } : {}),
          },
        }),
        { trim: trimTournament },
      ),
  }),
  defineTool({
    name: "auto_assign_groups",
    title: "Auto-assign Scheveningen groups",
    description:
      "ROUND_ROBIN with rrMode scheveningen only (any other tournament: 400 AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN): split the active players by rating into group A (top half) and group B. Overwrites every active player's group (audited). Once a round is paired: 409 SCHEVENINGEN_GROUPS_SCHEDULE_BOUND. Returns the group sizes.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: { tournamentId },
    rest: [{ method: "PUT", path: T }],
    annotations: { ...WRITE, idempotentHint: true },
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "PUT", path: tPath(args), body: { action: "autoAssignGroups" } })),
  }),
  defineTool({
    name: "delete_tournament",
    title: "Delete tournament",
    description:
      "Permanently delete a tournament with all players, rounds, results, backups and images (owner only, irreversible). confirmSlug must equal the tournament's publicSlug. Needs a token with destructive actions allowed. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "destructive",
    inputSchema: {
      tournamentId,
      confirmSlug: z.string().trim().min(1).describe("The tournament's publicSlug, as confirmation"),
    },
    rest: [{ method: "DELETE", path: T }],
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    handler: async (args: { tournamentId: string; confirmSlug: string }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "DELETE", path: tPath(args), query: { confirmSlug: args.confirmSlug } }),
      ),
  }),
  defineTool({
    name: "copy_tournament",
    title: "Copy tournament",
    description:
      "New tournament with the same settings, players, teams, configs. test=true: a test copy (DRAFT, never public, rated or mailed; linked to the original) for rehearsing with fill_round_random. test+withRounds: also every round and result, continuing where the original stands. Returns { id, isTestCopy }. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: {
      tournamentId,
      test: tournamentCopySchema.shape.test.describe(
        "Make a test copy: DRAFT forever, skipped by public pages, exports for rating, mail, rankings and profiles",
      ),
      withRounds: tournamentCopySchema.shape.withRounds.describe(
        "With test: also copy rounds, games and results (409 COPY_ROUNDS_NEEDS_TEST without test)",
      ),
    },
    rest: [{ method: "POST", path: `${T}/copy` }],
    annotations: WRITE,
    handler: async (args: { tournamentId: string; test?: boolean; withRounds?: boolean }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "POST",
          path: tPath(args, "/copy"),
          ...(args.test !== undefined || args.withRounds !== undefined
            ? {
                body: {
                  ...(args.test !== undefined ? { test: args.test } : {}),
                  ...(args.withRounds !== undefined ? { withRounds: args.withRounds } : {}),
                },
              }
            : {}),
        }),
      ),
  }),
  defineTool({
    name: "split_tournament",
    title: "Split tournament",
    description:
      "Create one new tournament per player group (splitBy=group) or per category (splitBy=category), copying settings and the matching players. The original stays unchanged. Returns the new ids. Individual types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: { tournamentId, splitBy: z.enum(["group", "category"]) },
    rest: [{ method: "POST", path: `${T}/split` }],
    annotations: WRITE,
    handler: async (args: { tournamentId: string; splitBy: "group" | "category" }, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: tPath(args, "/split"), body: { splitBy: args.splitBy } })),
  }),
  defineTool({
    name: "reset_tournament",
    title: "Reset tournament",
    description:
      "Delete every round, pairing and result plus registrations, check-ins, forbidden pairs and portal links; status back to SETUP, players and settings kept. Auto-backup first; owner only. confirmSlug must equal the publicSlug. Needs a token with destructive actions allowed. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "destructive",
    inputSchema: {
      tournamentId,
      confirmSlug: z.string().trim().min(1).describe("The tournament's publicSlug, as confirmation"),
    },
    rest: [{ method: "POST", path: `${T}/reset` }],
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    handler: async (args: { tournamentId: string; confirmSlug: string }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "POST", path: tPath(args, "/reset"), body: { confirmSlug: args.confirmSlug } }),
      ),
  }),
  defineTool({
    name: "import_tournament_backup",
    title: "Import tournament backup",
    description:
      "Create a NEW tournament (named '<name> (Imported)', new slug) from an OpenPairing backup JSON (as returned by export_backup): settings, players, teams, stages, rounds, results and configs. The source tournament is not touched. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    // backupSchema cannot be the input schema itself: its roundSchedules accept
    // z.date(), which z.toJSONSchema rejects (registry invariant). The payload
    // is nested under `backup` and validated by REST against backupSchema.
    inputSchema: {
      backup: z
        .record(z.string(), z.unknown())
        .describe(
          "Backup JSON exactly as returned by export_backup: { version, exportedAt, tournament, players, teams?, stages?, rounds?, … }",
        ),
    },
    rest: [{ method: "POST", path: "/api/tournaments/import" }],
    annotations: WRITE,
    handler: async (args: { backup: Obj }, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: "/api/tournaments/import", body: args.backup })),
  }),
  defineTool({
    name: "import_tournament_from_url",
    title: "Import tournament from URL",
    description:
      "Fetch a TRF16 file from a public URL (allowlisted hosts, size/time capped) and create a new SWISS or ROUND_ROBIN tournament with its players, rounds and results. Returns id, publicSlug and parser warnings.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: importUrlSchema,
    rest: [{ method: "POST", path: "/api/tournaments/import-url" }],
    annotations: { readOnlyHint: false, openWorldHint: true },
    handler: async (args: z.infer<typeof importUrlSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: "/api/tournaments/import-url", body: args })),
  }),
  defineTool({
    name: "import_tournament_file",
    title: "Import tournament file",
    description:
      "Create a tournament with players, rounds and results from a FIDE TRF16 (format=trf), SWI-XML (swi) or SwissChess .SWT (swt, contentBase64 only) file. ≤ 1 MB (trf, swi), ≤ 2 MB (swt). trf/swi: individual Swiss/round robin; swt: also team. Returns id, publicSlug, warnings. Update an existing one from its .SWT: update_tournament_from_swt.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: importFileShape,
    rest: [
      { method: "POST", path: "/api/tournaments/trf-import" },
      { method: "POST", path: "/api/tournaments/swi-import" },
      { method: "POST", path: "/api/tournaments/swt-import" },
    ],
    annotations: WRITE,
    handler: async (args: ImportFileArgs, ctx) => {
      if (args.format !== "swt" && args.typeOverride && isTeamSystem(args.typeOverride)) {
        return errorResult("TRF and SWI-XML files are individual tournaments: typeOverride SWISS or ROUND_ROBIN.", {
          code: "invalidArguments",
        });
      }
      const hasText = typeof args.content === "string" && args.content.length > 0;
      const hasB64 = typeof args.contentBase64 === "string" && args.contentBase64.length > 0;
      if (hasText === hasB64) {
        return errorResult("Give exactly one of `content` (text) or `contentBase64`.", {
          code: "invalidArguments",
        });
      }
      if (args.format === "swt" && hasText) {
        // A binary file sent as text was already decoded as UTF-8 on the way
        // in; re-encoding it would not give the original bytes back.
        return errorResult(
          "A SwissChess .SWT file is binary: send it base64-encoded in `contentBase64`, not as text in `content`.",
          { code: "invalidArguments" },
        );
      }
      const endpoint = IMPORT_ENDPOINT[args.format];
      const base64 = hasB64 ? args.contentBase64! : Buffer.from(args.content!, "utf8").toString("base64");
      const fields: Record<string, string> = {
        ratedFide: args.ratedFide ? "true" : "false",
        ratedNational: args.ratedNational ? "true" : "false",
      };
      if (args.fallbackName) fields.fallbackName = args.fallbackName;
      if (args.typeOverride) fields.typeOverride = args.typeOverride;
      return apiResult(
        await ctx.callApi({
          method: "POST",
          path: endpoint.path,
          body: fields,
          files: [
            {
              field: "file",
              filename: args.filename ?? endpoint.filename,
              contentType: endpoint.contentType,
              base64,
            },
          ],
        }),
      );
    },
  }),
  defineTool({
    name: "update_tournament_from_swt",
    title: "Update tournament from SwissChess file",
    description:
      "DESTRUCTIVE: make the tournament the mirror of its SwissChess .SWT file: players matched one-to-one (FIDE id, PKZ, ZPS-member, name+birth, unique name; never guessed), the file's rounds and results; settings kept; backup first. preview=true: report only. Unclear mapping: 409 naming rows. Confirm via acknowledge.",
    group: "tournaments",
    profile: "lean",
    tier: "destructive",
    inputSchema: updateFromSwtShape,
    rest: [{ method: "POST", path: `${T}/swt-import` }],
    annotations: DESTRUCTIVE,
    handler: async (
      args: { tournamentId: string; contentBase64: string; filename?: string; preview?: boolean; acknowledge?: string[] },
      ctx,
    ) => {
      const query: Record<string, string> = {};
      if (args.preview) query.preview = "1";
      if (args.acknowledge?.length) query.ack = args.acknowledge.join(",");
      const endpoint = IMPORT_ENDPOINT.swt;
      return apiResult(
        await ctx.callApi({
          method: "POST",
          path: tPath(args, "/swt-import"),
          query,
          body: {},
          files: [
            { field: "file", filename: args.filename ?? endpoint.filename, contentType: endpoint.contentType, base64: args.contentBase64 },
          ],
        }),
      );
    },
  }),
  defineTool({
    name: "get_tournament_checklist",
    title: "Get tournament checklist",
    description:
      "Arbiter control sheet: per active player the score, colour history (W/B/bye per round), opponents with results, and float status (up/down) — the classic Swiss pairing checklist. Read-only. Built from individual pairings (SWISS, ROUND_ROBIN, WAM, KNOCKOUT).",
    group: "tournaments",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: `${T}/checklist` }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: tPath(args, "/checklist") })),
  }),
  defineTool({
    name: "get_impact_summary",
    title: "Get impact summary",
    description:
      "Counts of what delete/reset would remove: players (active), teams, rounds, pairings, entered results, team pairings, registrations, backups, plus publicSlug (needed as confirmSlug) and autoBackup. Use before delete_tournament or reset_tournament. Read-only. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: `${T}/impact-summary` }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: tPath(args, "/impact-summary") })),
  }),
  defineTool({
    name: "get_opponent_history",
    title: "Get opponent history",
    description:
      "Who has already met whom (color-agnostic; byes excluded), per player id, for rematch checks while editing pairings. excludeRound drops that round's pairings. Individual types (SWISS, ROUND_ROBIN, WAM, KNOCKOUT).",
    group: "tournaments",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId, ...opponentHistoryQuerySchema.shape },
    rest: [{ method: "GET", path: `${T}/opponent-history` }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string; excludeRound?: number }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: tPath(args, "/opponent-history"),
          query: qs({ excludeRound: args.excludeRound }),
        }),
      ),
  }),
  defineTool({
    name: "get_audit_log",
    title: "Get tournament audit log",
    description:
      "Full (unredacted) audit trail of a tournament: settings changes, pairings, results, status changes, with actor. Filter by severity, actor kind/user, entity, ISO date range; cursor-paginated (limit ≤ 100, pass nextCursor back). Owner/collaborators only. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "read",
    inputSchema: {
      tournamentId,
      severity: z.array(z.enum(AuditSeverity)).optional(),
      actorKind: z.array(z.enum(AuditActorKind)).optional(),
      actorUserId: z.string().trim().min(1).optional(),
      entityType: z.string().trim().min(1).optional().describe("e.g. tournament, round, pairing, player"),
      entityId: z.string().trim().min(1).optional(),
      from: z.string().optional().describe("ISO date-time lower bound"),
      to: z.string().optional().describe("ISO date-time upper bound"),
      cursor: z.string().optional().describe("nextCursor from the previous page"),
      limit: z.number().int().min(1).max(100).optional(),
    },
    rest: [{ method: "GET", path: `${T}/audit` }],
    annotations: READ_ONLY,
    handler: async (
      args: {
        tournamentId: string;
        severity?: string[];
        actorKind?: string[];
        actorUserId?: string;
        entityType?: string;
        entityId?: string;
        from?: string;
        to?: string;
        cursor?: string;
        limit?: number;
      },
      ctx,
    ) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: tPath(args, "/audit"),
          query: qs({
            severity: args.severity?.length ? args.severity.join(",") : undefined,
            actorKind: args.actorKind?.length ? args.actorKind.join(",") : undefined,
            actorUserId: args.actorUserId,
            entityType: args.entityType,
            entityId: args.entityId,
            from: args.from,
            to: args.to,
            cursor: args.cursor,
            limit: args.limit,
          }),
        }),
      ),
  }),
  defineTool({
    name: "attach_tournament_to_event",
    title: "Attach tournament to event",
    description:
      "Attach the tournament to an event (eventId from list_events) or detach it (eventId null). Owner only; the event must be yours (admins: any). All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: {
      tournamentId,
      eventId: z.string().trim().min(1).nullable().describe("Event id, or null to detach"),
    },
    rest: [{ method: "PUT", path: `${T}/event` }],
    annotations: { ...WRITE, idempotentHint: true },
    handler: async (args: { tournamentId: string; eventId: string | null }, ctx) =>
      apiResult(await ctx.callApi({ method: "PUT", path: tPath(args, "/event"), body: { eventId: args.eventId } })),
  }),
  defineTool({
    name: "issue_walkin_slips",
    title: "Issue walk-in slips",
    description:
      "Issue printable walk-in portal slips (login link + 6-digit claim code) for every active player. Side effect: every call mints new tokens and invalidates all previously issued slips. All seven types.",
    group: "tournaments",
    profile: "lean",
    tier: "write",
    inputSchema: { tournamentId },
    rest: [{ method: "POST", path: `${T}/walkin-slips` }],
    annotations: WRITE,
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: tPath(args, "/walkin-slips") })),
  }),
];

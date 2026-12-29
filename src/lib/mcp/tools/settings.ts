// Tournament settings MCP tools (docs/plans/mcp-full-surface.md B3 "Settings").
//
// `get_tournament_settings` / `set_tournament_settings` fold the five
// replace-style config routes (tiebreaks, categories, forbidden pairs, prizes,
// schedule) into one read and one write tool; the write takes a
// discriminated union nested under `settings` (the registry rejects top-level
// unions) whose branches are the routes' own Zod schemas. The four
// report-layout tools wrap T/report-layouts[/{layoutId}].

import { z } from "zod";
import { categoryConfigPutSchema } from "@/lib/validations/category";
import { forbiddenPairsPutSchema } from "@/lib/validations/forbidden-pair";
import { prizeConfigListSchema } from "@/lib/validations/prize";
import { createReportLayoutSchema, updateReportLayoutSchema } from "@/lib/validations/report-layout";
import { schedulePutSchema } from "@/lib/validations/schedule";
import { tiebreakConfigPutSchema } from "@/lib/validations/tiebreak";
import { fill, qs } from "../http";
import { apiResult } from "../result";
import { defineTool, type RestRef, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id (from list_tournaments)");
const layoutId = z.string().trim().min(1).describe("Report layout id (from list_report_layouts)");

/** Settings section → REST path segment under the tournament. */
export const SETTINGS_SECTIONS = {
  tiebreaks: "tiebreaks",
  categories: "categories",
  forbidden_pairs: "forbidden-pairs",
  prizes: "prizes",
  schedule: "schedule",
} as const;

export type SettingsSection = keyof typeof SETTINGS_SECTIONS;

const SECTION_NAMES = Object.keys(SETTINGS_SECTIONS) as [SettingsSection, ...SettingsSection[]];

const settingsUnion = z.discriminatedUnion("section", [
  tiebreakConfigPutSchema.extend({ section: z.literal("tiebreaks") }),
  categoryConfigPutSchema.extend({ section: z.literal("categories") }),
  forbiddenPairsPutSchema.extend({ section: z.literal("forbidden_pairs") }),
  prizeConfigListSchema.extend({ section: z.literal("prizes") }),
  schedulePutSchema.extend({ section: z.literal("schedule") }),
]);

type SettingsInput = z.infer<typeof settingsUnion>;

const sectionPath = (tid: string, section: SettingsSection) =>
  fill(`${T}/${SETTINGS_SECTIONS[section]}`, { id: tid });

const restFor = (method: "GET" | "PUT"): RestRef[] =>
  SECTION_NAMES.map((s) => ({ method, path: `${T}/${SETTINGS_SECTIONS[s]}` }));

export const tools: ToolDefinition[] = [
  defineTool({
    name: "get_tournament_settings",
    title: "Get tournament settings",
    description:
      "Read one settings section of a tournament: tiebreaks (ordered list with parameters), categories (age / rating / school-grade categories), forbidden_pairs (players that must not meet), prizes (place → amount; category prizes are the categories' prizeAmounts), schedule (round date-times). All seven types (forbidden pairs only matter for Swiss pairing).",
    group: "settings",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId, section: z.enum(SECTION_NAMES) },
    rest: restFor("GET"),
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string; section: SettingsSection }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: sectionPath(args.tournamentId, args.section) })),
  }),
  defineTool({
    name: "set_tournament_settings",
    title: "Set tournament settings",
    description:
      "Replace one settings section (the whole list; omitted entries are deleted). settings.section picks the shape: tiebreaks {tiebreaks[]}, categories {categories[]}, forbidden_pairs {pairs[]}, prizes {prizes[], categoryPrizes?[]}, schedule {schedules[]} (rounds ≤ tournament rounds). Audited. All seven types; forbidden pairs apply to Swiss pairing only.",
    group: "settings",
    profile: "lean",
    tier: "write",
    inputSchema: { tournamentId, settings: settingsUnion },
    rest: restFor("PUT"),
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: { tournamentId: string; settings: SettingsInput }, ctx) => {
      const { section, ...body } = args.settings;
      return apiResult(await ctx.callApi({ method: "PUT", path: sectionPath(args.tournamentId, section), body }));
    },
  }),
  defineTool({
    name: "list_report_layouts",
    title: "List report layouts",
    description:
      "Saved print/report column layouts of a tournament (columns, font, lines per page, default flag), optionally for one reportType (e.g. standings, pairings, crosstable). All seven types.",
    group: "settings",
    profile: "full",
    tier: "read",
    inputSchema: { tournamentId, reportType: z.string().trim().min(1).optional() },
    rest: [{ method: "GET", path: `${T}/report-layouts` }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string; reportType?: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: fill(`${T}/report-layouts`, { id: args.tournamentId }),
          query: qs({ reportType: args.reportType }),
        }),
      ),
  }),
  defineTool({
    name: "create_report_layout",
    title: "Create report layout",
    description:
      "Save a print/report column layout for one reportType (columns with key/label/visible, font size/family, lines per page). isDefault=true makes it the default for that report type. All seven types.",
    group: "settings",
    profile: "full",
    tier: "write",
    inputSchema: createReportLayoutSchema.extend({ tournamentId }),
    rest: [{ method: "POST", path: `${T}/report-layouts` }],
    annotations: { readOnlyHint: false, openWorldHint: false },
    handler: async (args: z.infer<typeof createReportLayoutSchema> & { tournamentId: string }, ctx) => {
      const { tournamentId: tid, ...body } = args;
      return apiResult(
        await ctx.callApi({ method: "POST", path: fill(`${T}/report-layouts`, { id: tid }), body }),
      );
    },
  }),
  defineTool({
    name: "update_report_layout",
    title: "Update report layout",
    description:
      "Partially update a saved report layout (only the given fields: name, columns, font, lines per page, isDefault). The report type cannot change. All seven types.",
    group: "settings",
    profile: "full",
    tier: "write",
    inputSchema: updateReportLayoutSchema.extend({ tournamentId, layoutId }),
    rest: [{ method: "PATCH", path: `${T}/report-layouts/{layoutId}` }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (
      args: z.infer<typeof updateReportLayoutSchema> & { tournamentId: string; layoutId: string },
      ctx,
    ) => {
      const { tournamentId: tid, layoutId: lid, ...body } = args;
      return apiResult(
        await ctx.callApi({
          method: "PATCH",
          path: fill(`${T}/report-layouts/{layoutId}`, { id: tid, layoutId: lid }),
          body,
        }),
      );
    },
  }),
  defineTool({
    name: "delete_report_layout",
    title: "Delete report layout",
    description:
      "Delete a saved report layout (reports fall back to the default columns). Not destructive to tournament data. All seven types.",
    group: "settings",
    profile: "full",
    tier: "write",
    inputSchema: { tournamentId, layoutId },
    rest: [{ method: "DELETE", path: `${T}/report-layouts/{layoutId}` }],
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args: { tournamentId: string; layoutId: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "DELETE",
          path: fill(`${T}/report-layouts/{layoutId}`, { id: args.tournamentId, layoutId: args.layoutId }),
        }),
      ),
  }),
];

// Stage / subgroup / WAM-group MCP tools (docs/plans/mcp-full-surface.md B3
// "Stages"), profile `core`. Thin wrappers over the REST routes under
// /api/tournaments/{id}/{stages,subgroups,wam-groups}; the REST layer keeps
// every guard (config permission, SETUP-only pipeline lock, pipeline
// validation, WAM/SETUP checks), so wrong-type or wrong-status calls come back
// as the route's own 4xx, unchanged.
//
// Destructive (scope.ts): delete_stage, apply_stage_preset (replaces all
// stages), delete_subgroup, clear_wam_groups.

import { z } from "zod";
import { locales } from "@/i18n/config";
import {
  fromPresetSchema,
  stageCloseSchema,
  stageCreateSchema,
  stageReorderSchema,
  stageUpdateSchema,
} from "@/lib/validations/stage";
import { subgroupMembersSchema, subgroupNameSchema } from "@/lib/validations/subgroup";
import { wamGroupsCreateSchema } from "@/lib/validations/wam";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { fill } from "../http";
import { apiErrorResult, apiResult } from "../result";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const STAGES = `${T}/stages`;
const STAGE = `${T}/stages/{stageId}`;
const SUBGROUPS = `${T}/subgroups`;
const SUBGROUP = `${T}/subgroups/{subgroupId}`;
const WAM_GROUPS = `${T}/wam-groups`;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, idempotentHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const stageId = z.string().trim().min(1).describe("Stage id from list_stages");
const subgroupId = z.string().trim().min(1).describe("Subgroup id from list_subgroups");

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

async function call(ctx: McpContext, req: ApiReq) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: req.path, restMethod: req.method });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

/** `{ id }` for the `{id}` placeholder plus any other path params from args. */
function pathOf(template: string, args: { tournamentId: string } & Record<string, unknown>): string {
  return fill(template, { ...args, id: args.tournamentId });
}

// FIDE mode allows the Swiss system only: a stage of another system answers
// 409 STAGE_FIDE_MODE until breakGlass revokes FIDE mode (review F7).
const breakGlass = z
  .boolean()
  .optional()
  .describe("FIDE mode only: irreversibly revoke FIDE mode to add a stage that is not Swiss (otherwise 409 STAGE_FIDE_MODE)");
const createStageInput = stageCreateSchema.extend({ tournamentId, breakGlass });
const updateStageInput = stageUpdateSchema.extend({ tournamentId, stageId });
const reorderStagesInput = stageReorderSchema.extend({ tournamentId });
const applyPresetInput = fromPresetSchema.extend({
  tournamentId,
  breakGlass,
  // A tool argument, not a REST body field: the dispatcher sends it as the
  // x-openpairing-name-locale header (src/lib/stages/name-locale.ts).
  locale: z
    .enum(locales)
    .optional()
    .describe(
      "Language of the stage and group names written to the database (they appear on public pages and exports). Default: the locale your client sent (NEXT_LOCALE cookie / Accept-Language), else the app default (German).",
    ),
});
const closeStageInput = stageCloseSchema.extend({ tournamentId, stageId, breakGlass });
const subgroupCreateInput = subgroupNameSchema.extend({ tournamentId });
const subgroupRenameInput = subgroupNameSchema.extend({ tournamentId, subgroupId });
const subgroupMembersInput = subgroupMembersSchema.extend({ tournamentId, subgroupId });
const wamGroupsInput = wamGroupsCreateSchema.extend({ tournamentId });

type TournamentArgs = { tournamentId: string };
type StageArgs = TournamentArgs & { stageId: string };
type SubgroupArgs = TournamentArgs & { subgroupId: string };

export const tools: ToolDefinition[] = [
  // ── Stages (multi-stage pipelines) ────────────────────────────────────
  defineTool({
    name: "list_stages",
    title: "List stages",
    description:
      "List a tournament's stage pipeline in order (index, name, pairingSystem, rounds, status, config, transitionRule, groups with slot counts). Every tournament type has at least one stage; multi-stage pipelines (e.g. Swiss → KO) have several. Read-only.",
    group: "stages",
    profile: "core",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: STAGES }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "GET", path: pathOf(STAGES, args) }),
  }),
  defineTool({
    name: "create_stage",
    title: "Create stage",
    description:
      "Append a stage. config.pairingSystem: SWISS, SWISS_TEAM, ROUND_ROBIN, RR_TEAM (optional groupCount), KNOCKOUT, KNOCKOUT_TEAM (single-elim) or PLACEMENT_BRACKET; never WAM (only stage 0). A non-last stage needs a transitionRule (last: null). SETUP only, no round yet (409 pipelineLocked); re-validated (400 pipelineInvalid). FIDE mode: a non-Swiss stage is 409 STAGE_FIDE_MODE (breakGlass revokes it).",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: createStageInput,
    rest: [{ method: "POST", path: STAGES }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof createStageInput>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(STAGES, { tournamentId: id }), body }),
  }),
  defineTool({
    name: "update_stage",
    title: "Update stage",
    description:
      "Change a stage's name, planned rounds, config (full replacement; pairingSystem fixed) or transitionRule (null clears). SETUP only, before any round (409 pipelineLocked) — except the rule's k, kind (TOP_K / TOP_K_PER_GROUP) and seeding while the next stage is PENDING without rounds (the way out of a refused close). Re-validated.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: updateStageInput,
    rest: [{ method: "PATCH", path: STAGE }],
    annotations: WRITE_IDEMPOTENT,
    handler: async (
      { tournamentId: id, stageId: sid, ...body }: z.infer<typeof updateStageInput>,
      ctx,
    ) => call(ctx, { method: "PATCH", path: pathOf(STAGE, { tournamentId: id, stageId: sid }), body }),
  }),
  defineTool({
    name: "delete_stage",
    title: "Delete stage",
    description:
      "Permanently delete one stage with its groups and slot roster. SETUP only, before any round exists; the last remaining stage cannot be deleted (409). Destructive: needs a token with allowDestructive.",
    group: "stages",
    profile: "core",
    tier: "destructive",
    inputSchema: { tournamentId, stageId },
    rest: [{ method: "DELETE", path: STAGE }],
    annotations: DESTRUCTIVE,
    handler: async (args: StageArgs, ctx) => call(ctx, { method: "DELETE", path: pathOf(STAGE, args) }),
  }),
  defineTool({
    name: "reorder_stages",
    title: "Reorder stages",
    description:
      "Rewrite the stage order: orderedStageIds must be a permutation of every stage id (400 otherwise). SETUP only, before any round exists; the reordered pipeline is re-validated.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: reorderStagesInput,
    rest: [{ method: "PUT", path: `${T}/stages/reorder` }],
    annotations: WRITE_IDEMPOTENT,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof reorderStagesInput>, ctx) =>
      call(ctx, { method: "PUT", path: pathOf(`${T}/stages/reorder`, { tournamentId: id }), body }),
  }),
  defineTool({
    name: "apply_stage_preset",
    title: "Apply stage preset",
    description:
      "Replace ALL stages (groups, slots) by a preset pipeline: SWISS_TO_KO, GROUPS_TO_KO or SWISS_TO_PLACEMENT, sized by optional registrationCount/totalRounds. Names are stored in `locale`, else your client's NEXT_LOCALE/Accept-Language, else German. SETUP only, before any round. FIDE mode: 409 STAGE_FIDE_MODE (breakGlass revokes it). Destructive: needs allowDestructive.",
    group: "stages",
    profile: "core",
    tier: "destructive",
    inputSchema: applyPresetInput,
    rest: [{ method: "POST", path: `${T}/stages/from-preset` }],
    annotations: DESTRUCTIVE,
    handler: async ({ tournamentId: id, locale, ...body }: z.infer<typeof applyPresetInput>, ctx) =>
      call(ctx, {
        method: "POST",
        path: pathOf(`${T}/stages/from-preset`, { tournamentId: id }),
        body,
        ...(locale ? { nameLocale: locale } : {}),
      }),
  }),
  defineTool({
    name: "preview_stage_qualifiers",
    title: "Preview stage qualifiers",
    description:
      "Preview the cut of the finished current stage: qualifiers, eliminated, ties at the cut and next-stage seeding, plus the previewHash that close_stage requires. Persists nothing. 409 when the stage is not finished or has no next stage; ARBITER_MUST_RESOLVE 409s carry previewHash + expectedQualifierCount in details.",
    group: "stages",
    profile: "core",
    tier: "read",
    inputSchema: { tournamentId, stageId },
    rest: [{ method: "GET", path: `${STAGE}/qualifiers` }],
    annotations: READ_ONLY,
    handler: async (args: StageArgs, ctx) =>
      call(ctx, { method: "GET", path: pathOf(`${STAGE}/qualifiers`, args) }),
  }),
  defineTool({
    name: "close_stage",
    title: "Close stage",
    description:
      "Close a finished stage and seed its qualifiers into the next stage (WAM: per group). Requires the previewHash from preview_stage_qualifiers (409 if standings changed). confirmedQualifierIds overrides the cut (required for ARBITER_MUST_RESOLVE); manualSeedOverrides: a full 1..k permutation. tieAtCut PLAYOFF may insert a playoff stage; under FIDE mode 409 STAGE_FIDE_MODE (breakGlass revokes it).",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: closeStageInput,
    rest: [{ method: "POST", path: `${STAGE}/close` }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, stageId: sid, ...body }: z.infer<typeof closeStageInput>,
      ctx,
    ) =>
      call(ctx, { method: "POST", path: pathOf(`${STAGE}/close`, { tournamentId: id, stageId: sid }), body }),
  }),
  defineTool({
    name: "reopen_stage",
    title: "Reopen stage",
    description:
      "Undo close_stage: drops the next stage's qualifier roster (and an inserted playoff stage), sets this stage ACTIVE again. Only while the next stage (and any playoff) has no rounds; 409 otherwise.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: { tournamentId, stageId },
    rest: [{ method: "POST", path: `${STAGE}/reopen` }],
    annotations: WRITE,
    handler: async (args: StageArgs, ctx) =>
      call(ctx, { method: "POST", path: pathOf(`${STAGE}/reopen`, args) }),
  }),

  // ── Subgroups (individual Swiss pairing preference) ───────────────────
  defineTool({
    name: "list_subgroups",
    title: "List subgroups",
    description:
      "List the tournament's subgroups with their members (id, name, startingRank). Subgroups are an individual-Swiss feature: point-tied players prefer same-subgroup opponents (bbpPairings only). Read-only.",
    group: "stages",
    profile: "core",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: SUBGROUPS }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "GET", path: pathOf(SUBGROUPS, args) }),
  }),
  defineTool({
    name: "create_subgroup",
    title: "Create subgroup",
    description:
      "Create a named subgroup (individual SWISS). Names are unique per tournament (409 on duplicate). Assign members with set_subgroup_members.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: subgroupCreateInput,
    rest: [{ method: "POST", path: SUBGROUPS }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof subgroupCreateInput>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(SUBGROUPS, { tournamentId: id }), body }),
  }),
  defineTool({
    name: "rename_subgroup",
    title: "Rename subgroup",
    description: "Rename a subgroup (individual SWISS). 409 if the name is already taken, 404 if unknown.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: subgroupRenameInput,
    rest: [{ method: "PATCH", path: SUBGROUP }],
    annotations: WRITE_IDEMPOTENT,
    handler: async (
      { tournamentId: id, subgroupId: sid, ...body }: z.infer<typeof subgroupRenameInput>,
      ctx,
    ) => call(ctx, { method: "PATCH", path: pathOf(SUBGROUP, { tournamentId: id, subgroupId: sid }), body }),
  }),
  defineTool({
    name: "delete_subgroup",
    title: "Delete subgroup",
    description:
      "Delete a subgroup (individual SWISS); its members become unassigned. Destructive: needs a token with allowDestructive.",
    group: "stages",
    profile: "core",
    tier: "destructive",
    inputSchema: { tournamentId, subgroupId },
    rest: [{ method: "DELETE", path: SUBGROUP }],
    annotations: DESTRUCTIVE,
    handler: async (args: SubgroupArgs, ctx) => call(ctx, { method: "DELETE", path: pathOf(SUBGROUP, args) }),
  }),
  defineTool({
    name: "set_subgroup_members",
    title: "Set subgroup members",
    description:
      "Replace a subgroup's member set (individual SWISS): listed players are assigned (moved out of any other subgroup), unlisted current members are unassigned. Empty list clears it. Max 500 ids.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: subgroupMembersInput,
    rest: [{ method: "PUT", path: `${SUBGROUP}/players` }],
    annotations: WRITE_IDEMPOTENT,
    handler: async (
      { tournamentId: id, subgroupId: sid, ...body }: z.infer<typeof subgroupMembersInput>,
      ctx,
    ) =>
      call(ctx, {
        method: "PUT",
        path: pathOf(`${SUBGROUP}/players`, { tournamentId: id, subgroupId: sid }),
        body,
      }),
  }),

  // ── WAM groups ────────────────────────────────────────────────────────
  defineTool({
    name: "create_wam_groups",
    title: "Create WAM groups",
    description:
      "WAM tournaments only, in SETUP: deal the active players into groups before generate_round: SEQUENTIAL (by strength, clubs kept apart; recommended), SERPENTINE or RANDOM; optional groupSize 3-12, boosts per player id (count for the draw only) or finished groups; overwrites previous assignments. Returns groups and conflicts. 400 for other types, outside SETUP or with too few players.",
    group: "stages",
    profile: "core",
    tier: "write",
    inputSchema: wamGroupsInput,
    rest: [{ method: "POST", path: WAM_GROUPS }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof wamGroupsInput>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(WAM_GROUPS, { tournamentId: id }), body }),
  }),
  defineTool({
    name: "clear_wam_groups",
    title: "Clear WAM groups",
    description:
      "WAM: remove every player's group assignment. Refused (409 WAM_GROUP_SCHEDULE_BOUND) once the schedule paired the groups. Destructive: needs a token with allowDestructive.",
    group: "stages",
    profile: "core",
    tier: "destructive",
    inputSchema: { tournamentId },
    rest: [{ method: "DELETE", path: WAM_GROUPS }],
    annotations: { ...DESTRUCTIVE, idempotentHint: true },
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "DELETE", path: pathOf(WAM_GROUPS, args) }),
  }),
];

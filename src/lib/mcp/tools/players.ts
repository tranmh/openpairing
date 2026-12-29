// Player MCP tools (docs/plans/mcp-full-surface.md B3 "Players"), group
// `players`, profile `lean`. Every tool wraps one tournament player route
// (`/api/tournaments/{id}/players/**`) through the loopback `ctx.callApi`, so
// REST stays the gate for access, FIDE-mode locks and pre-round guards.
// `update_player` is the one 2-call tool: there is no partial PUT, so it
// reads the player list, merges the given fields over the stored record and
// PUTs the full form (last write wins, same as the UI form).

import { z } from "zod";
import {
  bulkActiveSchema,
  bulkPlayersSchema,
  movePlayersSchema,
  playerCreateSchema,
  playerFormSchema,
  playerPatchSchema,
  resortBodySchema,
  seedingSchema,
} from "@/lib/validations/player";
import { updateRatingsSchema } from "@/lib/validations/rating-list";
import { missedRoundsBodySchema } from "@/lib/late-entry/missed-rounds";
import { fill } from "../http";
import { apiResult, errorResult } from "../result";
import { trimPlayer } from "../trim";
import { defineTool, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const PLAYERS = `${T}/players`;
const PLAYER = `${T}/players/{playerId}`;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const IDEMPOTENT_WRITE = { ...WRITE, idempotentHint: true } as const;
const DESTRUCTIVE = { ...WRITE, destructiveHint: true, idempotentHint: true } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const playerId = z.string().trim().min(1).describe("Player id (from list_players)");
const verbose = z.boolean().optional().describe("Return the raw REST body instead of the compact form");
const breakGlass = z
  .boolean()
  .optional()
  .describe(
    "FIDE mode only: irreversibly revoke FIDE mode so a rating/title edit after round 1 is allowed (otherwise 409 FIDE_MODE_LOCKED)",
  );

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Fields PUT /players/{playerId} accepts (playerFormSchema keys). */
const PLAYER_FORM_KEYS = Object.keys(playerFormSchema.shape);

/**
 * Partial player form for `update_player`. `playerFormSchema.partial()` alone
 * would still apply the `.default(0)` of the two rating fields and so
 * overwrite a stored rating with 0 whenever the caller omits it; unwrap those
 * defaults.
 */
const playerUpdateShape = {
  ...playerFormSchema.partial().shape,
  ratingNational: playerFormSchema.shape.ratingNational.unwrap().optional(),
  ratingInternational: playerFormSchema.shape.ratingInternational.unwrap().optional(),
};

/**
 * Stored Player row (GET /players) → PUT body: only form keys, nulls dropped
 * (the form schema has no nullable fields), birthDate as YYYY-MM-DD.
 */
export function playerRowToForm(row: Obj): Obj {
  const out: Obj = {};
  for (const k of PLAYER_FORM_KEYS) {
    if (k === "refreezeAtStart") continue;
    const v = row[k];
    if (v === null || v === undefined) continue;
    if (k === "birthDate") {
      if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) out[k] = v.slice(0, 10);
      continue;
    }
    out[k] = v;
  }
  return out;
}

/** Client-side filters of `list_players` (the REST list takes no query params). */
export function filterPlayers(
  players: unknown,
  f: { activeOnly?: boolean; group?: string; subgroupId?: string },
): unknown {
  if (!Array.isArray(players)) return players;
  return players.filter((p) => {
    if (!isObj(p)) return true;
    if (f.activeOnly && p.active === false) return false;
    if (f.group !== undefined && (p.group ?? "") !== f.group) return false;
    if (f.subgroupId !== undefined && (p.subgroupId ?? "") !== f.subgroupId) return false;
    return true;
  });
}

const listPlayersShape = {
  tournamentId,
  activeOnly: z.boolean().optional().describe("Only active players (withdrawn players hidden)"),
  group: z.string().optional().describe('Only players of this group ("" = players without a group)'),
  subgroupId: z.string().optional().describe('Only players of this subgroup ("" = unassigned)'),
  verbose,
};

const addPlayerSchema = z.object({ tournamentId, ...playerCreateSchema.shape });
const missedRoundsInput = z.object({ tournamentId, playerId, ...missedRoundsBodySchema.shape });
const addPlayersBulkSchema = z.object({ tournamentId, ...bulkPlayersSchema.shape });
const updatePlayerSchema = z.object({ tournamentId, playerId, ...playerUpdateShape, breakGlass });
const patchPlayerSchema = z.object({ tournamentId, playerId, ...playerPatchSchema.shape });
const bulkActiveInput = z.object({ tournamentId, ...bulkActiveSchema.shape });
const seedingInput = z.object({ tournamentId, ...seedingSchema.shape });
const moveInput = z.object({ tournamentId, ...movePlayersSchema.shape });
const updateRatingsInput = z.object({ tournamentId, ...updateRatingsSchema.shape });
// POST T/players/resort validates with `resortBodySchema`, whose `mode` is
// lenient (unknown → RATING); the tool keeps a strict, required `mode` so an
// agent always states its intent.
const resortInput = z.object({
  tournamentId,
  mode: z
    .enum(["RATING", "RANDOM"])
    .describe("RATING = sort by rating → FIDE title → name (tournament sorting rules); RANDOM = shuffle (draw)"),
  confirmSlug: z
    .string()
    .optional()
    .describe("Required once rounds exist: the tournament's publicSlug, as a confirmation"),
  sortingDisplay: resortBodySchema.shape.sortingDisplay.describe(
    "RATING only, before round 1 only (else 409 SORT_CRITERION_PRE_R1_ONLY): sort by this rating criterion and save it as the tournament's sortingDisplay",
  ),
  breakGlass,
});

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_players",
    title: "List players",
    description:
      "All players of a tournament (any of the 7 types; team players included) by starting rank, trimmed to id/rank/name/title/ratings/club/group/subgroup/active/remarks (the staff remark only for owner, collaborators, admins). Optional client-side filters activeOnly, group, subgroupId; verbose returns full rows.",
    group: "players",
    profile: "lean",
    tier: "read",
    inputSchema: listPlayersShape,
    rest: [{ method: "GET", path: PLAYERS }],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof listPlayersShape>>, ctx) => {
      const res = await ctx.callApi({ method: "GET", path: fill(PLAYERS, { id: args.tournamentId }) });
      return apiResult(res, {
        trim: (json) => {
          const filtered = filterPlayers(json, args);
          return args.verbose || !Array.isArray(filtered) ? filtered : filtered.map(trimPlayer);
        },
      });
    },
  }),
  defineTool({
    name: "add_player",
    title: "Add player",
    description:
      "Add one player at the next starting rank. All 7 types (team types: then set_team_members). After round 1: start rating frozen at entry; Swiss: missedRounds [{roundNumber, result: ZERO_POINT_BYE|HALF_POINT_BYE|BYE}] stores missed completed rounds as byes; RR/WAM/KO: added, answers a notice (not paired automatically). Only name is required.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: addPlayerSchema,
    rest: [{ method: "POST", path: PLAYERS }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof addPlayerSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(PLAYERS, { id }), body })),
  }),
  defineTool({
    name: "add_players_bulk",
    title: "Add players in bulk",
    description:
      "Add many players in one call (same fields as add_player, appended in the given order). All 7 types. Returns { imported }.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: addPlayersBulkSchema,
    rest: [{ method: "POST", path: `${PLAYERS}/bulk` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof addPlayersBulkSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(`${PLAYERS}/bulk`, { id }), body })),
  }),
  defineTool({
    name: "update_player",
    title: "Update player",
    description:
      "Edit a player: only the given fields change (reads the player, merges, PUTs the full form; last write wins). refreezeAtStart overwrites the frozen start rating. FIDE mode: rating/title edits after round 1 need breakGlass. All 7 types.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: updatePlayerSchema,
    rest: [
      { method: "GET", path: PLAYERS },
      { method: "PUT", path: PLAYER },
    ],
    annotations: IDEMPOTENT_WRITE,
    handler: async (args: z.infer<typeof updatePlayerSchema>, ctx) => {
      const { tournamentId: id, playerId: pid, breakGlass: glass, ...patch } = args;
      const listRes = await ctx.callApi({ method: "GET", path: fill(PLAYERS, { id }) });
      if (!listRes.ok || listRes.bodyKind !== "json") return apiResult(listRes);
      const rows = Array.isArray(listRes.json) ? (listRes.json as unknown[]) : [];
      const current = rows.find((r): r is Obj => isObj(r) && r.id === pid);
      if (!current) {
        return errorResult(`HTTP 404: player ${pid} not found in tournament ${id}`, {
          status: 404,
          error: "playerNotFound",
          code: null,
          details: null,
        });
      }
      const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      const body = { ...playerRowToForm(current), ...defined, ...(glass ? { breakGlass: true } : {}) };
      return apiResult(
        await ctx.callApi({ method: "PUT", path: fill(PLAYER, { id, playerId: pid }), body }),
      );
    },
  }),
  defineTool({
    name: "patch_player",
    title: "Patch player flags",
    description:
      "Quick-edit one player: active (withdraw/reinstate for future rounds), group, subgroupId (null unassigns). At least one field required. Reinstating a player a move made active in another tournament of the event answers 409 PLAYER_ACTIVE_ELSEWHERE (names it): resend with acknowledge, or move them back from there. A paired WAM player keeps their group (409 WAM_GROUP_SCHEDULE_BOUND). All 7 types.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: patchPlayerSchema,
    rest: [{ method: "PATCH", path: PLAYER }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, playerId: pid, ...body }: z.infer<typeof patchPlayerSchema>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: fill(PLAYER, { id, playerId: pid }), body })),
  }),
  defineTool({
    name: "remove_player",
    title: "Remove player",
    description:
      "Permanently delete one player. Refused (409) once the player appears in any pairing; use patch_player {active:false} to withdraw instead. All 7 types. Destructive.",
    group: "players",
    profile: "lean",
    tier: "destructive",
    inputSchema: { tournamentId, playerId },
    rest: [{ method: "DELETE", path: PLAYER }],
    annotations: DESTRUCTIVE,
    handler: async (args: { tournamentId: string; playerId: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "DELETE",
          path: fill(PLAYER, { id: args.tournamentId, playerId: args.playerId }),
        }),
      ),
  }),
  defineTool({
    name: "remove_all_players",
    title: "Remove all players",
    description:
      "Permanently delete EVERY player of the tournament. Only before any pairing exists (409 otherwise). All 7 types. Destructive; returns { count }.",
    group: "players",
    profile: "lean",
    tier: "destructive",
    inputSchema: { tournamentId },
    rest: [{ method: "DELETE", path: PLAYERS }],
    annotations: DESTRUCTIVE,
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "DELETE", path: fill(PLAYERS, { id: args.tournamentId }) })),
  }),
  defineTool({
    name: "set_all_players_active",
    title: "Set all players active/inactive",
    description:
      "Set active = true/false on every player of the tournament (decides who is paired next). Reinstating skips players a move made active in another tournament of the event (patch_player asks for them). All 7 types. Returns { count, skipped: [{ id, name, tournamentId, tournamentName }] }.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: bulkActiveInput,
    rest: [{ method: "PATCH", path: `${PLAYERS}/bulk-active` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof bulkActiveInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: fill(`${PLAYERS}/bulk-active`, { id }), body })),
  }),
  defineTool({
    name: "set_seeding",
    title: "Set knockout seeding",
    description:
      "KNOCKOUT / KNOCKOUT_TEAM with koSeedingMethod MANUAL only: set the full seeding order (player ids, seed 1 first). 400 for other types or seeding methods, 409 once rounds exist.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: seedingInput,
    rest: [{ method: "PATCH", path: `${PLAYERS}/seeding` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof seedingInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: fill(`${PLAYERS}/seeding`, { id }), body })),
  }),
  defineTool({
    name: "resort_players",
    title: "Re-sort starting ranks",
    description:
      "Re-number starting ranks by rating → FIDE title → name (RATING) or randomly (RANDOM); confirmSlug = publicSlug once rounds exist. ROUND_ROBIN, RR_TEAM, WAM, KNOCKOUT, KNOCKOUT_TEAM only before round 1. sortingDisplay (RATING, pre-round-1): sort by it and save it. FIDE mode: RANDOM or a post-round-1 re-rank needs breakGlass.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: resortInput,
    rest: [{ method: "POST", path: `${PLAYERS}/resort` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof resortInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(`${PLAYERS}/resort`, { id }), body })),
  }),
  defineTool({
    name: "move_players",
    title: "Move players to another tournament",
    description:
      "Move players into another tournament of the same event, any time. A started side: 409 MOVE_SOURCE_STARTED / MOVE_DEST_STARTED, acknowledge [code] (source keeps a withdrawn row; target: late entrant, missedRounds if started; moving back reactivates the target's row, games kept). WAM: group = the group joined; a returning row already paired keeps its own (moves[].groupKept). All 7 types.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: moveInput,
    rest: [{ method: "POST", path: `${PLAYERS}/move` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof moveInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(`${PLAYERS}/move`, { id }), body })),
  }),
  defineTool({
    name: "set_player_missed_rounds",
    title: "Set a player's missed rounds",
    description:
      "Add, change or remove (result null) the byes of a late entrant in completed rounds it missed: ZERO_POINT_BYE, HALF_POINT_BYE or BYE. Swiss only (400 elsewhere); a round with a game is refused. FIDE mode: zero or the requested-bye value, else 409 (breakGlass revokes FIDE mode). Returns the changes.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: missedRoundsInput,
    rest: [{ method: "PUT", path: `${PLAYER}/missed-rounds` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, playerId: pid, ...body }: z.infer<typeof missedRoundsInput>, ctx) =>
      apiResult(
        await ctx.callApi({ method: "PUT", path: fill(`${PLAYER}/missed-rounds`, { id, playerId: pid }), body }),
      ),
  }),
  defineTool({
    name: "update_ratings_from_list",
    title: "Update ratings from rating list",
    description:
      "Refresh live player ratings (DWZ or FIDE) from an imported rating list (ratingListId from list_rating_lists). The frozen start ratings used for pairing stay unchanged. All 7 types.",
    group: "players",
    profile: "lean",
    tier: "write",
    inputSchema: updateRatingsInput,
    rest: [{ method: "POST", path: `${PLAYERS}/update-ratings` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof updateRatingsInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(`${PLAYERS}/update-ratings`, { id }), body })),
  }),
  defineTool({
    name: "reset_rating_snapshot",
    title: "Reset rating snapshot",
    description:
      "Clear every player's frozen start rating so it is re-captured when round 1 is generated. Only before any round exists (409 otherwise). All 7 types. Destructive; returns { count }.",
    group: "players",
    profile: "lean",
    tier: "destructive",
    inputSchema: { tournamentId },
    rest: [{ method: "POST", path: `${PLAYERS}/reset-rating-snapshot` }],
    annotations: DESTRUCTIVE,
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "POST",
          path: fill(`${PLAYERS}/reset-rating-snapshot`, { id: args.tournamentId }),
        }),
      ),
  }),
  defineTool({
    name: "get_player_dwz_history",
    title: "Get player DWZ history",
    description:
      "DWZ rating history of one tournament player from the DSB rating database (404 when the player is unknown). Read-only; any tournament type.",
    group: "players",
    profile: "lean",
    tier: "read",
    inputSchema: { tournamentId, playerId },
    rest: [{ method: "GET", path: `${PLAYER}/dwz-history` }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string; playerId: string }, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: fill(`${PLAYER}/dwz-history`, { id: args.tournamentId, playerId: args.playerId }),
        }),
      ),
  }),
];

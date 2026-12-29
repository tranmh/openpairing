// Team MCP tools (docs/plans/mcp-full-surface.md B3 "Teams"), group `teams`,
// profile `core`. They wrap `/api/tournaments/{id}/teams/**` and
// `/api/tournaments/{id}/team-registrations/**` through the loopback
// `ctx.callApi`. Teams exist only in the three team types (SWISS_TEAM,
// RR_TEAM, KNOCKOUT_TEAM); on an individual tournament the REST routes answer
// 400 (`notTeamType`) or return an empty list, and that answer is passed
// through unchanged.

import { z } from "zod";
import { teamRegistrationApprovalSchema } from "@/lib/validations/registration";
import { memberAssignmentSchema, teamCreateSchema, teamPatchSchema, teamSortSchema } from "@/lib/validations/team";
import { teamMoveSchema } from "@/lib/validations/league";
import { isoDateTime } from "@/lib/validations/match-facts";
import { fill, qs } from "../http";
import { apiResult } from "../result";
import { defineTool, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";
const TEAMS = `${T}/teams`;
const TEAM = `${T}/teams/{teamId}`;
const REGISTRATIONS = `${T}/team-registrations`;
const REGISTRATION = `${T}/team-registrations/{registrationId}`;
const FIXTURES = `${T}/fixtures`;
const MATCH = `${T}/team-matches/{matchId}`;

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const IDEMPOTENT_WRITE = { ...WRITE, idempotentHint: true } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");
const teamId = z.string().trim().min(1).describe("Team id (from list_teams)");

const createTeamInput = z.object({ tournamentId, ...teamCreateSchema.shape });
// PATCH T/teams/{teamId} parses `teamFormSchema.partial()`.
const updateTeamInput = z.object({ tournamentId, teamId, ...teamPatchSchema.shape });
const membersInput = z.object({ tournamentId, teamId, ...memberAssignmentSchema.shape });
const sortInput = z.object({ tournamentId, ...teamSortSchema.shape });
const listRegistrationsShape = {
  tournamentId,
  status: z
    .enum(["PENDING", "APPROVED", "REJECTED"])
    .optional()
    .describe("Only registrations with this status (default: all)"),
};
const reviewRegistrationInput = z.object({
  tournamentId,
  registrationId: z.string().trim().min(1).describe("Team registration id (from list_team_registrations)"),
  ...teamRegistrationApprovalSchema.shape,
});

const fixturesShape = {
  tournamentId,
  teamId: z.string().trim().min(1).optional().describe("Only this team's matches"),
};
const postponeInput = z.object({
  tournamentId,
  matchId: z.string().trim().min(1).describe("Team match id (teamPairingId from list_team_fixtures, or matches[].id from get_round)"),
  scheduledAt: isoDateTime
    .nullable()
    .describe("New date-time, ISO 8601 with offset (e.g. 2027-01-17T14:00:00+01:00); null = back to the round's date (drops the postponed marker)"),
  directorRemark: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .describe("The match's internal director remark, e.g. the reason (replaces the stored remark; null clears it; omit to keep it)"),
  acknowledge: z
    .array(z.string().max(64))
    .max(20)
    .optional()
    .describe(
      "Block codes to accept (a 409 names block.ack): POSTPONEMENT_LATER_DATE, POSTPONEMENT_SHORT_NOTICE, POSTPONEMENT_LAST_ROUND, POSTPONEMENT_PAST_NEXT_ROUND",
    ),
});
const moveTeamInput = z.object({ tournamentId, teamId, ...teamMoveSchema.shape });

export const tools: ToolDefinition[] = [
  defineTool({
    name: "list_teams",
    title: "List teams",
    description:
      "Teams of a SWISS_TEAM, RR_TEAM or KNOCKOUT_TEAM tournament by starting rank, each with its members (board order, player id/name/ratings). Empty for individual types.",
    group: "teams",
    profile: "core",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: TEAMS }],
    annotations: READ_ONLY,
    handler: async (args: { tournamentId: string }, ctx) =>
      apiResult(await ctx.callApi({ method: "GET", path: fill(TEAMS, { id: args.tournamentId }) })),
  }),
  defineTool({
    name: "create_team",
    title: "Create team",
    description:
      "Create a team (name, optional shortName) at the next starting rank. SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM only (400 notTeamType otherwise). After the start of a Swiss team event, missedRounds [{roundNumber, result: ZERO_POINT_BYE|BYE}]. Add players with add_player, then set_team_members.",
    group: "teams",
    profile: "core",
    tier: "write",
    inputSchema: createTeamInput,
    rest: [{ method: "POST", path: TEAMS }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof createTeamInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(TEAMS, { id }), body })),
  }),
  defineTool({
    name: "update_team",
    title: "Update team",
    description:
      "Rename a team or change its short name (only the given fields); active: false withdraws the team (never paired again, its played matches stay), active: true reinstates it. Team types (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM). League RR with a strike threshold (§ 8 (2)): a 409 names the treatment first; resend with acknowledge.",
    group: "teams",
    profile: "core",
    tier: "write",
    inputSchema: updateTeamInput,
    rest: [{ method: "PATCH", path: TEAM }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, teamId: tid, ...body }: z.infer<typeof updateTeamInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PATCH", path: fill(TEAM, { id, teamId: tid }), body })),
  }),
  defineTool({
    name: "delete_team",
    title: "Delete team",
    description:
      "Permanently delete a team (its players stay in the tournament, unassigned). Refused (409) once the team has been paired. Team types only. Destructive.",
    group: "teams",
    profile: "core",
    tier: "destructive",
    inputSchema: { tournamentId, teamId },
    rest: [{ method: "DELETE", path: TEAM }],
    annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    handler: async (args: { tournamentId: string; teamId: string }, ctx) =>
      apiResult(
        await ctx.callApi({ method: "DELETE", path: fill(TEAM, { id: args.tournamentId, teamId: args.teamId }) }),
      ),
  }),
  defineTool({
    name: "set_team_members",
    title: "Set team members",
    description:
      "Replace a team's roster and board order: members = [{playerId, boardNumber}], board numbers 1..n without gaps, players of this tournament not on another team (409). Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM).",
    group: "teams",
    profile: "core",
    tier: "write",
    inputSchema: membersInput,
    rest: [{ method: "PUT", path: `${TEAM}/members` }],
    annotations: IDEMPOTENT_WRITE,
    handler: async ({ tournamentId: id, teamId: tid, ...body }: z.infer<typeof membersInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "PUT", path: fill(`${TEAM}/members`, { id, teamId: tid }), body })),
  }),
  defineTool({
    name: "sort_teams",
    title: "Sort teams",
    description:
      "Re-number team starting ranks: alphabetical, rating_avg (average member rating), random, or manual (order = team ids, required). Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM). Optional sortingDisplay (rating_avg only, before round 1 only, else 409 SORT_CRITERION_PRE_R1_ONLY): sort by that rating criterion and save it as the tournament's sortingDisplay.",
    group: "teams",
    profile: "core",
    tier: "write",
    inputSchema: sortInput,
    rest: [{ method: "POST", path: `${TEAMS}/sort` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof sortInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(`${TEAMS}/sort`, { id }), body })),
  }),
  defineTool({
    name: "list_team_registrations",
    title: "List team registrations",
    description:
      "Online team registrations of a team tournament (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM), newest first, optionally filtered by status. Needs owner/collaborator access (403 for read-only arbiters).",
    group: "teams",
    profile: "core",
    tier: "read",
    inputSchema: listRegistrationsShape,
    rest: [{ method: "GET", path: REGISTRATIONS }],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof listRegistrationsShape>>, ctx) =>
      apiResult(
        await ctx.callApi({
          method: "GET",
          path: fill(REGISTRATIONS, { id: args.tournamentId }),
          query: qs({ status: args.status }),
        }),
      ),
  }),
  defineTool({
    name: "review_team_registration",
    title: "Review team registration",
    description:
      "Approve (creates the team from the registration) or reject (optional rejectionNote) a PENDING team registration; 409 if already reviewed. Team types only. Emails the registrant the decision. Approving after the start of a Swiss team event: missedRounds [{roundNumber, result: ZERO_POINT_BYE|BYE}] as in create_team.",
    group: "teams",
    profile: "core",
    tier: "write",
    inputSchema: reviewRegistrationInput,
    rest: [{ method: "PATCH", path: REGISTRATION }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, registrationId, ...body }: z.infer<typeof reviewRegistrationInput>,
      ctx,
    ) =>
      apiResult(
        await ctx.callApi({ method: "PATCH", path: fill(REGISTRATION, { id, registrationId }), body }),
      ),
  }),
  defineTool({
    name: "list_team_fixtures",
    title: "List team fixtures",
    description:
      "A team division's fixtures in calendar order: per match its id (teamPairingId, for postpone_team_match), round, teams, score, decided flag and facts (own scheduledAt, effective date and venue, postponedFrom), plus conflict notices and the division's venues; teamId = one team's matches. Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM; 400 otherwise).",
    group: "teams",
    profile: "core",
    tier: "read",
    inputSchema: fixturesShape,
    rest: [{ method: "GET", path: FIXTURES }],
    annotations: READ_ONLY,
    handler: async (args: z.infer<z.ZodObject<typeof fixturesShape>>, ctx) =>
      apiResult(
        await ctx.callApi({ method: "GET", path: fill(FIXTURES, { id: args.tournamentId }), query: qs({ teamId: args.teamId }) }),
      ),
  }),
  defineTool({
    name: "postpone_team_match",
    title: "Postpone team match",
    description:
      "Director: move an open match of a team tournament (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) to scheduledAt as a postponement (first original date kept), or null = back to the round's date. League rules (SVW WTO § 14 (6): not the last round, not past the next round; only earlier, notice) answer 409 blocks; resend with acknowledge. Refused while a postponement request is open. Mails both teams; audited.",
    group: "teams",
    profile: "core",
    tier: "write",
    inputSchema: postponeInput,
    rest: [{ method: "PATCH", path: MATCH }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, matchId, scheduledAt, directorRemark, acknowledge }: z.infer<typeof postponeInput>, ctx) => {
      const body: Record<string, unknown> =
        scheduledAt === null ? { scheduledAt: null, clearPostponement: true } : { scheduledAt, postpone: true };
      if (directorRemark !== undefined) body.directorRemark = directorRemark;
      if (acknowledge !== undefined) body.acknowledge = acknowledge;
      return apiResult(await ctx.callApi({ method: "PATCH", path: fill(MATCH, { id, matchId }), body }));
    },
  }),
  defineTool({
    name: "move_team",
    title: "Move team to another division",
    description:
      "League seasons: move a team with its members, officials and club link to another division (targetTournamentId) of the same season, to correct the placements after create_next_season (SVW WTO § 11). Only while neither division has a round (409 TEAM_MOVE_STARTED); another season: 409 TEAM_MOVE_OTHER_SEASON (not overridable). Team types; write access to both divisions; audited.",
    group: "teams",
    profile: "full",
    tier: "write",
    inputSchema: moveTeamInput,
    rest: [{ method: "POST", path: `${TEAM}/move` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, teamId: tid, ...body }: z.infer<typeof moveTeamInput>, ctx) =>
      apiResult(await ctx.callApi({ method: "POST", path: fill(`${TEAM}/move`, { id, teamId: tid }), body })),
  }),
];

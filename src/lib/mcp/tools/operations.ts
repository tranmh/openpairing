// Operations MCP tools (docs/plans/mcp-full-surface.md B3 "Operations"),
// profile `core`: online registrations, check-ins, player-submitted results,
// result disputes, the registration invite token, co-arbiters, and the user
// search that feeds add_collaborator. Thin wrappers over the REST routes; the
// routes keep every guard (tournament access, config/owner permission) and
// side effect (registration e-mails, audit entries).

import { z } from "zod";
import { addCollaboratorSchema, updateCollaboratorSchema } from "@/lib/validations/collaborator";
import { manualCheckInSchema } from "@/lib/validations/check-in";
import { disputeListQuerySchema, disputeResolutionSchema } from "@/lib/validations/dispute";
import { bulkRegistrationActionSchema, playerRegistrationApprovalSchema } from "@/lib/validations/registration";
import { resultSubmissionApprovalSchema } from "@/lib/validations/result-submission";
import { ApiCallError, type CallApiOptions } from "../api-client";
import { fill, qs } from "../http";
import { apiErrorResult, apiResult } from "../result";
import { defineTool, type McpContext, type ToolDefinition } from "../types";

const T = "/api/tournaments/{id}";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, idempotentHint: true, openWorldHint: false } as const;

const tournamentId = z.string().trim().min(1).describe("Tournament id");

type ApiReq = Omit<CallApiOptions, "auth" | "locale" | "clientIp" | "signal">;

async function call(ctx: McpContext, req: ApiReq) {
  try {
    return apiResult(await ctx.callApi(req), { restPath: req.path, restMethod: req.method });
  } catch (err) {
    if (err instanceof ApiCallError) return apiErrorResult(err);
    throw err;
  }
}

function pathOf(template: string, args: { tournamentId: string } & Record<string, unknown>): string {
  return fill(template, { ...args, id: args.tournamentId });
}

/** Registration statuses the GET route filters on (others are ignored by REST). */
const REGISTRATION_STATUSES = ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "WAITLISTED"] as const;

export const SEARCH_USERS_MAX_LIMIT = 50;

const reviewRegistrationInput = playerRegistrationApprovalSchema.extend({
  tournamentId,
  registrationId: z.string().trim().min(1).describe("Registration id from list_registrations"),
});
const bulkRegistrationsInput = bulkRegistrationActionSchema.extend({ tournamentId });
const checkInInput = manualCheckInSchema.extend({ tournamentId });
const reviewSubmissionInput = resultSubmissionApprovalSchema.extend({
  tournamentId,
  submissionId: z.string().trim().min(1).describe("Submission id from list_result_submissions"),
});
const listDisputesInput = disputeListQuerySchema.extend({ tournamentId });
const resolveDisputeInput = disputeResolutionSchema.extend({
  tournamentId,
  disputeId: z.string().trim().min(1).describe("Dispute id from list_disputes"),
});
const collaboratorId = z
  .string()
  .trim()
  .min(1)
  .describe("Collaborator record id from list_collaborators (not the user id)");
const addCollaboratorInput = addCollaboratorSchema.extend({ tournamentId });
const updateCollaboratorInput = updateCollaboratorSchema.extend({ tournamentId, collaboratorId });

type TournamentArgs = { tournamentId: string };

export const tools: ToolDefinition[] = [
  // ── Registrations ─────────────────────────────────────────────────────
  defineTool({
    name: "list_registrations",
    title: "List registrations",
    description:
      "Online player registrations of a tournament, newest first, optionally filtered by status (PENDING | APPROVED | REJECTED), with the created player when approved. Individual tournament types; team registrations use list_team_registrations. Read-only; READ_ONLY co-arbiters get 403.",
    group: "operations",
    profile: "core",
    tier: "read",
    inputSchema: {
      tournamentId,
      status: z.enum(REGISTRATION_STATUSES).optional().describe("Filter by status; omit for all"),
    },
    rest: [{ method: "GET", path: `${T}/registrations` }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs & { status?: string }, ctx) =>
      call(ctx, {
        method: "GET",
        path: pathOf(`${T}/registrations`, args),
        query: qs({ status: args.status }),
      }),
  }),
  defineTool({
    name: "review_registration",
    title: "Review registration",
    description:
      "Approve (creates the player in the tournament) or reject (optional rejectionNote) one PENDING registration. Side effect: e-mails the registrant. 409 if already reviewed. Individual types. After round 1 (Swiss): missedRounds as in add_player; FIDE mode: a bye other than zero / the requested-bye value is a 409, acknowledge [FIDE_MODE_LOCKED] revokes the mode.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: reviewRegistrationInput,
    rest: [{ method: "PATCH", path: `${T}/registrations/{registrationId}` }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, registrationId, ...body }: z.infer<typeof reviewRegistrationInput>,
      ctx,
    ) =>
      call(ctx, {
        method: "PATCH",
        path: pathOf(`${T}/registrations/{registrationId}`, { tournamentId: id, registrationId }),
        body,
      }),
  }),
  defineTool({
    name: "review_registrations_bulk",
    title: "Review registrations in bulk",
    description:
      "Approve (creates players) or reject many registrations at once by id. Side effect: e-mails every registrant. All or nothing: a refusal approves nobody. Returns { processed, status } (after round 1 also missedRounds, notice). Individual tournament types. Approving after round 1 (Swiss): one set of missedRounds for every approved entrant, as in add_players_bulk.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: bulkRegistrationsInput,
    rest: [{ method: "POST", path: `${T}/registrations/bulk` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof bulkRegistrationsInput>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(`${T}/registrations/bulk`, { tournamentId: id }), body }),
  }),

  // ── Check-ins ─────────────────────────────────────────────────────────
  defineTool({
    name: "list_check_ins",
    title: "List check-ins",
    description:
      "Check-in status of every active player (checkedIn, method, time) with totals. Any tournament type. Read-only; READ_ONLY co-arbiters get 403.",
    group: "operations",
    profile: "core",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: `${T}/check-ins` }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "GET", path: pathOf(`${T}/check-ins`, args) }),
  }),
  defineTool({
    name: "check_in_player",
    title: "Check in player",
    description:
      "Manually check a player in (method MANUAL; idempotent, an existing check-in is kept). There is no check-out. Audited. Any tournament type.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: checkInInput,
    rest: [{ method: "POST", path: `${T}/check-ins/manual` }],
    annotations: WRITE_IDEMPOTENT,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof checkInInput>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(`${T}/check-ins/manual`, { tournamentId: id }), body }),
  }),
  defineTool({
    name: "mark_absent_players",
    title: "Mark absent players",
    description:
      "Set every active player without a check-in to inactive so they are not paired. Refused (400) once any round is COMPLETED. Returns { markedInactive }. Any tournament type; undo with set_all_players_active or patch_player.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: { tournamentId },
    rest: [{ method: "POST", path: `${T}/check-ins/mark-absent` }],
    annotations: WRITE_IDEMPOTENT,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "POST", path: pathOf(`${T}/check-ins/mark-absent`, args) }),
  }),

  // ── Result submissions ────────────────────────────────────────────────
  defineTool({
    name: "list_result_submissions",
    title: "List result submissions",
    description:
      "Results submitted by players (portal/kiosk), newest first, optionally for one round, with pairing and players. Individual tournament types (team boards are entered by arbiters). Read-only.",
    group: "operations",
    profile: "core",
    tier: "read",
    inputSchema: {
      tournamentId,
      roundNumber: z.number().int().min(1).optional().describe("Only this round; omit for all"),
    },
    rest: [{ method: "GET", path: `${T}/result-submissions` }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs & { roundNumber?: number }, ctx) =>
      call(ctx, {
        method: "GET",
        path: pathOf(`${T}/result-submissions`, args),
        query: qs({ roundNumber: args.roundNumber }),
      }),
  }),
  defineTool({
    name: "review_result_submission",
    title: "Review result submission",
    description:
      "APPROVE writes the player-claimed result to the pairing; OVERRIDE writes `result` instead. Updates the round status. 409 if already reviewed. Individual tournament types.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: reviewSubmissionInput,
    rest: [{ method: "PATCH", path: `${T}/result-submissions/{submissionId}` }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, submissionId, ...body }: z.infer<typeof reviewSubmissionInput>,
      ctx,
    ) =>
      call(ctx, {
        method: "PATCH",
        path: pathOf(`${T}/result-submissions/{submissionId}`, { tournamentId: id, submissionId }),
        body,
      }),
  }),

  // ── Disputes ──────────────────────────────────────────────────────────
  defineTool({
    name: "list_disputes",
    title: "List disputes",
    description:
      "Result disputes raised by players, newest first, optionally by status (PENDING | RESOLVED | REJECTED): claimed vs current result, reason, round/board, players. Individual and team types. Read-only; READ_ONLY co-arbiters get 403.",
    group: "operations",
    profile: "core",
    tier: "read",
    inputSchema: listDisputesInput,
    rest: [{ method: "GET", path: `${T}/disputes` }],
    annotations: READ_ONLY,
    handler: async ({ tournamentId: id, status }: z.infer<typeof listDisputesInput>, ctx) =>
      call(ctx, {
        method: "GET",
        path: pathOf(`${T}/disputes`, { tournamentId: id }),
        query: qs({ status }),
      }),
  }),
  defineTool({
    name: "resolve_dispute",
    title: "Resolve dispute",
    description:
      "Close a result dispute with a resolution note. RESOLVED writes finalResult to the game (individual pairing or team board, recomputing the match score); REJECTED leaves the result. Individual and team types. Audited.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: resolveDisputeInput,
    rest: [{ method: "PATCH", path: `${T}/disputes/{disputeId}` }],
    annotations: WRITE,
    handler: async (
      { tournamentId: id, disputeId, ...body }: z.infer<typeof resolveDisputeInput>,
      ctx,
    ) =>
      call(ctx, {
        method: "PATCH",
        path: pathOf(`${T}/disputes/{disputeId}`, { tournamentId: id, disputeId }),
        body,
      }),
  }),

  // ── Invite token ──────────────────────────────────────────────────────
  defineTool({
    name: "create_invite_token",
    title: "Create invite token",
    description:
      "Create or rotate the tournament's registration invite token (returns { registrationToken }). Rotating invalidates previously shared invite links. Needs config permission. Any tournament type.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: { tournamentId },
    rest: [{ method: "POST", path: `${T}/invite-token` }],
    annotations: WRITE,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "POST", path: pathOf(`${T}/invite-token`, args) }),
  }),
  defineTool({
    name: "revoke_invite_token",
    title: "Revoke invite token",
    description:
      "Remove the registration invite token so existing invite links stop working. Needs config permission. Any tournament type.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: { tournamentId },
    rest: [{ method: "DELETE", path: `${T}/invite-token` }],
    annotations: WRITE_IDEMPOTENT,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "DELETE", path: pathOf(`${T}/invite-token`, args) }),
  }),

  // ── Collaborators ─────────────────────────────────────────────────────
  defineTool({
    name: "list_collaborators",
    title: "List collaborators",
    description:
      "Co-arbiters of a tournament: collaborator id, user (id, name, email) and permission (FULL | OPERATIONS). Read-only; READ_ONLY co-arbiters get 403.",
    group: "operations",
    profile: "core",
    tier: "read",
    inputSchema: { tournamentId },
    rest: [{ method: "GET", path: `${T}/collaborators` }],
    annotations: READ_ONLY,
    handler: async (args: TournamentArgs, ctx) =>
      call(ctx, { method: "GET", path: pathOf(`${T}/collaborators`, args) }),
  }),
  defineTool({
    name: "add_collaborator",
    title: "Add collaborator",
    description:
      "Add an arbiter/admin account (userId from search_users) as co-arbiter with FULL or OPERATIONS permission. Owner only; 409 if already added. Audited.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: addCollaboratorInput,
    rest: [{ method: "POST", path: `${T}/collaborators` }],
    annotations: WRITE,
    handler: async ({ tournamentId: id, ...body }: z.infer<typeof addCollaboratorInput>, ctx) =>
      call(ctx, { method: "POST", path: pathOf(`${T}/collaborators`, { tournamentId: id }), body }),
  }),
  defineTool({
    name: "update_collaborator",
    title: "Update collaborator",
    description: "Change a co-arbiter's permission (FULL | OPERATIONS). Owner only. Audited.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: updateCollaboratorInput,
    rest: [{ method: "PUT", path: `${T}/collaborators/{collaboratorId}` }],
    annotations: WRITE_IDEMPOTENT,
    handler: async (
      { tournamentId: id, collaboratorId: cid, ...body }: z.infer<typeof updateCollaboratorInput>,
      ctx,
    ) =>
      call(ctx, {
        method: "PUT",
        path: pathOf(`${T}/collaborators/{collaboratorId}`, { tournamentId: id, collaboratorId: cid }),
        body,
      }),
  }),
  defineTool({
    name: "remove_collaborator",
    title: "Remove collaborator",
    description:
      "Remove a co-arbiter from the tournament (owner, or the collaborator removing themself). The user account is untouched. Audited.",
    group: "operations",
    profile: "core",
    tier: "write",
    inputSchema: { tournamentId, collaboratorId },
    rest: [{ method: "DELETE", path: `${T}/collaborators/{collaboratorId}` }],
    annotations: WRITE,
    handler: async (args: TournamentArgs & { collaboratorId: string }, ctx) =>
      call(ctx, { method: "DELETE", path: pathOf(`${T}/collaborators/{collaboratorId}`, args) }),
  }),

  // ── User search ───────────────────────────────────────────────────────
  defineTool({
    name: "search_users",
    title: "Search users",
    description:
      "Find arbiter/admin accounts by name or e-mail (case-insensitive) to pass to add_collaborator. Returns { entries: [{id, name, email}], total }; the caller is always excluded. q shorter than 2 chars returns nothing. Paged by limit (≤ 50) and offset.",
    group: "operations",
    profile: "core",
    tier: "read",
    inputSchema: {
      q: z.string().trim().min(2).describe("Name or e-mail fragment (≥ 2 chars)"),
      limit: z.number().int().min(1).max(SEARCH_USERS_MAX_LIMIT).optional().describe("Page size, default 10"),
      offset: z.number().int().min(0).optional().describe("Rows to skip, default 0"),
      excludeIds: z
        .array(z.string().trim().min(1))
        .max(500)
        .optional()
        .describe("User ids to leave out (e.g. existing collaborators)"),
    },
    rest: [{ method: "GET", path: "/api/users/search" }],
    annotations: READ_ONLY,
    handler: async (args: { q: string; limit?: number; offset?: number; excludeIds?: string[] }, ctx) =>
      call(ctx, {
        method: "GET",
        path: "/api/users/search",
        query: qs({
          q: args.q,
          limit: args.limit,
          offset: args.offset,
          // The route reads one comma-separated value.
          excludeIds: args.excludeIds && args.excludeIds.length > 0 ? args.excludeIds.join(",") : undefined,
        }),
      }),
  }),
];

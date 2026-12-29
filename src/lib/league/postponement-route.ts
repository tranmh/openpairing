/**
 * The transaction bodies of the postponement routes (docs/plans/team-leagues.md,
 * Phase 3), shared by the director's routes
 * (`/api/tournaments/[id]/team-matches/[matchId]/postponements`,
 * `/api/tournaments/[id]/postponements/[requestId]`) and a team official's
 * (Phase 5: `/api/league/teams/[teamId]/matches/[matchId]/postponements[/requestId]`).
 * The actor decides what is allowed (`PostponementActor`, the pure rules of
 * postponement.ts); a team official accepts no block (`acks` empty). Route
 * helper: refusals exit, rolling the transaction back.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { blocked, exit } from "@/lib/api/route";
import { db } from "@/lib/db";
import { isLineupDivision } from "./lineup-mode";
import { struckMatchRefusal } from "./struck-matches";
import { logAudit, type Actor } from "@/lib/audit";
import type { BlockInstance } from "@/lib/blocks/response";
import { effectiveDateOf, isDecided, lockMatch } from "./match-facts-apply";
import { answerBlocks, auditAcceptedBlocks, leagueNotFound, requireFactsDivision, type FactsDivision } from "./match-facts-route";
import {
  originalDate,
  postponementRuleBlocks,
  postponementTransition,
  requestRefusal,
  requestingTeam,
  type PostponementAction,
  type PostponementActor,
} from "./postponement";
import {
  applyApprovedDate,
  createRequest,
  hasOpenRequest,
  loadPostponementSchedule,
  POSTPONEMENT_SELECT,
  postponementJson,
  requestUpdate,
} from "./postponement-apply";
import type { PostponementMailEvent } from "./postponement-mail";

/** The mail of an action (withdraw: none). */
const POSTPONEMENT_MAIL_EVENT: Record<PostponementAction, PostponementMailEvent | null> = {
  consent: "consented",
  decline: "declined",
  approve: "approved",
  refuse: "refused",
  withdraw: null,
};

type Tx = Prisma.TransactionClient;

/**
 * A team official's postponement routes run only in a division in league
 * mode, like the captain's report and lineup routes (Phase 5 review m10:
 * the captain workflow is one scope) — outside it 409 `reportNotLeagueMode`
 * and the director asks for the team (the Phase 3 routes). Then the facts
 * division (`requireFactsDivision`).
 */
export async function requireOfficialPostponementDivision(tournamentId: string): Promise<FactsDivision> {
  const t = await db.tournament.findUnique({ where: { id: tournamentId }, select: { type: true, leagueLineups: true } });
  if (t && !isLineupDivision(t)) {
    const tL = await getTranslations("leagueApi");
    return exit(NextResponse.json({ error: tL("report.reportNotLeagueMode"), code: "reportNotLeagueMode" }, { status: 409 }));
  }
  return requireFactsDivision(tournamentId);
}

/**
 * A postponement request as a team official reads it (Phase 5 review m11):
 * the names of who asked, consented and decided, never their user ids.
 */
export function officialPostponementJson(j: ReturnType<typeof postponementJson>) {
  const name = (u: { name: string } | null) => (u ? { name: u.name } : null);
  return { ...j, requestedBy: name(j.requestedBy), consentBy: name(j.consentBy), decidedBy: name(j.decidedBy) };
}

/** A new request for `matchId` (the match's round lock first). */
export async function requestPostponementTx(
  tx: Tx,
  input: {
    division: FactsDivision;
    matchId: string;
    roundId: string;
    actor: PostponementActor;
    proposedAt: Date;
    /** The date as the request spelled it (the activity log keeps it). */
    proposedAtText: string;
    reason: string | null;
    userId: string | null;
    auditActor: Actor;
    now: Date;
  },
) {
  const id = input.division.id;
  const match = await lockMatch(tx, id, input.matchId, input.roundId);
  if (!match) return leagueNotFound("matchNotFound");
  const refusal = requestRefusal({
    match: { homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId },
    decided: isDecided(match),
    openRequest: await hasOpenRequest(tx, input.matchId),
    actor: input.actor,
  });
  if (refusal) blocked(refusal, id);
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match is never played.
  const struck = await struckMatchRefusal(tx, id, match);
  if (struck) blocked(struck, id);
  const currentAt = await effectiveDateOf(tx, id, match);
  const row = await createRequest(tx, {
    tournamentId: id,
    teamPairingId: input.matchId,
    proposedAt: input.proposedAt,
    previousAt: currentAt,
    reason: input.reason,
    requestedByTeamId: requestingTeam(input.actor),
    requestedById: input.userId,
  });
  await logAudit(
    {
      tournamentId: id,
      actor: input.auditActor,
      type: "SCHEDULE_UPDATED",
      entity: { type: "teamPairing", id: input.matchId },
      after: { postponementRequestId: row.id, proposedAt: input.proposedAtText, reason: input.reason },
      meta: {
        postponement: "requested",
        roundNumber: match.round.roundNumber,
        ...(input.actor.kind === "teamOfficial" ? { teamId: input.actor.teamId } : {}),
      },
    },
    tx,
  );
  const ruleBlocks = postponementRuleBlocks({
    rules: input.division.rules,
    originalAt: originalDate(match, currentAt),
    proposedAt: input.proposedAt,
    now: input.now,
    schedule: await loadPostponementSchedule(tx, input.division, match.round.roundNumber),
  }).map((b) => b.code);
  return { request: postponementJson(row), ruleBlocks, mail: { from: currentAt, to: input.proposedAt } };
}

/** An action on a request (the match's round lock first); `moved` = the match got the new date. */
export async function actOnPostponementTx(
  tx: Tx,
  input: {
    division: FactsDivision;
    requestId: string;
    matchId: string;
    roundId: string;
    action: PostponementAction;
    note: string | null;
    acks: ReadonlySet<string>;
    actor: PostponementActor;
    userId: string | null;
    auditActor: Actor;
    now: Date;
  },
) {
  const id = input.division.id;
  const { action, actor, now } = input;
  const match = await lockMatch(tx, id, input.matchId, input.roundId);
  if (!match) return leagueNotFound("matchNotFound");
  const current = await tx.postponementRequest.findFirst({ where: { id: input.requestId, tournamentId: id }, select: POSTPONEMENT_SELECT });
  if (!current) return leagueNotFound("postponementNotFound");
  const sides = { homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId };
  const next = postponementTransition(current, sides, action, actor);
  if (!next.ok) blocked(next.block, id);
  const transition = next as Extract<typeof next, { ok: true }>;
  // League WTO port, phase 5: no consent to / approval of moving a struck match.
  if (action === "consent" || action === "approve") {
    const struck = await struckMatchRefusal(tx, id, match);
    if (struck) blocked(struck, id);
  }

  const blocks: BlockInstance[] = [];
  let currentAt: Date | null = null;
  if (action === "approve") {
    if (isDecided(match)) {
      blocked({ code: "POSTPONEMENT_MATCH_DECIDED", error: { ns: "leagueApi", key: "postponementMatchDecided" } }, id);
    }
    currentAt = await effectiveDateOf(tx, id, match);
    blocks.push(
      ...transition.blocks,
      ...postponementRuleBlocks({
        rules: input.division.rules,
        originalAt: originalDate(match, currentAt),
        proposedAt: current.proposedAt,
        now,
        schedule: await loadPostponementSchedule(tx, input.division, match.round.roundNumber),
      }),
    );
  }
  const accepted = answerBlocks(blocks, actor.kind === "director" ? input.acks : new Set<string>(), id);
  const updated = await tx.postponementRequest.update({
    where: { id: input.requestId },
    data: requestUpdate({
      action,
      status: transition.status,
      userId: input.userId,
      note: input.note,
      now,
      blocksAccepted: accepted.map((b) => b.code),
    }),
    select: POSTPONEMENT_SELECT,
  });
  const moved = action === "approve" ? await applyApprovedDate(tx, match, { currentAt, newAt: current.proposedAt, now }) : null;
  await auditAcceptedBlocks(tx, { tournamentId: id, actor: input.auditActor, accepted, action: "approvePostponement", teamPairingId: match.id });
  await logAudit(
    {
      tournamentId: id,
      actor: input.auditActor,
      type: "SCHEDULE_UPDATED",
      entity: { type: "teamPairing", id: match.id },
      before: { status: current.status, scheduledAt: match.scheduledAt },
      after: { status: transition.status, ...(moved ?? {}) },
      meta: {
        postponement: action,
        postponementRequestId: input.requestId,
        roundNumber: match.round.roundNumber,
        ...(actor.kind === "teamOfficial" ? { teamId: actor.teamId } : {}),
      },
    },
    tx,
  );
  return {
    json: postponementJson(updated),
    moved: moved ? { at: current.proposedAt, sides } : null,
    // League WTO port, phase 7: the mail of this step (`sendPostponementMails`, after the commit).
    mail: { event: POSTPONEMENT_MAIL_EVENT[action], from: currentAt ?? current.previousAt, to: current.proposedAt },
  };
}

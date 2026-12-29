/**
 * The reads and writes of the postponement routes (docs/plans/team-leagues.md,
 * Phase 3) inside their transaction, after the match's round lock
 * (`lockMatch`). The decisions are `postponement.ts`; no audit here.
 */
import type { Prisma, PostponementStatus } from "@/generated/prisma/client";
import { isRoundRobinSystem } from "@/lib/tournament-types";
import {
  OPEN_POSTPONEMENT_STATUSES,
  postponedMatchColumns,
  rulesNeedSchedule,
  type PostponementAction,
  type PostponementRules,
  type PostponementSchedule,
} from "./postponement";
import { isMatchDecided, type DecidedRoundStatus } from "./match-decided";

type Tx = Prisma.TransactionClient;

/** A request as the routes answer it. */
export const POSTPONEMENT_SELECT = {
  id: true,
  teamPairingId: true,
  status: true,
  proposedAt: true,
  previousAt: true,
  reason: true,
  requestedByTeamId: true,
  consentNote: true,
  consentAt: true,
  decisionNote: true,
  decidedAt: true,
  blocksAccepted: true,
  createdAt: true,
  updatedAt: true,
  requestedBy: { select: { id: true, name: true } },
  consentBy: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.PostponementRequestSelect;

export type PostponementRow = Prisma.PostponementRequestGetPayload<{ select: typeof POSTPONEMENT_SELECT }>;

/** Whether the match has a request still waiting for a decision. */
export async function hasOpenRequest(tx: Tx, teamPairingId: string): Promise<boolean> {
  const n = await tx.postponementRequest.count({
    where: { teamPairingId, status: { in: [...OPEN_POSTPONEMENT_STATUSES] } },
  });
  return n > 0;
}

export async function createRequest(
  tx: Tx,
  input: {
    tournamentId: string;
    teamPairingId: string;
    proposedAt: Date;
    previousAt: Date | null;
    reason: string | null;
    requestedByTeamId: string | null;
    requestedById: string | null;
  },
): Promise<PostponementRow> {
  return tx.postponementRequest.create({ data: { ...input, status: "REQUESTED" }, select: POSTPONEMENT_SELECT });
}

/** The columns of a request after `action` (who, when, the note, the accepted blocks). */
export function requestUpdate(input: {
  action: PostponementAction;
  status: PostponementStatus;
  userId: string | null;
  note: string | null;
  now: Date;
  blocksAccepted: readonly string[];
}): Prisma.PostponementRequestUncheckedUpdateInput {
  const { action, status, userId, note, now } = input;
  if (action === "consent" || action === "decline") {
    return { status, consentById: userId, consentAt: now, consentNote: note };
  }
  if (action === "approve" || action === "refuse") {
    return { status, decidedById: userId, decidedAt: now, decisionNote: note, blocksAccepted: [...input.blocksAccepted] };
  }
  // A withdrawal records who withdrew (review finding 9).
  return { status, decidedById: userId, decidedAt: now, decisionNote: note };
}

/**
 * Close the open requests of the round's matches that are decided now
 * (`isMatchDecided`: played at the board, or the round completed) — status
 * CLOSED (review finding 9: a request of a match played meanwhile stayed
 * open). Called by the team result writers under the round lock, after the
 * round's status was written (`enterTeamResultsTx`, `forceCompleteRoundTx`).
 * Returns how many were closed.
 */
export async function closeRequestsOfDecidedMatches(
  tx: Pick<Tx, "postponementRequest">,
  roundId: string,
  roundStatus: DecidedRoundStatus,
  now: Date = new Date(),
): Promise<number> {
  const open = await tx.postponementRequest.findMany({
    where: { teamPairing: { roundId }, status: { in: [...OPEN_POSTPONEMENT_STATUSES] } },
    select: { id: true, teamPairing: { select: { reportStatus: true, boardPairings: { select: { result: true, blackPlayerId: true } } } } },
  });
  const ids = open.filter((r) => isMatchDecided(r.teamPairing, roundStatus)).map((r) => r.id);
  if (ids.length === 0) return 0;
  await tx.postponementRequest.updateMany({ where: { id: { in: ids } }, data: { status: "CLOSED", decidedAt: now } });
  return ids.length;
}

/** An approved request moves the match (the first original date is kept). */
export async function applyApprovedDate(
  tx: Tx,
  match: { id: string; postponedFrom: Date | null },
  input: { currentAt: Date | null; newAt: Date; now: Date },
): Promise<ReturnType<typeof postponedMatchColumns>> {
  const data = postponedMatchColumns({ currentAt: input.currentAt, postponedFrom: match.postponedFrom, newAt: input.newAt, now: input.now });
  await tx.teamPairing.update({ where: { id: match.id }, data });
  return data;
}

/** The requests as JSON (dates as ISO strings). */
export function postponementJson(r: PostponementRow) {
  return {
    ...r,
    proposedAt: r.proposedAt.toISOString(),
    previousAt: r.previousAt?.toISOString() ?? null,
    consentAt: r.consentAt?.toISOString() ?? null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/**
 * Where a match of round `roundNumber` stands in the schedule for SVW WTO
 * § 14 (6) (league WTO port, phase 7): the division's last round (its planned
 * rounds, else its highest round) and the next round's day (`RoundSchedule`).
 * Null — nothing read — when the division judges neither rule.
 */
export async function loadPostponementSchedule(
  tx: Pick<Tx, "tournament" | "round" | "roundSchedule">,
  division: { id: string; type: string; rules: PostponementRules },
  roundNumber: number,
): Promise<PostponementSchedule | null> {
  if (!rulesNeedSchedule(division.rules)) return null;
  // A round robin writes its schedule in one go: its highest round is the
  // last; a Swiss / knockout division has its planned rounds.
  const [t, highest, next] = await Promise.all([
    tx.tournament.findUnique({ where: { id: division.id }, select: { rounds: true } }),
    tx.round.findFirst({ where: { tournamentId: division.id }, orderBy: { roundNumber: "desc" }, select: { roundNumber: true } }),
    tx.roundSchedule.findUnique({ where: { tournamentId_roundNumber: { tournamentId: division.id, roundNumber: roundNumber + 1 } }, select: { dateTime: true } }),
  ]);
  const planned = t?.rounds && t.rounds > 0 ? t.rounds : null;
  const lastRoundNumber = isRoundRobinSystem(division.type) ? (highest?.roundNumber ?? planned) : (planned ?? highest?.roundNumber ?? null);
  return { roundNumber, lastRoundNumber, nextRoundAt: next?.dateTime ?? null };
}

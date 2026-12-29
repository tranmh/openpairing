/**
 * The rows of the match report (docs/plans/team-leagues.md, Phase 5): the
 * match as a report decision reads it, the report columns, the captains'
 * disputes (`ResultDispute` rows raised by a user), the director's official
 * score per board, the approval of a director's own entry, and the trail of a
 * match (its report entries of the audit log). Writers take the transaction
 * client and run under the match's round lock (the caller takes it first:
 * `lockRoundForEntry` / `lockRoundForResultWrite`); they write no audit of
 * their own except `logReport`, which the routes call.
 *
 * Results are never written here: a report's results go through the result
 * entry (`enterTeamResultsTx`, src/lib/results/entry.ts) like a director's.
 */
import type { GameResult, LineupSide, Prisma } from "@/generated/prisma/client";
import { logAudit, type Actor } from "@/lib/audit";
import { loadRoundBoardPairings, recomputeAffectedTeamMatchScores, writeRoundStatus } from "@/lib/results/apply";
import { TEAM_RESULT_PAIRING_INCLUDE } from "@/lib/results/entry";
import { teamRoundStatusAfterEntry } from "@/lib/results/round-status";
import type { RoundStatus } from "@/generated/prisma/client";
import { countOpenLeagueMatches } from "./awaiting-lineups";
import { loadStruckTeamsOfRound } from "./struck-matches";
import { closeRequestsOfDecidedMatches } from "./postponement-apply";
import type { ReportAction, ReportSide, ReportState, ReportStatus } from "./match-report";
import { reportResolutionValue, type ReportResolutionCode } from "./dispute-resolution";
import { everyBoardHasResult } from "./match-decided";

type Tx = Prisma.TransactionClient;

/** The match as a report decision and the captain / director views read it. */
export const REPORT_MATCH_SELECT = {
  id: true,
  roundId: true,
  homeTeamId: true,
  awayTeamId: true,
  scheduledAt: true,
  reportStatus: true,
  reportedById: true,
  reportedSide: true,
  reportedAt: true,
  reportLate: true,
  confirmedById: true,
  confirmedAt: true,
  approvedById: true,
  approvedAt: true,
  homeScore: true,
  awayScore: true,
  round: { select: { roundNumber: true, status: true, tournamentId: true, koTiebreakStage: true } },
  // `active`: a struck team's match takes no report (league WTO port, phase 5).
  homeTeam: { select: { id: true, name: true, leagueClubId: true, active: true } },
  awayTeam: { select: { id: true, name: true, leagueClubId: true, active: true } },
  boardPairings: {
    select: {
      id: true,
      boardNumber: true,
      result: true,
      officialResult: true,
      whitePlayerId: true,
      blackPlayerId: true,
      whiteIsHome: true,
      whitePlayer: { select: { name: true } },
      blackPlayer: { select: { name: true } },
    },
    orderBy: { boardNumber: "asc" },
  },
} as const satisfies Prisma.TeamPairingSelect;

export type ReportMatch = Prisma.TeamPairingGetPayload<{ select: typeof REPORT_MATCH_SELECT }>;

/** The match of a tournament (null: not a match of it). */
export function readReportMatch(client: Pick<Tx, "teamPairing">, tournamentId: string, matchId: string): Promise<ReportMatch | null> {
  return client.teamPairing.findFirst({ where: { id: matchId, round: { tournamentId } }, select: REPORT_MATCH_SELECT });
}

/** The side a team plays in a match (null: neither). */
export function sideOfTeam(match: { homeTeamId: string; awayTeamId: string | null }, teamId: string): ReportSide | null {
  if (match.homeTeamId === teamId) return "HOME";
  if (match.awayTeamId === teamId) return "AWAY";
  return null;
}

export function reportStateOf(match: Pick<ReportMatch, "reportStatus" | "reportedSide" | "reportedById" | "confirmedById">): ReportState {
  return {
    status: match.reportStatus as ReportStatus,
    reportedSide: match.reportedSide as ReportSide | null,
    reportedById: match.reportedById,
    confirmedById: match.confirmedById,
  };
}

/** Whether every id names a board of the match. */
export function boardsOfMatch(match: Pick<ReportMatch, "boardPairings">, ids: readonly string[]): boolean {
  const own = new Set(match.boardPairings.map((b) => b.id));
  return ids.every((id) => own.has(id));
}

/** Whether every board of the match has a result once `results` are written (or as it stands without them). */
export function boardsCompleteAfter(
  match: Pick<ReportMatch, "boardPairings">,
  results: readonly { boardPairingId: string; result: GameResult }[] = [],
): boolean {
  const next = new Map(results.map((r) => [r.boardPairingId, r.result] as const));
  return match.boardPairings.length > 0 && match.boardPairings.every((b) => (next.get(b.id) ?? b.result) !== "NOT_PLAYED");
}

/** Writes the report columns of a decided transition (`reportColumns`). */
export async function writeReportColumns(tx: Pick<Tx, "teamPairing">, matchId: string, data: Prisma.TeamPairingUpdateInput): Promise<void> {
  await tx.teamPairing.update({ where: { id: matchId }, data });
}

/**
 * A report that decides its match now (CONFIRMED / APPROVED of a no-show)
 * closes the match's open postponement request, as a result entry does
 * (`closeRequestsOfDecidedMatches`).
 */
export async function closeRequestsAfterReport(tx: Pick<Tx, "postponementRequest">, roundId: string, roundStatus: string): Promise<void> {
  await closeRequestsOfDecidedMatches(tx, roundId, roundStatus);
}

/**
 * After a report step that ends a match's wait (a captain's confirmation, the
 * director's approval, a dispute decided — Phase 5 review M1): the round
 * completes when no board is open and no league match holds it any more
 * (`teamRoundStatusAfterEntry` with `countOpenLeagueMatches`), and the
 * postponement requests of the matches decided now are closed. A round that
 * stays open is not written (its IN_PROGRESS came from the entry). Under the
 * round lock; `lockedStatus` is the status the lock returned. Returns whether
 * this step completed the round (the caller syncs the tournament status and
 * announces the next round after the commit).
 */
export async function completeRoundAfterReport(
  tx: Tx,
  roundId: string,
  lockedStatus: RoundStatus,
): Promise<boolean> {
  if (lockedStatus === "COMPLETED") return false;
  // League WTO port, phase 5: a struck team's matches hold nothing open.
  const struck = await loadStruckTeamsOfRound(tx, roundId);
  const boards = await loadRoundBoardPairings(tx, roundId, struck);
  const open = await countOpenLeagueMatches(tx, roundId, true, struck);
  const status = teamRoundStatusAfterEntry(lockedStatus, boards, open);
  if (status !== "COMPLETED") return false;
  await writeRoundStatus(tx, roundId, status);
  await closeRequestsOfDecidedMatches(tx, roundId, status);
  return true;
}

/** A captain's dispute: one `ResultDispute` per disputed board, raised by the user for their side. */
export async function createCaptainDisputes(
  tx: Pick<Tx, "resultDispute">,
  input: { boards: readonly { boardPairingId: string; claimedResult: GameResult }[]; reason: string; userId: string; side: ReportSide },
): Promise<number> {
  await tx.resultDispute.createMany({
    data: input.boards.map((b) => ({
      boardPairingId: b.boardPairingId,
      claimedResult: b.claimedResult,
      reason: input.reason,
      raisedByUserId: input.userId,
      raisedBySide: input.side as LineupSide,
    })),
  });
  return input.boards.length;
}

/**
 * The captains' open disputes of a match are settled by the director's
 * decision on the match (an approval, a correction, a direct entry): status
 * RESOLVED with the resolution code (`dispute-resolution.ts`, translated on
 * display — review m13), the director as resolver. Portal disputes of players
 * (`raisedByPlayerId`) are left to the disputes page.
 */
export async function settleCaptainDisputes(
  tx: Pick<Tx, "resultDispute">,
  matchIds: readonly string[],
  input: { userId: string | null; now: Date; resolution: ReportResolutionCode },
): Promise<number> {
  if (matchIds.length === 0) return 0;
  const res = await tx.resultDispute.updateMany({
    where: { status: "PENDING", raisedByUserId: { not: null }, boardPairing: { teamPairingId: { in: [...matchIds] } } },
    data: { status: "RESOLVED", resolvedAt: input.now, resolvedByUserId: input.userId, resolution: reportResolutionValue(input.resolution) },
  });
  return res.count;
}

/** A match whose report a director's entry changed. */
export interface DirectorEntryReportChange {
  id: string;
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  before: ReportStatus;
  after: ReportStatus;
}

/**
 * A director's own result entry in a division in league mode (the rounds
 * PATCH, the report route's corrections): every match of the written boards
 * whose boards are all decided now goes straight to APPROVED
 * (`reportTransition`, director `enter`; the director approving), its
 * captains' open disputes settled. A match the entry left with an open board
 * (a result cleared) is not approved: its report goes back to OPEN (an
 * APPROVED report would decide a match its boards no longer do —
 * `reportDecidesMatch`). Call after the board writes, under the round lock.
 * Returns the matches whose status changed (the trail and the approval push).
 */
export async function approveMatchesOfDirectorEntry(
  tx: Pick<Tx, "teamPairing" | "resultDispute">,
  input: { roundId: string; boardIds: readonly string[]; userId: string | null; now: Date; resolution: ReportResolutionCode },
): Promise<DirectorEntryReportChange[]> {
  if (input.boardIds.length === 0) return [];
  const matches = await tx.teamPairing.findMany({
    where: { roundId: input.roundId, awayTeamId: { not: null }, boardPairings: { some: { id: { in: [...input.boardIds] } } } },
    select: { id: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, reportStatus: true, boardPairings: { select: { result: true } } },
  });
  const out: DirectorEntryReportChange[] = [];
  const approve: string[] = [];
  const reopen: string[] = [];
  for (const m of matches) {
    const complete = everyBoardHasResult(m.boardPairings);
    const after: ReportStatus = complete ? "APPROVED" : "OPEN";
    if (after === m.reportStatus) continue;
    (complete ? approve : reopen).push(m.id);
    out.push({ id: m.id, homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, homeScore: m.homeScore, awayScore: m.awayScore, before: m.reportStatus as ReportStatus, after });
  }
  if (approve.length > 0) {
    await tx.teamPairing.updateMany({
      where: { id: { in: approve } },
      data: { reportStatus: "APPROVED", approvedById: input.userId, approvedAt: input.now },
    });
  }
  if (reopen.length > 0) {
    await tx.teamPairing.updateMany({
      where: { id: { in: reopen } },
      data: OPEN_REPORT_COLUMNS,
    });
  }
  await settleCaptainDisputes(tx, matches.map((m) => m.id), input);
  return out;
}

/** The report columns of a report started over (OPEN, nobody named). */
export const OPEN_REPORT_COLUMNS = {
  reportStatus: "OPEN",
  reportedById: null,
  reportedSide: null,
  reportedAt: null,
  reportLate: false,
  confirmedById: null,
  confirmedAt: null,
  approvedById: null,
  approvedAt: null,
} as const satisfies Prisma.TeamPairingUpdateManyMutationInput;

/**
 * The official score of boards (null clears it), then the match score
 * recomputed from the scoring results (`boardScoringResult`). The result
 * played stays on the board.
 */
export async function setOfficialResults(
  tx: Tx,
  matchId: string,
  boards: readonly { boardPairingId: string; officialResult: GameResult | null }[],
): Promise<void> {
  for (const b of boards) {
    await tx.boardPairing.update({ where: { id: b.boardPairingId }, data: { officialResult: b.officialResult } });
  }
  const match = await tx.teamPairing.findMany({ where: { id: matchId }, include: TEAM_RESULT_PAIRING_INCLUDE });
  await recomputeAffectedTeamMatchScores(tx, match, boards);
}

/** The audit type of a report step (the director's activity log; the match trail reads `meta.report`). */
export function reportAuditType(action: ReportAction | "correct", override: boolean) {
  switch (action) {
    case "enter":
      return override ? "RESULT_OVERRIDDEN" : "RESULT_ENTERED";
    case "correct":
    case "official":
      return "RESULT_OVERRIDDEN";
    case "dispute":
      return "DISPUTE_OPENED";
    case "confirm":
    case "approve":
      return "RESULT_SUBMISSION_DECIDED";
  }
}

/** A step of the match trail as stored in the audit log's `meta`. */
export type ReportTrailStep = "entered" | "corrected" | "confirmed" | "disputed" | "approved" | "official";

/** One audit row of a match report step (entity `teamPairing`, `meta.report`). */
export async function logReport(
  tx: Tx,
  input: {
    tournamentId: string;
    actor: Actor;
    matchId: string;
    roundNumber: number;
    step: ReportTrailStep;
    action: ReportAction | "correct";
    override?: boolean;
    side?: ReportSide | null;
    late?: boolean;
    /** League WTO port, phase 4: a DIRECT entry, standing by rule (nobody confirmed it). */
    byRule?: boolean;
    /** League WTO port, phase 4: the director's sanction step (§ 15 (4) / § 15 (3) Satz 3). */
    sanction?: { side: "home" | "away"; kind: "ineligible" | "order"; lift: boolean; boards: number[] };
    before?: ReportStatus;
    after?: ReportStatus;
    boards?: readonly { boardPairingId: string; result?: GameResult | null; officialResult?: GameResult | null; claimedResult?: GameResult }[];
    via?: string;
  },
): Promise<void> {
  await logAudit(
    {
      tournamentId: input.tournamentId,
      actor: input.actor,
      type: reportAuditType(input.action, input.override === true),
      entity: { type: "teamPairing", id: input.matchId },
      ...(input.before !== undefined ? { before: { reportStatus: input.before } } : {}),
      ...(input.after !== undefined ? { after: { reportStatus: input.after } } : {}),
      meta: {
        report: input.step,
        roundNumber: input.roundNumber,
        ...(input.side ? { side: input.side } : {}),
        ...(input.late ? { late: true } : {}),
        ...(input.byRule ? { byRule: true } : {}),
        ...(input.sanction ? { sanction: input.sanction } : {}),
        ...(input.via ? { via: input.via } : {}),
        ...(input.boards ? { boards: input.boards } : {}),
      },
    },
    tx,
  );
}

/** One step of a match's trail as the match card shows it. */
export interface ReportTrailEntry {
  step: ReportTrailStep;
  at: string;
  by: string | null;
  side: ReportSide | null;
  late: boolean;
  /** The entry stands by rule (DIRECT mode): nobody confirmed it. */
  byRule: boolean;
}

/**
 * The trail of a match: its report steps from the audit log, oldest first,
 * with the acting user's name. Shown to the director and to the officials of
 * the two teams; nothing else of the audit log reaches a team official.
 */
export async function loadReportTrail(
  client: Pick<Tx, "tournamentAuditEvent">,
  tournamentId: string,
  matchId: string,
): Promise<ReportTrailEntry[]> {
  const rows = await client.tournamentAuditEvent.findMany({
    where: { tournamentId, entityType: "teamPairing", entityId: matchId },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true, payload: true, actor: { select: { name: true } }, actorLabel: true },
  });
  const out: ReportTrailEntry[] = [];
  for (const r of rows) {
    const meta = (r.payload as { meta?: { report?: string; side?: string; late?: boolean; byRule?: boolean } } | null)?.meta;
    if (!meta?.report) continue;
    out.push({
      step: meta.report as ReportTrailStep,
      at: r.createdAt.toISOString(),
      by: r.actor?.name ?? r.actorLabel ?? null,
      side: meta.side === "HOME" || meta.side === "AWAY" ? meta.side : null,
      late: meta.late === true,
      byRule: meta.byRule === true,
    });
  }
  return out;
}

/** The report fields of a match as JSON (who as names, resolved by the caller). */
export function reportJson(
  match: Pick<ReportMatch, "reportStatus" | "reportedSide" | "reportedAt" | "reportLate" | "confirmedAt" | "approvedAt"> & { confirmedById?: string | null },
  names: { reportedBy?: string | null; confirmedBy?: string | null; approvedBy?: string | null } = {},
) {
  return {
    status: match.reportStatus as ReportStatus,
    reportedSide: match.reportedSide as ReportSide | null,
    reportedAt: match.reportedAt?.toISOString() ?? null,
    reportedBy: names.reportedBy ?? null,
    late: match.reportLate,
    confirmedAt: match.confirmedAt?.toISOString() ?? null,
    confirmedBy: names.confirmedBy ?? null,
    // League WTO port, phase 4: confirmed by rule (report mode DIRECT) — a time, no confirmer.
    confirmedByRule: match.reportStatus === "CONFIRMED" && match.confirmedAt !== null && match.confirmedById === null,
    approvedAt: match.approvedAt?.toISOString() ?? null,
    approvedBy: names.approvedBy ?? null,
  };
}

/** The names of the users a report names (one read). */
export async function reportUserNames(
  client: Pick<Tx, "user">,
  match: Pick<ReportMatch, "reportedById" | "confirmedById" | "approvedById">,
): Promise<{ reportedBy: string | null; confirmedBy: string | null; approvedBy: string | null }> {
  const ids = [match.reportedById, match.confirmedById, match.approvedById].filter((x): x is string => !!x);
  const users = ids.length > 0 ? await client.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const name = (id: string | null) => (id ? users.find((u) => u.id === id)?.name ?? null : null);
  return { reportedBy: name(match.reportedById), confirmedBy: name(match.confirmedById), approvedBy: name(match.approvedById) };
}

/**
 * A dispute decided on the disputes page (Phase 5; review m12), for a match of
 * a division in league mode — whoever raised it (a captain or a player of the
 * portal). Under the round lock, after the dispute row and its final result
 * are written:
 *
 * - The decision changed a board (`boardChanged`): it is the director's entry
 *   on the match. With no other dispute of the match open, the report is
 *   decided like any director's entry (`approveMatchesOfDirectorEntry`:
 *   APPROVED, or OPEN when a board was cleared). With others still open, a
 *   report the other side confirmed or that waits for its answer (CONFIRMED,
 *   ENTERED) becomes DISPUTED — the result no longer is the one the captains
 *   saw, and the round waits for the director's remaining decisions.
 * - No board changed (the dispute rejected, or resolved without a result):
 *   when it was the last open dispute of a DISPUTED report, the entry stands
 *   and is approved.
 *
 * Returns the report's change, if any (the trail and the approval push).
 */
export async function settleReportOfDispute(
  tx: Pick<Tx, "teamPairing" | "resultDispute">,
  input: { matchId: string; roundId: string; userId: string | null; now: Date; boardChanged: boolean },
): Promise<DirectorEntryReportChange | null> {
  const match = await tx.teamPairing.findUnique({
    where: { id: input.matchId },
    select: { id: true, homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, reportStatus: true, boardPairings: { select: { id: true } } },
  });
  if (!match || match.awayTeamId === null) return null;
  const open = await tx.resultDispute.count({ where: { status: "PENDING", boardPairing: { teamPairingId: input.matchId } } });
  const before = match.reportStatus as ReportStatus;
  if (open > 0) {
    if (!input.boardChanged || (before !== "ENTERED" && before !== "CONFIRMED")) return null;
    await tx.teamPairing.update({ where: { id: match.id }, data: { reportStatus: "DISPUTED", confirmedById: null, confirmedAt: null } });
    return { id: match.id, homeTeamId: match.homeTeamId, awayTeamId: match.awayTeamId, homeScore: match.homeScore, awayScore: match.awayScore, before, after: "DISPUTED" };
  }
  if (!input.boardChanged && before !== "DISPUTED") return null;
  const changes = await approveMatchesOfDirectorEntry(tx, {
    roundId: input.roundId,
    boardIds: match.boardPairings.map((b) => b.id),
    userId: input.userId,
    now: input.now,
    resolution: "disputeDecided",
  });
  return changes.find((c) => c.id === input.matchId) ?? null;
}

/**
 * The route side of the match report (docs/plans/team-leagues.md, Phase 5),
 * shared by the captain's report route
 * (`POST /api/league/teams/[teamId]/matches/[matchId]/report`) and the
 * director's (`/api/tournaments/[id]/team-matches/[matchId]/report`): the
 * division check, the refusal responses (`leagueApi.report.<code>`), and the
 * transaction bodies — each takes the round lock first (src/lib/CLAUDE.md,
 * "Round lock order"), decides on the match as locked
 * (`reportTransition`), writes results only through the result entry
 * (`enterTeamResultsTx`), then the report columns and the trail
 * (`logReport`). Like lineup-route.ts this is a route helper: refusals exit.
 */
import { consumeRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { GameResult, Prisma } from "@/generated/prisma/client";
import { blocked, exit } from "@/lib/api/route";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { lockRoundForResultWrite } from "@/lib/results/apply";
import { struckMatchRefusal } from "./struck-matches";
import { enterTeamResultsTx, type RoundEntryRefusal } from "@/lib/results/entry";
import { koOutcomeChangeBlock, snapshotKoOutcome } from "@/lib/results/ko-later-round";
import { classifyChanges } from "@/lib/results/validate";
import { isTeamSystem } from "@/lib/tournament-types";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { fireMatchResult } from "@/lib/push/change";
import { sendReportAwaitsConfirmationMails, sendReportReportedMails } from "./league-mail";
import { directorSanctionTx, liftSanctionsOfMatch, recheckSameDayPartners, recordReportFindings } from "./report-findings";
import { SANCTION_REFUSALS } from "./sanctions";
import { isLineupDivision } from "./lineup-mode";
import {
  boardsHaveResults,
  disputeOnCompletedRound,
  isLateEntry,
  reportColumns,
  reportReleased,
  reportTransition,
  type ReportAction,
  type ReportActor,
  type ReportEntrySide,
  type ReportMode,
  type ReportRefusalCode,
  type ReportSide,
  type ReportStatus,
} from "./match-report";
import {
  approveMatchesOfDirectorEntry,
  boardsCompleteAfter,
  completeRoundAfterReport,
  boardsOfMatch,
  closeRequestsAfterReport,
  createCaptainDisputes,
  logReport,
  readReportMatch,
  reportStateOf,
  setOfficialResults,
  settleCaptainDisputes,
  sideOfTeam,
  writeReportColumns,
  type ReportMatch,
} from "./match-report-apply";

type Tx = Prisma.TransactionClient;

export const REPORT_DIVISION_SELECT = {
  id: true,
  name: true,
  type: true,
  leagueLineups: true,
  leagueReportEntrySide: true,
  leagueReportMode: true,
  leagueEntryWindowHours: true,
  leagueReleaseLineups: true,
  leagueReleaseResults: true,
} as const satisfies Prisma.TournamentSelect;

export type ReportDivision = Prisma.TournamentGetPayload<{ select: typeof REPORT_DIVISION_SELECT }>;

/**
 * The division of a report: a team tournament in league mode
 * (`isLineupDivision`) — the captain workflow runs where the lineups do.
 * Outside league mode the director enters results as before and no report
 * exists (`reportNotLeagueMode`).
 */
export async function requireReportDivision(id: string, client: Pick<typeof db, "tournament"> = db): Promise<ReportDivision> {
  const t = await client.tournament.findUnique({ where: { id }, select: REPORT_DIVISION_SELECT });
  const tL = await getTranslations("leagueApi");
  if (!t) return exit(NextResponse.json({ error: tL("tournamentNotFound") }, { status: 404 }));
  if (!isTeamSystem(t.type)) return exit(NextResponse.json({ error: tL("notATeamTournament") }, { status: 400 }));
  if (!isLineupDivision(t)) return exit(NextResponse.json({ error: tL("report.reportNotLeagueMode"), code: "reportNotLeagueMode" }, { status: 409 }));
  return t;
}

/** The HTTP status of a refusal: a role refusal is 403, the rest a conflict with the match's state (409). */
export function reportRefusalStatus(code: string): number {
  return code === "REPORT_ROLE" || code === "REPORT_DIRECTOR_ONLY" ? 403 : 409;
}

/** A refusal of the report workflow, translated under `leagueApi.report.<code>`. */
export async function reportRefusal(code: ReportRefusalCode | ReportRouteRefusal, params: Record<string, string | number> = {}): Promise<never> {
  const tL = await getTranslations("leagueApi");
  return exit(NextResponse.json({ error: tL(`report.${code}`, params), code }, { status: reportRefusalStatus(code) }));
}

/** The refusals of the route side (besides the state machine's). */
export const REPORT_ROUTE_REFUSALS = [
  "reportNotLeagueMode",
  "reportBoardNotInMatch",
  "reportRoundCompleted",
  "reportResultsInvalid",
  "reportAlreadyEntered",
  "reportOfficialOnOpenBoard",
  "matchNotFound",
  ...SANCTION_REFUSALS,
] as const;
export type ReportRouteRefusal = (typeof REPORT_ROUTE_REFUSALS)[number];

async function notFound(): Promise<never> {
  const tL = await getTranslations("leagueApi");
  return exit(NextResponse.json({ error: tL("matchNotFound") }, { status: 404 }));
}

/** A refusal of the result entry under the lock, as the report routes answer it. */
async function entryRefusal(refusal: RoundEntryRefusal, tournamentId: string): Promise<never> {
  switch (refusal.code) {
    case "ROUND_GONE":
      return notFound();
    case "ROUND_COMPLETED":
      return reportRefusal("reportRoundCompleted");
    case "INVALID":
      return reportRefusal("reportResultsInvalid");
    case "OVERRIDE_SEEN_UNDER_LOCK":
      return reportRefusal("reportAlreadyEntered");
    case "BLOCKED":
      return blocked(refusal.block, tournamentId);
  }
}

/**
 * Before the transaction: how many of the entry's boards change a result
 * already there (the override count `enterTeamResultsTx` checks again under
 * the lock), read on the match's own boards only. The director's
 * corrections take the auto-backup first, as the director's entry does
 * (`createAutoBackup`, RESULT_OVERRIDDEN). A captain's override is only ever
 * the correction of the own unconfirmed entry (an OPEN match with results is
 * the director's, REPORT_RESULTS_BY_DIRECTOR; a confirmed / approved one is
 * locked): no backup for it (review m14) — the trail keeps every entered
 * board (`logReport` meta).
 */
export async function backupBeforeOverride(
  tournamentId: string,
  roundNumber: number,
  matchId: string,
  results: readonly { boardPairingId: string; result: GameResult }[],
  options: { backup: boolean },
): Promise<number> {
  if (results.length === 0) return 0;
  const before = await db.boardPairing.findMany({
    where: { teamPairingId: matchId, id: { in: results.map((r) => r.boardPairingId) } },
    select: { id: true, result: true },
  });
  const changes = classifyChanges(new Map(before.map((b) => [b.id, b.result])), results.map((r) => ({ id: r.boardPairingId, result: r.result })));
  if (changes.overrideCount > 0 && options.backup) await createAutoBackup(tournamentId, "RESULT_OVERRIDDEN", roundNumber);
  return changes.overrideCount;
}

/** What a report step did, for the route's answer and its after-commit work (mail, push, status sync). */
export interface ReportOutcome {
  matchId: string;
  roundId: string;
  roundNumber: number;
  action: ReportAction | "correct";
  before: ReportStatus;
  after: ReportStatus;
  side: ReportSide | null;
  late: boolean;
  /** The round was completed by this entry (the next round is announced). */
  roundCompleted: boolean;
  wroteResults: boolean;
  /** League WTO port, phase 4: the report-time findings stored (both sides) and the § 15 (3) sanction applied now. */
  findings: number;
  sanctioned: "home" | "away" | null;
  homeTeamId: string;
  awayTeamId: string | null;
  homeName: string;
  awayName: string;
  score: string;
}

async function lockedMatch(tx: Tx, division: ReportDivision, matchId: string, roundId: string) {
  const status = await lockRoundForResultWrite(tx, roundId);
  if (status === null) return notFound();
  const match = await readReportMatch(tx, division.id, matchId);
  if (!match || match.roundId !== roundId) return notFound();
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match takes
  // no report, no result and no official score (class ii: reinstate the team).
  const struck = await struckMatchRefusal(tx, division.id, match);
  if (struck) blocked(struck, division.id);
  return { status, match };
}

type OutcomeFields = Omit<ReportOutcome, "matchId" | "roundId" | "roundNumber" | "homeTeamId" | "awayTeamId" | "homeName" | "awayName" | "score" | "findings" | "sanctioned"> &
  Partial<Pick<ReportOutcome, "findings" | "sanctioned">>;

function outcomeOf(match: ReportMatch, after: { homeScore: number; awayScore: number } | null, fields: OutcomeFields): ReportOutcome {
  const scores = after ?? match;
  return {
    findings: 0,
    sanctioned: null,
    matchId: match.id,
    roundId: match.roundId,
    roundNumber: match.round.roundNumber,
    homeTeamId: match.homeTeamId,
    awayTeamId: match.awayTeamId,
    homeName: match.homeTeam.name,
    awayName: match.awayTeam?.name ?? "",
    score: `${scores.homeScore} : ${scores.awayScore}`,
    ...fields,
  };
}

/**
 * The scheduled start the entry window counts from: the match's own date,
 * else its round's day — the date `effectiveMatchFacts` shows (the captain's
 * page computes `windowEndsAt` from the same). No date: no window.
 */
async function matchStartAt(tx: Tx, tournamentId: string, match: { scheduledAt: Date | null; round: { roundNumber: number } }): Promise<Date | null> {
  if (match.scheduledAt !== null) return match.scheduledAt;
  const day = await tx.roundSchedule.findUnique({
    where: { tournamentId_roundNumber: { tournamentId, roundNumber: match.round.roundNumber } },
    select: { dateTime: true },
  });
  return day?.dateTime ?? null;
}

async function scoresOf(tx: Tx, matchId: string) {
  return tx.teamPairing.findUniqueOrThrow({ where: { id: matchId }, select: { homeScore: true, awayScore: true } });
}

/** A captain's report step (enter, confirm, dispute) — the transaction body. */
export async function captainReportTx(
  tx: Tx,
  input: {
    division: ReportDivision;
    matchId: string;
    roundId: string;
    teamId: string;
    role: "CAPTAIN" | "DEPUTY" | "MAIL_RECIPIENT";
    userId: string;
    actor: Actor;
    body:
      | { action: "enter"; results: { boardPairingId: string; result: GameResult }[] }
      | { action: "confirm" }
      | { action: "dispute"; reason: string; boards: { boardPairingId: string; claimedResult: GameResult }[] };
    overridesBefore: number;
    now: Date;
  },
): Promise<ReportOutcome> {
  const { division, body, now } = input;
  const { status: roundStatus, match } = await lockedMatch(tx, division, input.matchId, input.roundId);
  const side = sideOfTeam(match, input.teamId);
  // A match of another team is no match of this captain: the same 404.
  if (side === null) return notFound();
  const ids = body.action === "enter" ? body.results.map((r) => r.boardPairingId) : body.action === "dispute" ? body.boards.map((b) => b.boardPairingId) : [];
  if (!boardsOfMatch(match, ids)) return reportRefusal("reportBoardNotInMatch");
  const state = reportStateOf(match);
  const actor: ReportActor = { kind: "teamOfficial", side, role: input.role, userId: input.userId };
  const mode = division.leagueReportMode as ReportMode;
  const decision = reportTransition(
    state,
    {
      entrySide: division.leagueReportEntrySide as ReportEntrySide,
      mode,
      isBye: match.awayTeamId === null,
      hasBoards: match.boardPairings.length > 0,
      complete: boardsCompleteAfter(match, body.action === "enter" ? body.results : []),
      // Results already on the boards of an OPEN report are the director's (review M2).
      resultsEntered: boardsHaveResults(match.boardPairings),
      // A knockout tiebreak sub-round is the director's (review m1).
      tiebreakRound: match.round.koTiebreakStage !== null,
    },
    body.action,
    actor,
  );
  if (!decision.ok) return reportRefusal(decision.code);
  // A completed round takes no captain step: the director reopens it (an
  // answer to an entry in a round the director forced complete included) —
  // except the dispute of a DIRECT entry standing by rule (league WTO port,
  // phase 4): it may have completed the round itself; the dispute does not
  // reopen it, the director decides.
  if (roundStatus === "COMPLETED" && !disputeOnCompletedRound(state, mode, body.action)) return reportRefusal("reportRoundCompleted");

  let roundCompleted = false;
  let late = false;
  if (body.action === "enter") {
    // The entry's own match waits for the other side's answer (ENTERED): it
    // keeps the round open (review M1) — a single captain's entry never
    // completes a round.
    const entered = await enterTeamResultsTx(tx, {
      roundId: match.roundId,
      boardResults: body.results,
      overridesBefore: input.overridesBefore,
      lineupDivision: true,
      // DIRECT: the entry stands by rule (CONFIRMED) and holds nothing.
      writtenMatchesReport: decision.status === "CONFIRMED" ? "CONFIRMED" : "ENTERED",
    });
    if (!entered.ok) return entryRefusal(entered, division.id);
    roundCompleted = entered.completed;
    late = isLateEntry(await matchStartAt(tx, division.id, match), division.leagueEntryWindowHours, now);
    // A correction of the own entry settles nothing; a fresh entry after a
    // dispute cannot happen (DISPUTED is locked for captains).
  }
  const columns = reportColumns({ ...state, reportLate: match.reportLate }, body.action, actor, decision, { userId: input.userId, now, late });
  await writeReportColumns(tx, match.id, columns);
  // League WTO port, phase 4: the rules judged with the results (§ 12 (4),
  // § 14 (3), § 12 (3), § 15 (3)) — findings, never a refusal.
  const judged = body.action === "enter" ? await recordReportFindings(tx, { tournamentId: division.id, matchId: match.id, now, writesResults: true }) : null;
  if (body.action === "dispute") {
    await createCaptainDisputes(tx, { boards: body.boards, reason: body.reason, userId: input.userId, side });
  }
  if (body.action === "confirm") {
    // A confirmed report no longer holds the round (review M1): the round
    // completes when it was the last open match; it decides its match
    // (`reportDecidesMatch`), so a postponement request still open is closed.
    roundCompleted = await completeRoundAfterReport(tx, match.roundId, roundStatus);
    if (!roundCompleted) {
      const now2 = await tx.round.findUniqueOrThrow({ where: { id: match.roundId }, select: { status: true } });
      await closeRequestsAfterReport(tx, match.roundId, now2.status);
    }
  }
  const step = body.action === "enter" ? (state.status === "ENTERED" ? "corrected" : "entered") : body.action === "confirm" ? "confirmed" : "disputed";
  await logReport(tx, {
    tournamentId: division.id,
    actor: input.actor,
    matchId: match.id,
    roundNumber: match.round.roundNumber,
    step,
    action: body.action,
    override: input.overridesBefore > 0,
    side,
    late,
    byRule: body.action === "enter" && decision.status === "CONFIRMED",
    before: state.status,
    after: decision.status,
    ...(body.action === "enter" ? { boards: body.results } : body.action === "dispute" ? { boards: body.boards } : {}),
  });
  const scores = body.action === "enter" ? await scoresOf(tx, match.id) : null;
  return outcomeOf(match, scores, {
    action: body.action,
    before: state.status,
    after: decision.status,
    side,
    late,
    roundCompleted,
    wroteResults: body.action === "enter",
    findings: judged ? judged.counts.home + judged.counts.away : 0,
    sanctioned: judged?.sanctioned ?? null,
  });
}

/**
 * The director's report step: `approve` (optionally with corrections, which
 * are a director's entry: written through the result entry, then approved)
 * or `official` (the official score of boards; the status stays).
 */
export async function directorReportTx(
  tx: Tx,
  input: {
    division: ReportDivision;
    matchId: string;
    roundId: string;
    userId: string | null;
    actor: Actor;
    body:
      | { action: "approve"; results?: { boardPairingId: string; result: GameResult }[] }
      | { action: "official"; boards: { boardPairingId: string; officialResult: GameResult | null }[] }
      | { action: "sanction"; side: "home" | "away"; lift?: boolean };
    overridesBefore: number;
    now: Date;
  },
): Promise<ReportOutcome> {
  const { division, body, now } = input;
  const { status: roundStatus, match } = await lockedMatch(tx, division, input.matchId, input.roundId);
  const state = reportStateOf(match);
  const actor: ReportActor = { kind: "director" };
  const corrections = body.action === "approve" ? (body.results ?? []) : [];
  const ids = body.action === "approve" ? corrections.map((r) => r.boardPairingId) : body.action === "official" ? body.boards.map((b) => b.boardPairingId) : [];
  if (!boardsOfMatch(match, ids)) return reportRefusal("reportBoardNotInMatch");
  const facts = {
    entrySide: division.leagueReportEntrySide as ReportEntrySide,
    mode: division.leagueReportMode as ReportMode,
    isBye: match.awayTeamId === null,
    hasBoards: match.boardPairings.length > 0,
    complete: boardsCompleteAfter(match, corrections),
  };

  if (body.action === "sanction") {
    // The director's one click (league WTO port, phase 4): the official score
    // the side's findings call for — the rules of an official score apply.
    const decision = reportTransition(state, facts, "official", actor);
    if (!decision.ok) return reportRefusal(decision.code);
    const koSnapshot = await snapshotKoOutcome(tx, match.roundId);
    const plan = await directorSanctionTx(tx, { tournamentId: division.id, matchId: match.id, side: body.side, lift: body.lift === true, userId: input.userId, now });
    if (!plan.ok) return reportRefusal(plan.code);
    const koBlock = await koOutcomeChangeBlock(tx, koSnapshot);
    if (koBlock) blocked(koBlock, division.id);
    await logReport(tx, {
      tournamentId: division.id,
      actor: input.actor,
      matchId: match.id,
      roundNumber: match.round.roundNumber,
      step: "official",
      action: "official",
      boards: plan.official,
      sanction: { side: body.side, kind: plan.kind, lift: body.lift === true, boards: plan.boards },
    });
    return outcomeOf(match, await scoresOf(tx, match.id), {
      action: "official",
      before: state.status,
      after: state.status,
      side: null,
      late: false,
      roundCompleted: false,
      wroteResults: false,
    });
  }

  if (body.action === "official") {
    const decision = reportTransition(state, facts, "official", actor);
    if (!decision.ok) return reportRefusal(decision.code);
    // An official score overlays a result played: a board still open has none.
    const open = new Set(match.boardPairings.filter((b) => b.result === "NOT_PLAYED").map((b) => b.id));
    const onOpen = body.boards.find((b) => b.officialResult !== null && open.has(b.boardPairingId));
    if (onOpen) return reportRefusal("reportOfficialOnOpenBoard", { board: match.boardPairings.find((b) => b.id === onOpen.boardPairingId)?.boardNumber ?? 0 });
    // The official score may give a knockout match another winner (FINDING-05).
    const koSnapshot = await snapshotKoOutcome(tx, match.roundId);
    await setOfficialResults(tx, match.id, body.boards);
    // A cleared official score lifts a sanction on those boards (the automatic § 15 (3) one for good).
    await liftSanctionsOfMatch(tx, match.id, body.boards, input.userId, now);
    const koBlock = await koOutcomeChangeBlock(tx, koSnapshot);
    if (koBlock) blocked(koBlock, division.id);
    await logReport(tx, {
      tournamentId: division.id,
      actor: input.actor,
      matchId: match.id,
      roundNumber: match.round.roundNumber,
      step: "official",
      action: "official",
      boards: body.boards,
    });
    return outcomeOf(match, await scoresOf(tx, match.id), {
      action: "official",
      before: state.status,
      after: state.status,
      side: null,
      late: false,
      roundCompleted: false,
      wroteResults: false,
    });
  }

  let roundCompleted = false;
  if (corrections.length > 0) {
    if (roundStatus === "COMPLETED") return reportRefusal("reportRoundCompleted");
    const decision = reportTransition(state, facts, "enter", actor);
    if (!decision.ok) return reportRefusal(decision.code);
    const entered = await enterTeamResultsTx(tx, { roundId: match.roundId, boardResults: corrections, overridesBefore: input.overridesBefore, lineupDivision: true });
    if (!entered.ok) return entryRefusal(entered, division.id);
    roundCompleted = entered.completed;
    const judged = await recordReportFindings(tx, { tournamentId: division.id, matchId: match.id, now, writesResults: true });
    const changes = await approveMatchesOfDirectorEntry(tx, { roundId: match.roundId, boardIds: ids, userId: input.userId, now, resolution: "directorCorrection" });
    const after = changes.find((c) => c.id === match.id)?.after ?? state.status;
    await logReport(tx, {
      tournamentId: division.id,
      actor: input.actor,
      matchId: match.id,
      roundNumber: match.round.roundNumber,
      step: after === "APPROVED" ? "approved" : "corrected",
      action: "correct",
      override: input.overridesBefore > 0,
      before: state.status,
      after,
      boards: corrections,
    });
    return outcomeOf(match, await scoresOf(tx, match.id), {
      action: "correct",
      before: state.status,
      after,
      side: null,
      late: false,
      roundCompleted,
      wroteResults: true,
      findings: judged.counts.home + judged.counts.away,
      sanctioned: judged.sanctioned,
    });
  }

  const decision = reportTransition(state, facts, "approve", actor);
  if (!decision.ok) return reportRefusal(decision.code);
  const columns = reportColumns({ ...state, reportLate: match.reportLate }, "approve", actor, decision, { userId: input.userId, now });
  await writeReportColumns(tx, match.id, columns);
  // The rules judged again with the season as it stands (no sanction written by an approval).
  const judged = await recordReportFindings(tx, { tournamentId: division.id, matchId: match.id, now, writesResults: false });
  await settleCaptainDisputes(tx, [match.id], { userId: input.userId, now, resolution: "approved" });
  // The approval may end the last wait of the round (review M1).
  const approvedCompleted = await completeRoundAfterReport(tx, match.roundId, roundStatus);
  if (!approvedCompleted) {
    const round = await tx.round.findUniqueOrThrow({ where: { id: match.roundId }, select: { status: true } });
    await closeRequestsAfterReport(tx, match.roundId, round.status);
  }
  await logReport(tx, {
    tournamentId: division.id,
    actor: input.actor,
    matchId: match.id,
    roundNumber: match.round.roundNumber,
    step: "approved",
    action: "approve",
    before: state.status,
    after: "APPROVED",
  });
  return outcomeOf(match, null, {
    action: "approve",
    before: state.status,
    after: "APPROVED",
    side: null,
    late: false,
    roundCompleted: approvedCompleted,
    wroteResults: false,
    findings: judged.counts.home + judged.counts.away,
    sanctioned: null,
  });
}

/**
 * What follows a committed report step (fire-and-forget, never fails the
 * request): the tournament status and the next round's announcement after an
 * entry that completed a round; the "awaits your confirmation" mail to the
 * other team's officials after a captain's entry; the push to the teams'
 * followers on an entry the division releases (`reportReleased`) and on an
 * approval.
 */
/** "Awaits your confirmation" mails per match and hour (the first entry and two corrections). */
export const REPORT_MAILS_PER_MATCH_HOUR = 3;

export async function afterReport(division: ReportDivision, outcome: ReportOutcome, options: { captainEntry: boolean; locale: string }): Promise<void> {
  if (outcome.wroteResults || outcome.roundCompleted) await syncTournamentStatus(division.id);
  if (outcome.roundCompleted) fireNextRoundPaired(division.id, outcome.roundNumber);
  const match = { homeTeamId: outcome.homeTeamId, awayTeamId: outcome.awayTeamId, score: outcome.score };
  const captainEntered = outcome.after === "ENTERED" || (outcome.after === "CONFIRMED" && outcome.action === "enter");
  if (options.captainEntry && captainEntered && outcome.side && outcome.awayTeamId) {
    // Final review: a captain correcting the own entry again and again does
    // not mail the other team each time (REPORT_MAILS_PER_MATCH_HOUR).
    const mailAllowed = (await consumeRateLimit(`league-report-awaits:${outcome.matchId}`, REPORT_MAILS_PER_MATCH_HOUR, 60 * 60 * 1000)).allowed;
    const otherTeamId = outcome.side === "HOME" ? outcome.awayTeamId : outcome.homeTeamId;
    const mail = {
      matchId: outcome.matchId,
      homeName: outcome.homeName,
      awayName: outcome.awayName,
      score: outcome.score,
      divisionName: division.name,
      roundNumber: outcome.roundNumber,
      locale: options.locale,
    };
    // League WTO port, phase 4: the mail follows the report mode — CONFIRM:
    // the other side is asked to confirm; DIRECT: it hears the result counts
    // (and may dispute it); DIRECTOR: the directors are asked to approve.
    const mode = division.leagueReportMode as ReportMode;
    if (mailAllowed) {
      if (mode === "CONFIRM") void sendReportAwaitsConfirmationMails({ ...mail, confirmingTeamId: otherTeamId });
      else void sendReportReportedMails({ ...mail, mode, tournamentId: division.id, otherTeamId });
    }
    if (reportReleased(outcome.after, division.leagueReleaseResults)) fireMatchResult(outcome.roundId, match, "entered");
  }
  if (outcome.after === "APPROVED" && outcome.before !== "APPROVED") fireMatchResult(outcome.roundId, match, "approved");
  // League WTO port, phase 4: results written or approved — the matches sharing a
  // Spieltag nomination with this one are judged again (§ 15 (4) Satz 3).
  if (outcome.wroteResults || outcome.action === "approve") {
    await recheckSameDayPartners(db, { tournamentId: division.id, matchId: outcome.matchId, now: new Date() });
  }
}

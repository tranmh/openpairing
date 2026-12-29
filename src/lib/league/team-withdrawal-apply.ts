/**
 * The reads and `tx` writers of a team's withdrawal in a round robin
 * (league WTO port, phase 5; SVW WTO § 8 (2)). The rules are pure in
 * `team-withdrawal.ts`; the team PATCH holds the guard, the lock
 * (`lockTournamentRounds`, the tournament-wide order: every round first),
 * the block, the audit and the tournament status after the commit.
 *
 * No audit, no backup here (src/lib/CLAUDE.md, "Route logic split").
 */
import type { GameResult, LineupSide, Prisma, RoundStatus } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { isTeamSystem } from "@/lib/tournament-types";
import { boardWhiteIsHome, calculateTeamMatchScore } from "@/lib/pairing/team-score";
import { teamRoundStatusAfterEntry } from "@/lib/results/round-status";
import { loadRoundBoardPairings, writeRoundStatus } from "@/lib/results/apply";
import { loadStruckTeamIds, loadTeamStrikeMatches, STRIKE_TOURNAMENT_SELECT } from "@/lib/tiebreak/struck-teams";
import type { TeamStrikeMatch } from "@/lib/tiebreak/withdrawal";
import { countOpenLeagueMatches } from "./awaiting-lineups";
import { readLineupEntries, type LineupEntry } from "./lineup-entries";
import { lineupMatchBoards } from "./lineup-apply";
import { isLineupDivision } from "./lineup-mode";
import { isMatchDecided } from "./match-decided";
import { OPEN_REPORT_COLUMNS } from "./match-report-apply";
import { closeRequestsOfDecidedMatches } from "./postponement-apply";
import {
  decideWithdrawal,
  planWithdrawalForfeits,
  planWithdrawalReversal,
  withdrawalMatchList,
  type MatchForfeitWrite,
  type WithdrawalDecision,
  type WithdrawalMatch,
  type WithdrawalReversal,
} from "./team-withdrawal";

type Tx = Prisma.TransactionClient;

/** The division columns the treatment reads. */
export const WITHDRAWAL_TOURNAMENT_SELECT = {
  ...STRIKE_TOURNAMENT_SELECT,
  boardCount: true,
  colorForHome: true,
  allBoardsSameColor: true,
  leagueLineups: true,
} as const;

export type WithdrawalTournament = Prisma.TournamentGetPayload<{ select: typeof WITHDRAWAL_TOURNAMENT_SELECT }>;

/**
 * Whether the team PATCH runs the § 8 (2) step in this tournament: a team
 * tournament with a strike threshold. The treatment itself (the block, the
 * forfeit rest) is a team round robin's only (`decideWithdrawal` answers null
 * otherwise); every team type with a threshold has the strike, so the round
 * statuses are recomputed there too (a struck team's open match holds no
 * round open — a team Swiss's current round included).
 */
export function withdrawalRuleOn(t: { type: string; leagueStrikeWithdrawnPercent: number | null } | null | undefined): boolean {
  return !!t && !!t.leagueStrikeWithdrawnPercent && isTeamSystem(t.type);
}

/** Everything the treatment decides on, read under the lock. */
export interface WithdrawalContext {
  tournament: WithdrawalTournament;
  lineupDivision: boolean;
  teamId: string;
  teamName: string;
  /** The team's matches (and byes) in every round, with boards. */
  matches: WithdrawalMatch[];
  /** The same matches as the strike counts them. */
  strikeMatches: TeamStrikeMatch[];
  plannedMatches: number | undefined;
  /** match id → "Home – Away". */
  names: Map<string, string>;
  /** match id → the opponent's lineup entries with players (lineup divisions). */
  opponentLineups: Map<string, LineupEntry[]>;
}

export async function loadWithdrawalContext(
  tx: Tx,
  tournamentId: string,
  teamId: string,
): Promise<WithdrawalContext | null> {
  const tournament = await tx.tournament.findUnique({ where: { id: tournamentId }, select: WITHDRAWAL_TOURNAMENT_SELECT });
  const team = await tx.team.findUnique({ where: { id: teamId, tournamentId }, select: { name: true } });
  if (!tournament || !team) return null;
  const teamCount = await tx.team.count({ where: { tournamentId } });
  const lineupDivision = isLineupDivision(tournament);
  const rows = await tx.teamPairing.findMany({
    where: { round: { tournamentId }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    orderBy: [{ round: { roundNumber: "asc" } }, { matchNumber: "asc" }],
    select: {
      id: true,
      roundId: true,
      homeTeamId: true,
      awayTeamId: true,
      homeScore: true,
      awayScore: true,
      reportStatus: true,
      approvedById: true,
      withdrawalForfeit: true,
      round: { select: { roundNumber: true, status: true } },
      homeTeam: { select: { name: true, members: { select: { playerId: true } } } },
      awayTeam: { select: { name: true, members: { select: { playerId: true } } } },
      boardPairings: {
        orderBy: { boardNumber: "asc" },
        select: { id: true, result: true, officialResult: true, whitePlayerId: true, blackPlayerId: true, whiteIsHome: true, withdrawalForfeit: true },
      },
      lineups: { select: { side: true, entries: true, openBlocks: true } },
    },
  });
  const { matches: strikeMatches, plannedMatches } = await loadTeamStrikeMatches(tx, tournamentId, tournament, [teamId], teamCount);
  const names = new Map<string, string>();
  const opponentLineups = new Map<string, LineupEntry[]>();
  const matches: WithdrawalMatch[] = rows.map((m) => {
    const withdrawnIsHome = m.homeTeamId === teamId;
    names.set(m.id, `${m.homeTeam.name} – ${m.awayTeam?.name ?? ""}`);
    const homeIds = new Set(m.homeTeam.members.map((x) => x.playerId));
    const awayIds = new Set(m.awayTeam?.members.map((x) => x.playerId) ?? []);
    const seated = (side: LineupSide) => {
      const l = m.lineups.find((x) => x.side === side);
      // A lineup held with open blocks seats nobody yet (no Player rows).
      if (!l || l.openBlocks.length > 0) return null;
      const entries = readLineupEntries(l.entries).filter((e) => e.playerId !== null);
      return entries.length > 0 ? entries : null;
    };
    const own = seated(withdrawnIsHome ? "HOME" : "AWAY");
    const opp = seated(withdrawnIsHome ? "AWAY" : "HOME");
    if (opp) opponentLineups.set(m.id, readLineupEntries(m.lineups.find((x) => x.side === (withdrawnIsHome ? "AWAY" : "HOME"))!.entries));
    return {
      id: m.id,
      roundId: m.roundId,
      roundNumber: m.round.roundNumber,
      roundStatus: m.round.status,
      withdrawnIsHome,
      opponentId: withdrawnIsHome ? m.awayTeamId : m.homeTeamId,
      homeScore: m.homeScore,
      awayScore: m.awayScore,
      reportStatus: m.reportStatus,
      approvedById: m.approvedById,
      withdrawalForfeit: m.withdrawalForfeit,
      boards: m.boardPairings.map((b) => ({
        id: b.id,
        result: b.result,
        officialResult: b.officialResult,
        blackPlayerId: b.blackPlayerId,
        withdrawnIsWhite: boardWhiteIsHome(b, homeIds, awayIds) === withdrawnIsHome,
        withdrawalForfeit: b.withdrawalForfeit,
      })),
      ...(lineupDivision ? { lineups: { withdrawn: own !== null, opponent: opp !== null } } : {}),
    };
  });
  return { tournament, lineupDivision, teamId, teamName: team.name, matches, strikeMatches, plannedMatches, names, opponentLineups };
}

/** The decision for the team as if withdrawn after `withdrawnAfterRound` (null / undefined = not named). */
export function decideFor(ctx: WithdrawalContext, withdrawnAfterRound: number | null | undefined): WithdrawalDecision | null {
  return decideWithdrawal({
    teamId: ctx.teamId,
    type: ctx.tournament.type,
    thresholdPercent: ctx.tournament.leagueStrikeWithdrawnPercent,
    matches: ctx.strikeMatches,
    plannedMatches: ctx.plannedMatches,
    withdrawnAfterRound,
  });
}

/** The forfeit writes of the context (FORFEIT_REST). */
export function forfeitWritesOf(ctx: WithdrawalContext): MatchForfeitWrite[] {
  return planWithdrawalForfeits(ctx.matches, { boardCount: ctx.tournament.boardCount, lineupDivision: ctx.lineupDivision });
}

/**
 * The block naming the treatment before anything is written (class i):
 * matches regularly finished of the planned, the threshold, which rule, and
 * the matches it strikes / scores lost by forfeit.
 */
export function withdrawalBlock(
  ctx: WithdrawalContext,
  decision: WithdrawalDecision,
  writes: readonly MatchForfeitWrite[],
): BlockInstance {
  const struck = decision.treatment === "STRUCK";
  const affected = struck
    ? ctx.matches.filter((m) => m.opponentId !== null).map((m) => ({ matchId: m.id, roundNumber: m.roundNumber }))
    : writes.map((w) => ({ matchId: w.matchId, roundNumber: w.roundNumber }));
  return {
    code: struck ? "TEAM_WITHDRAWAL_STRUCK" : "TEAM_WITHDRAWAL_FORFEIT_REST",
    error: { ns: "leagueApi", key: struck ? "withdrawalStruck" : "withdrawalForfeitRest" },
    params: {
      name: ctx.teamName,
      finished: decision.finished,
      total: decision.total,
      threshold: decision.thresholdPercent,
      count: affected.length,
      matches: withdrawalMatchList(affected, ctx.names) || "–",
    },
  };
}

/** The block of a reinstatement over forfeits changed since (class i: the changed boards stay). */
export function reinstateChangedBlock(ctx: WithdrawalContext, reversal: WithdrawalReversal): BlockInstance {
  return {
    code: "TEAM_REINSTATE_RESULTS_CHANGED",
    error: { ns: "leagueApi", key: "reinstateResultsChanged" },
    params: { name: ctx.teamName, rounds: reversal.changedRounds.join(", ") },
  };
}

/** The report a withdrawal writes: APPROVED by rule (no user). */
function approvedByRule(now: Date) {
  return { reportStatus: "APPROVED" as const, approvedById: null, approvedAt: now };
}

/**
 * Writes the forfeit rest (SVW WTO § 8 (2) S. 6) under the rounds the caller
 * locked: the boards (result or official score), boards built from the
 * opponent's lineup, or the score alone; every row flagged; the score
 * recomputed; the report APPROVED by rule; the open postponement requests of
 * the matches closed by the round-status step after it.
 */
export async function applyWithdrawalForfeits(
  tx: Tx,
  ctx: WithdrawalContext,
  writes: readonly MatchForfeitWrite[],
  now: Date = new Date(),
): Promise<void> {
  for (const w of writes) {
    const match = ctx.matches.find((m) => m.id === w.matchId)!;
    if (w.kind === "score") {
      await tx.teamPairing.update({
        where: { id: w.matchId },
        data: { homeScore: w.homeScore, awayScore: w.awayScore, withdrawalForfeit: true, ...approvedByRule(now) },
      });
      continue;
    }
    if (w.kind === "build") {
      const opp = ctx.opponentLineups.get(w.matchId) ?? [];
      const built = lineupMatchBoards(match.withdrawnIsHome ? [] : opp, match.withdrawnIsHome ? opp : [], ctx.tournament);
      if (built.boards.length > 0) {
        await tx.boardPairing.createMany({
          data: built.boards.map((b) => ({ ...b, teamPairingId: w.matchId, withdrawalForfeit: true })),
        });
      }
      await tx.teamPairing.update({
        where: { id: w.matchId },
        data: { homeScore: built.homeScore, awayScore: built.awayScore, withdrawalForfeit: true, ...approvedByRule(now) },
      });
      continue;
    }
    for (const b of w.boards) {
      await tx.boardPairing.update({
        where: { id: b.boardPairingId },
        data: { [b.column]: b.value, withdrawalForfeit: true } as Prisma.BoardPairingUpdateInput,
      });
    }
    await rescoreMatch(tx, w.matchId);
    await tx.teamPairing.update({ where: { id: w.matchId }, data: { withdrawalForfeit: true, ...approvedByRule(now) } });
  }
}

/** The match score from its boards (each board's recorded side; the rosters for one without). */
async function rescoreMatch(tx: Tx, matchId: string): Promise<void> {
  const m = await tx.teamPairing.findUnique({
    where: { id: matchId },
    select: {
      boardPairings: true,
      homeTeam: { select: { members: { select: { playerId: true } } } },
      awayTeam: { select: { members: { select: { playerId: true } } } },
    },
  });
  if (!m) return;
  const { homeScore, awayScore } = calculateTeamMatchScore(
    m.boardPairings,
    new Set(m.homeTeam.members.map((x) => x.playerId)),
    new Set(m.awayTeam?.members.map((x) => x.playerId) ?? []),
  );
  await tx.teamPairing.update({ where: { id: matchId }, data: { homeScore, awayScore } });
}

/**
 * Undoes the forfeit rest (`planWithdrawalReversal`): boards built from the
 * opponent's lineup deleted (the match waits for the lineups again), flagged
 * boards reset, a score-only match back to 0–0, the report by rule back to
 * OPEN; boards changed since keep their result and lose the flag.
 */
export async function applyWithdrawalReversal(tx: Tx, reversal: WithdrawalReversal): Promise<void> {
  for (const m of reversal.matches) {
    if (m.deleteBoards) {
      await tx.boardPairing.deleteMany({ where: { teamPairingId: m.matchId } });
      await tx.teamPairing.update({ where: { id: m.matchId }, data: { homeScore: 0, awayScore: 0 } });
    } else {
      for (const r of m.resets) {
        await tx.boardPairing.update({
          where: { id: r.boardPairingId },
          data: { [r.column]: r.value as GameResult | null, withdrawalForfeit: false } as Prisma.BoardPairingUpdateInput,
        });
      }
      if (m.changed.length > 0) {
        await tx.boardPairing.updateMany({ where: { id: { in: m.changed } }, data: { withdrawalForfeit: false } });
      }
      if (m.resets.length > 0) await rescoreMatch(tx, m.matchId);
      if (m.resetScore) await tx.teamPairing.update({ where: { id: m.matchId }, data: { homeScore: 0, awayScore: 0 } });
    }
    await tx.teamPairing.update({
      where: { id: m.matchId },
      data: { withdrawalForfeit: false, ...(m.reopenReport ? OPEN_REPORT_COLUMNS : {}) },
    });
  }
}

/**
 * The round statuses after a withdrawal or a reinstatement, through the team
 * round-status rule (`teamRoundStatusAfterEntry`, with the struck teams left
 * out of the boards and the open league matches): a round whose last open
 * match this was completes (and closes the open postponement requests of the
 * matches decided now). `reopen` = the rounds a reinstatement made open again:
 * a COMPLETED one goes back to IN_PROGRESS when the rule no longer completes
 * it. Returns whether a round status changed (the caller syncs the
 * tournament's status after the commit).
 */
export async function recomputeWithdrawalRounds(
  tx: Tx,
  tournamentId: string,
  roundIds: Iterable<string>,
  opts: { lineupDivision: boolean; reopen?: ReadonlySet<string> },
): Promise<boolean> {
  const struck = await loadStruckTeamIds(tournamentId, { client: tx });
  let changed = false;
  for (const roundId of new Set(roundIds)) {
    const round = await tx.round.findUnique({ where: { id: roundId }, select: { status: true } });
    if (!round || round.status === "PENDING") continue;
    const boards = await loadRoundBoardPairings(tx, roundId, struck);
    const open = await countOpenLeagueMatches(tx, roundId, opts.lineupDivision, struck);
    const next = teamRoundStatusAfterEntry(round.status, boards, open);
    let write: RoundStatus | null = null;
    if (next === "COMPLETED" && round.status !== "COMPLETED") write = "COMPLETED";
    else if (round.status === "COMPLETED" && next !== "COMPLETED" && opts.reopen?.has(roundId)) write = "IN_PROGRESS";
    else if (next === "IN_PROGRESS" && round.status === "PAIRED") write = "IN_PROGRESS";
    if (write) {
      await writeRoundStatus(tx, roundId, write as "COMPLETED" | "IN_PROGRESS");
      changed = true;
    }
    await closeRequestsOfDecidedMatches(tx, roundId, write ?? round.status);
  }
  return changed;
}

/**
 * The rounds a reinstatement may reopen: those holding a match of the team
 * against another team that is not decided by its own boards or report any
 * more (`isMatchDecided` as if its round were open).
 */
export async function roundsWithOpenTeamMatch(tx: Tx, tournamentId: string, teamId: string): Promise<Set<string>> {
  const rows = await tx.teamPairing.findMany({
    where: { round: { tournamentId }, awayTeamId: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    select: { roundId: true, reportStatus: true, boardPairings: { select: { result: true, blackPlayerId: true } } },
  });
  return new Set(rows.filter((m) => !isMatchDecided(m, "IN_PROGRESS")).map((m) => m.roundId));
}

/** The rounds holding a match (or bye) of the team. */
export function roundsOfTeam(ctx: WithdrawalContext): string[] {
  return ctx.matches.map((m) => m.roundId);
}

/** The reversal plan of the context. */
export function reversalOf(ctx: WithdrawalContext): WithdrawalReversal {
  return planWithdrawalReversal(ctx.matches);
}

/** Closes the open postponement requests of a struck team's matches (they will not be played). */
export async function closeRequestsOfTeamMatches(tx: Tx, teamId: string, now: Date = new Date()): Promise<number> {
  const res = await tx.postponementRequest.updateMany({
    where: {
      status: { in: ["REQUESTED", "CONSENTED", "DECLINED"] },
      teamPairing: { awayTeamId: { not: null }, OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] },
    },
    data: { status: "CLOSED", decidedAt: now },
  });
  return res.count;
}

/** What the team PATCH asks: withdraw, correct a withdrawn team's round, or reinstate. */
export type WithdrawalStep =
  | { kind: "withdraw"; withdrawnAfterRound: number | null }
  | { kind: "correct"; withdrawnAfterRound: number | null }
  | { kind: "reinstate" };

/** What the step did (for the audit and the answer). */
export interface WithdrawalOutcome {
  treatment: "STRUCK" | "FORFEIT_REST" | null;
  finished: number | null;
  total: number | null;
  /** Matches scored lost by forfeit by this step. */
  forfeited: number;
  /** Matches whose forfeits this step reset. */
  reset: number;
  /** The rounds to recompute after the team row is written. */
  roundIds: string[];
  lineupDivision: boolean;
}

/**
 * The treatment of one step, under `lockTournamentRounds` (the caller's
 * first statement): decides, answers the block when its code is not
 * acknowledged (nothing written then), and writes the forfeits or their
 * reversal. The team row itself (active, withdrawnAfterRound) is the
 * caller's write; `recomputeWithdrawalRounds` follows it.
 *
 * - withdraw: STRUCK / FORFEIT_REST named by its block; FORFEIT_REST writes.
 * - correct (a withdrawn team's round named again): the decision for the new
 *   round; the forfeits written or reset when it flips (the block names the
 *   new treatment), nothing when it stays and nothing new is to be written.
 * - reinstate: the forfeits reset; boards changed since are kept
 *   (TEAM_REINSTATE_RESULTS_CHANGED).
 */
export async function teamWithdrawalTx(
  tx: Tx,
  input: { tournamentId: string; teamId: string; step: WithdrawalStep; acks: ReadonlySet<string>; now?: Date },
): Promise<{ ok: true; outcome: WithdrawalOutcome } | { ok: false; block: BlockInstance }> {
  const now = input.now ?? new Date();
  const ctx = await loadWithdrawalContext(tx, input.tournamentId, input.teamId);
  const none: WithdrawalOutcome = { treatment: null, finished: null, total: null, forfeited: 0, reset: 0, roundIds: [], lineupDivision: false };
  if (!ctx) return { ok: true, outcome: none };
  const base = { ...none, roundIds: roundsOfTeam(ctx), lineupDivision: ctx.lineupDivision };
  const flagged = ctx.matches.some((m) => m.withdrawalForfeit || m.boards.some((b) => b.withdrawalForfeit));

  if (input.step.kind === "reinstate") {
    const reversal = reversalOf(ctx);
    if (!reversal.any) return { ok: true, outcome: base };
    if (reversal.changedRounds.length > 0 && !input.acks.has("TEAM_REINSTATE_RESULTS_CHANGED")) {
      return { ok: false, block: reinstateChangedBlock(ctx, reversal) };
    }
    await applyWithdrawalReversal(tx, reversal);
    return { ok: true, outcome: { ...base, reset: reversal.matches.length } };
  }

  const decision = decideFor(ctx, input.step.withdrawnAfterRound);
  if (!decision) {
    // § 8 (2) does not apply (no threshold, not a round robin, no match):
    // a correction leaves no forfeit of an earlier treatment behind.
    if (flagged && input.step.kind === "correct") {
      const reversal = reversalOf(ctx);
      if (reversal.changedRounds.length > 0 && !input.acks.has("TEAM_REINSTATE_RESULTS_CHANGED")) {
        return { ok: false, block: reinstateChangedBlock(ctx, reversal) };
      }
      await applyWithdrawalReversal(tx, reversal);
      return { ok: true, outcome: { ...base, reset: reversal.matches.length } };
    }
    return { ok: true, outcome: base };
  }
  const told = { ...base, treatment: decision.treatment, finished: decision.finished, total: decision.total };
  const ack = (code: string) => input.acks.has(code);

  if (decision.treatment === "STRUCK") {
    // A correction that keeps a struck team struck changes nothing.
    if (input.step.kind === "correct" && !flagged) return { ok: true, outcome: told };
    if (!ack("TEAM_WITHDRAWAL_STRUCK")) return { ok: false, block: withdrawalBlock(ctx, decision, []) };
    let reset = 0;
    if (flagged) {
      const reversal = reversalOf(ctx);
      await applyWithdrawalReversal(tx, reversal);
      reset = reversal.matches.length;
    }
    await closeRequestsOfTeamMatches(tx, ctx.teamId, now);
    return { ok: true, outcome: { ...told, reset } };
  }

  const writes = forfeitWritesOf(ctx);
  // A correction that keeps the forfeit rest and finds nothing new to write changes nothing.
  if (input.step.kind === "correct" && flagged && writes.length === 0) return { ok: true, outcome: told };
  if (!ack("TEAM_WITHDRAWAL_FORFEIT_REST")) return { ok: false, block: withdrawalBlock(ctx, decision, writes) };
  await applyWithdrawalForfeits(tx, ctx, writes, now);
  return { ok: true, outcome: { ...told, forfeited: writes.length } };
}

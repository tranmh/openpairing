import type { StagePairingSystem } from "@/generated/prisma/client";
import {
  buildBracketRanking,
  individualBracketRounds,
  singleEliminationEndUndecided,
  teamBracketRounds,
  type BracketRound,
} from "@/lib/knockout/bracket-ranking";
import {
  buildKoEliminationOutcome,
  buildTeamKoEliminationOutcome,
  type KoStandingsRound,
  type TeamKoStandingsRound,
} from "@/lib/knockout/ko-standings-core";
import {
  StageError,
  type StageContext,
  type StageEngine,
  type StageRanking,
  type StageRoundGenerationResult,
} from "../types";
import { isSystem } from "@/lib/tournament-types";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { AWAITING_APPROVAL_STATUSES, holdBackBracketMatches } from "@/lib/league/held-results";

/**
 * Knockout stage systems (individual + team). Thin adapter over the existing
 * knockout library:
 *
 * - `rankStage` mirrors `calculateKoStandings` (src/lib/knockout/ko-calculator.ts)
 *   — the same `buildBracketRanking` — but scoped to the stage's rounds via
 *   `stageId` instead of the whole tournament.
 * - `isComplete` answers "is the bracket decided", which for a knockout is not a
 *   round count: byes, tiebreak sub-rounds and third-place matches all shift the
 *   number of Round rows. `Stage.rounds` is 0 for KO stages by design.
 */

const WINNER_ROUND_SELECT = {
  roundNumber: true,
  koRoundIndex: true,
  koTiebreakStage: true,
  koParentRoundNumber: true,
  koManualResolutions: true,
} as const;

async function loadIndividualWinnerRounds(
  ctx: StageContext,
  completedOnly: boolean,
): Promise<KoStandingsRound[]> {
  const rounds = await ctx.db.round.findMany({
    where: {
      tournamentId: ctx.tournament.id,
      stageId: ctx.stage.id,
      koBracketType: "WINNER",
      ...(completedOnly ? { status: "COMPLETED" as const } : {}),
    },
    orderBy: { roundNumber: "asc" },
    select: {
      ...WINNER_ROUND_SELECT,
      pairings: {
        where: { blackPlayerId: { not: null } },
        select: {
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
        },
        orderBy: { koMatchNumber: "asc" },
      },
    },
  });
  return rounds as unknown as KoStandingsRound[];
}

async function loadTeamWinnerRounds(
  ctx: StageContext,
  completedOnly: boolean,
): Promise<TeamKoStandingsRound[]> {
  const rounds = await ctx.db.round.findMany({
    where: {
      tournamentId: ctx.tournament.id,
      stageId: ctx.stage.id,
      koBracketType: "WINNER",
      ...(completedOnly ? { status: "COMPLETED" as const } : {}),
    },
    orderBy: { roundNumber: "asc" },
    select: {
      ...WINNER_ROUND_SELECT,
      teamPairings: {
        where: { awayTeamId: { not: null } },
        select: {
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
        },
      },
    },
  });
  return rounds as unknown as TeamKoStandingsRound[];
}

/** Every bracket round of the stage with all its games (byes included), for the ranking. */
async function loadIndividualBracketRounds(ctx: StageContext): Promise<BracketRound[]> {
  const rounds = await ctx.db.round.findMany({
    where: { tournamentId: ctx.tournament.id, stageId: ctx.stage.id },
    orderBy: { roundNumber: "asc" },
    select: {
      ...WINNER_ROUND_SELECT,
      koBracketType: true,
      pairings: {
        select: { koBracketSlot: true, koMatchNumber: true, gameWeight: true, whitePlayerId: true, blackPlayerId: true, result: true },
        orderBy: { koMatchNumber: "asc" },
      },
    },
  });
  return individualBracketRounds(rounds);
}

/**
 * Whether a public view of this stage holds captain results back (team
 * leagues, Phase 6 item 7): the tournament row is in the context, so the
 * release flag costs no query; on (every non-league tournament) nothing is
 * held.
 */
function holdsBackPublicResults(ctx: StageContext): boolean {
  return ctx.publicView === true && ctx.tournament.leagueReleaseResults === false;
}

/** Every bracket round of the stage with its team matches and their boards' results. */
async function loadTeamBracketRounds(ctx: StageContext): Promise<BracketRound[]> {
  const holdBack = holdsBackPublicResults(ctx);
  const rounds = await ctx.db.round.findMany({
    where: { tournamentId: ctx.tournament.id, stageId: ctx.stage.id },
    orderBy: { roundNumber: "asc" },
    select: {
      ...WINNER_ROUND_SELECT,
      koBracketType: true,
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        select: {
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
          // Read only when a public view holds results back: the query of
          // every other tournament stays as it was.
          ...(holdBack ? { reportStatus: true as const } : {}),
          boardPairings: { select: { result: true } },
        },
      },
    },
  });
  // A held match is open on a public surface: no winner yet.
  return teamBracketRounds(
    holdBack ? holdBackBracketMatches(rounds, { publicView: true, releaseResults: false }) : rounds,
  );
}

/** The withdrawn players (teams) of the tournament: ranked behind a decided bracket (F-A7). */
async function loadWithdrawn(ctx: StageContext, isTeam: boolean): Promise<Set<string>> {
  const where = { tournamentId: ctx.tournament.id, active: false };
  const rows = isTeam
    ? await ctx.db.team.findMany({ where, select: { id: true } })
    : await ctx.db.player.findMany({ where, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/**
 * Is the bracket decided?
 *
 * 1. `tournament.status === "COMPLETED"` — for a single-stage tournament the
 *    rounds route is the authority on "the bracket is decided" and sets exactly
 *    this flag at that moment, so trust it. Likewise the stage's own COMPLETED
 *    status: the rounds route sets it when it decides the bracket of a
 *    pipeline stage (`completeDecidedBracketStage`) — also a bracket decided
 *    by withdrawals before its final (follow-up F-A7), which (2) and (3)
 *    cannot see.
 * 2. Otherwise, structural detection for SINGLE_ELIMINATION: the deepest
 *    bracket round (`koRoundIndex === koTotalRounds - 1`, the final) is
 *    COMPLETED and its match aggregate produced a winner — a real one, not a
 *    level final — and, with `koThirdPlaceMatch`, the third-place match is
 *    decided too (`singleEliminationEndUndecided`, the generator's rule).
 * 3. DOUBLE_ELIMINATION is decided by the grand final, which under
 *    BRACKET_RESET mode may still spawn a reset round; only a played
 *    GRAND_FINAL_RESET or a SINGLE_FINAL-mode grand final is conclusive here.
 *    Anything else falls back to (1), i.e. reports "not complete" until the
 *    route decides — never a false positive.
 */
async function bracketDecided(
  ctx: StageContext,
  isTeam: boolean,
): Promise<boolean> {
  // A public view of a division that holds captain results back: a bracket
  // with a held match is not decided there, whatever the statuses say (the
  // ranking shows that match open; team leagues, Phase 6 item 7). One count,
  // only for such a division.
  if (isTeam && holdsBackPublicResults(ctx)) {
    const held = await ctx.db.teamPairing.count({
      where: {
        round: { tournamentId: ctx.tournament.id, stageId: ctx.stage.id },
        awayTeamId: { not: null },
        reportStatus: { in: [...AWAITING_APPROVAL_STATUSES] },
      },
    });
    if (held > 0) return false;
  }
  if (ctx.tournament.status === "COMPLETED") return true;
  if (ctx.stage.status === "COMPLETED") return true;

  if (!isTeam && ctx.tournament.koBracketFormat === "DOUBLE_ELIMINATION") {
    const finalStage = await ctx.db.round.findFirst({
      where: {
        tournamentId: ctx.tournament.id,
        stageId: ctx.stage.id,
        koBracketType: { in: ["GRAND_FINAL", "GRAND_FINAL_RESET"] },
        status: "COMPLETED",
      },
      orderBy: { roundNumber: "desc" },
      select: { koBracketType: true },
    });
    if (!finalStage) return false;
    if (finalStage.koBracketType === "GRAND_FINAL_RESET") return true;
    return (ctx.tournament.koGrandFinalMode ?? "SINGLE_FINAL") === "SINGLE_FINAL";
  }

  const koTotalRounds = ctx.tournament.koTotalRounds ?? 0;
  if (koTotalRounds <= 0) return false;

  const completed = isTeam
    ? await loadTeamWinnerRounds(ctx, true)
    : await loadIndividualWinnerRounds(ctx, true);
  if (completed.length === 0) return false;

  const deepest = Math.max(...completed.map((r) => r.koRoundIndex ?? 0));
  if (deepest < koTotalRounds - 1) return false;

  const { lastWinnerId } = isTeam
    ? buildTeamKoEliminationOutcome(completed as TeamKoStandingsRound[])
    : buildKoEliminationOutcome(completed as KoStandingsRound[]);
  if (lastWinnerId === null) return false;

  // `lastWinnerId` falls back to a winner for a level match: the final and
  // the third-place match must really be decided (open games, a level match
  // without its tiebreak or the arbiter's pick: not yet), as the generator
  // decides before it calls the bracket decided. KNOCKOUT_TEAM pairs one too
  // (D3.5).
  const rounds = isTeam ? await loadTeamBracketRounds(ctx) : await loadIndividualBracketRounds(ctx);
  return !singleEliminationEndUndecided(rounds, {
    thirdPlaceMatch: ctx.tournament.koThirdPlaceMatch === true,
  });
}

export function createKnockoutStageEngine(
  system: StagePairingSystem,
): StageEngine {
  const isTeam = isSystem(system, "KNOCKOUT_TEAM");

  return {
    system,

    async generateNextRound(): Promise<StageRoundGenerationResult> {
      throw new StageError(
        "NOT_IMPLEMENTED",
        `Round generation for ${system} still lives in POST /api/tournaments/[id]/rounds (Phase 2 keeps it there deliberately)`,
      );
    },

    isComplete(ctx: StageContext): Promise<boolean> {
      return bracketDecided(ctx, isTeam);
    },

    async rankStage(ctx: StageContext): Promise<StageRanking> {
      // Every entrant of the bracket from its first round on, the players
      // still in at rank 1 (altbach-day FINDING-30), the third-place match and
      // the loser bracket included (FINDING-04) — `buildBracketRanking`.
      const ranking = buildBracketRanking({
        rounds: isTeam ? await loadTeamBracketRounds(ctx) : await loadIndividualBracketRounds(ctx),
        koTotalRounds: ctx.tournament.koTotalRounds ?? null,
        doubleElimination: !isTeam && ctx.tournament.koBracketFormat === "DOUBLE_ELIMINATION",
        grandFinalMode: ctx.tournament.koGrandFinalMode ?? null,
        withdrawn: await loadWithdrawn(ctx, isTeam),
      });
      return ranking.map((entry) => ({
        ...(isTeam ? { teamId: entry.playerId } : { playerId: entry.playerId }),
        rank: entry.rank,
        score: 0,
        tiebreaks: [],
        group: null,
      }));
    },
  };
}

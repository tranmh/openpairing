import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cumulativeTeamDisplayScores, orderPairingsForDisplay } from "@/lib/pairing/board-order";
import { engineFailedBlock } from "@/lib/blocks/engine";
import { blockAnswer, refusalAnswer, unratedPreflightAnswer } from "./block-answer";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import { runSwissTeamEngine } from "./swiss-team-engine-run";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { byeLineup, eligibleTeamEntrants, loadTeamEntrants, teamByeMatch, teamMatchBoards } from "./team-entrants";
import {
  makePlan,
  plannedMatch,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedTeamMatch,
  type PlanResult,
} from "./plan";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { teamByeEngineScore, teamScoringRule } from "@/lib/team/bye-points";

/**
 * Team Swiss (SWISS_TEAM) generation: one round at a time via bbpPairings, on
 * `TeamPairing` + `BoardPairing`.
 */
export async function generateSwissTeamRound(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planSwissTeamRound(ctx);
  if (!planned.ok) return planned.response;
  return persistSwissTeamRound(ctx, planned.plan);
}

/** The Swiss-team plan: the engine's matches in display order with their boards, the team byes. Reads only. */
export async function planSwissTeamRound(ctx: RoundGenerationContext): Promise<PlanResult> {
  const {
    id,
    tournament,
    stageSwissOverrides,
    nextRoundNumber,
    byeResult,
  } = ctx;
  const { tp } = ctx.t;

  const teams = await loadTeamEntrants(id);

  // Teams that are not withdrawn (Team.active) and can seat at least one
  // active player. A team short of boards is paired: each board it cannot
  // staff is lost by forfeit (buildMatchBoards; the readiness names it). A
  // withdrawn team, or one without any active player, stays in the engine's
  // history (marked withdrawn), like a withdrawn player.
  // A division in league mode: every team not withdrawn (it fields players by lineup).
  const eligibleTeams = eligibleTeamEntrants(teams, isLineupDivision(tournament));

  if (eligibleTeams.length < 2) {
    return refused(refusalAnswer(ctx, "minTwoTeamsWithMembersRequired"));
  }

  // Load completed rounds with team pairings
  const completedRounds = await db.round.findMany({
    where: { tournamentId: id, status: "COMPLETED" },
    orderBy: { roundNumber: "asc" },
    include: {
      teamPairings: {
        select: {
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
          // Who came to the match: a match not come to is unplayed for the
          // engine (`teamRoundsToPastGames`).
          boardPairings: { select: { result: true, blackPlayerId: true, whiteIsHome: true } },
        },
      },
    },
  });

  // Engine input, history, controls, preflight and the engine run: the
  // twin of the individual Swiss run (swiss-team-engine-run.ts).
  const engineRun = await runSwissTeamEngine({
    tournament,
    stageSwissOverrides,
    teams,
    eligibleTeams,
    completedRounds,
    roundNumber: nextRoundNumber,
    t: { tp },
    // Explained, with the hand-made round (`?manual=1`, filled in the team
    // pairing editor) and the other engine as ways out.
    onEngineFailure: ({ message, engine }) =>
      blockAnswer(engineFailedBlock({ message, engine, manualRound: true }), id, ctx.t),
    // Unrated teams in round 1: explained, with the lottery and the settings
    // as ways out (altbach-day FINDING-03).
    onPreflightFailure: (error) => unratedPreflightAnswer(ctx, error),
    checkOnly: ctx.checkOnly,
  });
  if (!engineRun.ok) return refused(engineRun.response);
  // The readiness check stops before the engine: nothing refused up to here.
  if (ctx.checkOnly) return makePlan("swiss-team", "check", nextRoundNumber, []);
  const pairingOutput = engineRun.output;

  // Order team matches for display so board/match 1 holds the leading
  // teams (FIDE/DSB convention). Ties fall back to the better (lower) team
  // seed (teams are ordered by startingRank ASC). Re-order only — never
  // change who is paired or who receives a bye.
  //
  // The engine's `cumulativeScores` (swiss-team-engine-run.ts) is intentionally COMPLETED-only
  // (it is injected into the TRF and must match the engine's game
  // history). For DISPLAY seating, however, we must count every match
  // point earned so far, including rounds whose results are entered but
  // not yet COMPLETED — otherwise low-scoring matches can sit above
  // high-scoring ones. Re-query all prior rounds carrying team-pairing
  // results and recompute a display-only score map.
  const teamRoundsWithResults = await db.round.findMany({
    where: { tournamentId: id, roundNumber: { lt: nextRoundNumber } },
    orderBy: { roundNumber: "asc" },
    select: {
      teamPairings: {
        select: {
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
        },
      },
    },
  });
  // Match-point map for board-order seating. A bye is worth what the engine
  // and the standings count it (`teamByeEngineScore`, matchPointsForBye)
  // whether the surviving team sits on the home or the away side — see
  // cumulativeTeamDisplayScores (an away-side bye used to be dropped here).
  const displayScoresByTeam = cumulativeTeamDisplayScores(
    teamRoundsWithResults,
    teams.map((t) => t.id),
    teamByeEngineScore(tournament),
    // The outcome the engine pairs on ("buli": against half the boards).
    teamScoringRule(tournament),
  );
  const teamRankByTeam = new Map<string, number>();
  teams.forEach((t, idx) => teamRankByTeam.set(t.id, idx + 1));
  pairingOutput.pairings = orderPairingsForDisplay(pairingOutput.pairings, {
    idsOf: (pr) => [pr.white, pr.black],
    scoreOf: (tid) => displayScoresByTeam.get(tid) ?? 0,
    rankOf: (tid) => teamRankByTeam.get(tid) ?? Number.MAX_SAFE_INTEGER,
  });


  // The team matches with their boards, then the team byes (board rows for
  // the active members only).
  const teamMap = new Map(eligibleTeams.map((t) => [t.id, t]));
  const matches: PlannedTeamMatch[] = [];
  for (const pairing of pairingOutput.pairings) {
    const homeTeam = teamMap.get(pairing.white)!;
    const awayTeam = teamMap.get(pairing.black)!;
    matches.push(plannedMatch(pairing.white, pairing.black, teamMatchBoards(homeTeam, awayTeam, tournament)));
  }
  for (const bye of pairingOutput.byes) {
    const byeTeam = teamMap.get(bye.player)!;
    matches.push(teamByeMatch(bye.player, byeLineup(byeTeam, tournament), tournament, byeResult));
  }

  return makePlan("swiss-team", "engine", nextRoundNumber, [plannedRound(nextRoundNumber, {}, [], matches)]);
}

/** Write a Swiss-team plan: the round (a PENDING one replaced), its matches and boards, the start. */
export async function persistSwissTeamRound(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
    // Delete a pre-existing PENDING round for this round number (e.g. from
    // import/restore or a bye-request placeholder). First: it is an existing
    // round, so its row comes before the Player rows of the snapshot
    // (global lock order, src/lib/rounds/lock.ts) — a player move locks the
    // rounds and then updates the moved players.
    // Difference to verify (entropy round 2): discarded, not reused as Swiss does — intended (3cb79ac7): exclusions are read only by Swiss; the byes route and the exclusions policy refuse other systems.
    placeholder: { kind: "discardLeftover" },
    tournamentStep: { kind: "start" },
    // A team withdrawn while the engine ran (after the Tournament row lock).
    recheckWithdrawn: "teams",
    // The created round with full team pairing data for the response.
    load: (rounds) =>
      db.round.findUnique({
        where: { id: rounds[0].id },
        include: {
          teamPairings: {
            orderBy: TEAM_MATCH_ORDER,
            include: {
              homeTeam: { select: { id: true, name: true, shortName: true } },
              awayTeam: { select: { id: true, name: true, shortName: true } },
              boardPairings: {
                orderBy: { boardNumber: "asc" },
                include: {
                  whitePlayer: {
                    select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
                  },
                  blackPlayer: {
                    select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
                  },
                },
              },
            },
          },
        },
      }),
    // Difference to verify (entropy round 2): announced only if the read found the round (the round made by hand: regardless) — harmless: it is missing only if deleted right after the commit.
    announceOnlyIfLoaded: true,
    publish: "all",
    audit: { meta: { mode: "swiss-team" }, startingOrder: true },
  });
  return NextResponse.json(persisted.loaded, { status: 201 });
}

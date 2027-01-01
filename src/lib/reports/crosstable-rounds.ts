/**
 * Completed-round loaders for the crosstable builders in `./crosstable.ts`
 * (docs/plans/maintainability-refactoring.md, Issue 3, step C4).
 *
 * A separate module on purpose: tests that mock `@/lib/reports/crosstable` with
 * a factory keep working, and the builders stay free of `@/lib/db`.
 *
 * Both loaders run exactly the query every crosstable surface used inline:
 *
 *   round.findMany({
 *     where: { tournamentId, status: "COMPLETED",
 *              roundNumber: { lte: upToRound }?, stageId? },
 *     orderBy: { roundNumber: "asc" },
 *     include: { pairings | teamPairings: { select: <the builder's fields> } },
 *   })
 *
 * `roundNumber` is added only when `upToRound` is given (kiosk, public
 * crosstable page) and `stageId` only when it is non-empty; the dashboard
 * reports page passes neither and reads every completed round. The result is
 * shaped as the builders' round input. Callers keep their own STANDINGS row
 * mapping (the reports page passes a slim row, kiosk and public the whole row).
 * The team loader also reads the struck matches (`loadStruckTeamIds`, the
 * league regulation option; nothing read without it) and marks them.
 */
import { db } from "@/lib/db";
import { loadStruckTeamIds } from "@/lib/tiebreak/struck-teams";
import type { SystemInput } from "@/lib/tournament-types";
import { playedRoundsOf, TABLE_ROUND_STAGE_SELECT } from "@/lib/league/played-matches";
import { loadTableRule, tableRoundsWhere } from "@/lib/league/played-matches-load";
import type { GameResult } from "@/generated/prisma/client";
import type { StandingsRow } from "@/lib/tiebreak/types";
import type { TeamStandingsRow } from "@/lib/tiebreak/team-types";
import {
  buildCrosstableMatrix,
  buildTeamCrosstableMatrix,
  type CrosstableRow,
  type TeamCrosstableRow,
} from "./crosstable";

export interface CrosstableRoundsOptions {
  /** Only rounds with `roundNumber <= upToRound`; omitted = every completed round. */
  upToRound?: number;
  /** Only the rounds of this stage (multi-stage pipelines); omitted/empty = all. */
  stageId?: string;
}

/** Round input of `buildCrosstableMatrix`. */
export interface CrosstableRoundPairings {
  roundNumber: number;
  pairings: { whitePlayerId: string; blackPlayerId: string | null; result: GameResult; encounterResults?: unknown }[];
}

/** Round input of `buildTeamCrosstableMatrix`. */
export interface TeamCrosstableRoundPairings {
  roundNumber: number;
  teamPairings: {
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    /** A match struck by the league regulation (`loadStruckTeamIds`). */
    struck?: boolean;
  }[];
}

function completedRoundsWhere(tournamentId: string, options: CrosstableRoundsOptions) {
  return {
    tournamentId,
    status: "COMPLETED" as const,
    ...(options.upToRound !== undefined ? { roundNumber: { lte: options.upToRound } } : {}),
    ...(options.stageId ? { stageId: options.stageId } : {}),
  };
}

/** Completed rounds with their individual pairings, for `buildCrosstableMatrix`. */
export async function loadCrosstableRounds(
  tournamentId: string,
  options: CrosstableRoundsOptions = {},
): Promise<CrosstableRoundPairings[]> {
  const rounds = await db.round.findMany({
    where: completedRoundsWhere(tournamentId, options),
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          encounterResults: true,
        },
      },
    },
  });
  return crosstableRoundsOf(rounds);
}

/** Completed rounds with their team matches, for `buildTeamCrosstableMatrix`. */
export async function loadTeamCrosstableRounds(
  tournamentId: string,
  options: CrosstableRoundsOptions & {
    /**
     * The system on show (a stage's, else the tournament type): only a hint
     * that skips the rule's query for an individual system. A team round
     * robin stage of a league season (Phase 3, part C) also shows the decided
     * matches of rounds not completed yet, as its standings count them
     * (`playedRoundsOf`, keyed on each round's stage system).
     */
    type?: SystemInput;
    /**
     * A public table that holds captain results back (team leagues, Phase 5
     * review M1: its standings did, `reportCounts.held` of
     * `loadPublicTeamStandings`): the same matches are left out here
     * (`playedRoundsOf`).
     */
    holdBackUnreleased?: boolean;
  } = {},
): Promise<TeamCrosstableRoundPairings[]> {
  const loaded = await loadTableRule(tournamentId, db, options.type);
  const rule = options.holdBackUnreleased ? { ...loaded, holdBackUnreleased: true } : loaded;
  if (rule.league || rule.holdBackUnreleased) {
    const [rounds, struck] = await Promise.all([
      db.round.findMany({
        where: tableRoundsWhere(tournamentId, rule, options),
        orderBy: { roundNumber: "asc" },
        include: {
          ...TABLE_ROUND_STAGE_SELECT,
          teamPairings: {
            select: {
              homeTeamId: true,
              awayTeamId: true,
              homeScore: true,
              awayScore: true,
              // The match report's status (Phase 5 review M6): `playedRoundsOf` decides on it.
              reportStatus: true,
              boardPairings: { select: { result: true, blackPlayerId: true } },
            },
          },
        },
      }),
      loadStruckTeamIds(tournamentId, { upToRound: options.upToRound, stageId: options.stageId, publicView: options.holdBackUnreleased }),
    ]);
    return teamCrosstableRoundsOf(playedRoundsOf(rounds, rule), struck);
  }
  const [rounds, struck] = await Promise.all([
    db.round.findMany({
      where: completedRoundsWhere(tournamentId, options),
      orderBy: { roundNumber: "asc" },
      include: {
        teamPairings: {
          select: {
            homeTeamId: true,
            awayTeamId: true,
            homeScore: true,
            awayScore: true,
          },
        },
      },
    }),
    // The matches the standings strike (the league regulation option), as of
    // the same round and stage.
    loadStruckTeamIds(tournamentId, { upToRound: options.upToRound, stageId: options.stageId }),
  ]);
  return teamCrosstableRoundsOf(rounds, struck);
}

// ─── Pure shaping, shared with the Excel export ────────────────────────────
// The Excel export already holds the rounds (its one tournament query): it
// passes the COMPLETED ones through the same shaping and matrix builders as
// the reports page, so both print the same crosstable.

/** Rounds as `buildCrosstableMatrix` reads them. */
export function crosstableRoundsOf(
  rounds: readonly {
    roundNumber: number;
    pairings: readonly { whitePlayerId: string; blackPlayerId: string | null; result: GameResult; encounterResults?: unknown }[];
  }[],
): CrosstableRoundPairings[] {
  return rounds.map((r) => ({
    roundNumber: r.roundNumber,
    pairings: r.pairings.map((p) => ({
      whitePlayerId: p.whitePlayerId,
      blackPlayerId: p.blackPlayerId,
      result: p.result,
      ...(p.encounterResults != null ? { encounterResults: p.encounterResults } : {}),
    })),
  }));
}

/**
 * Rounds as `buildTeamCrosstableMatrix` reads them; a match of a team in
 * `struckTeamIds` (`loadStruckTeamIds`) is marked `struck`.
 */
export function teamCrosstableRoundsOf(
  rounds: readonly {
    roundNumber: number;
    teamPairings: readonly {
      homeTeamId: string;
      awayTeamId: string | null;
      homeScore: number;
      awayScore: number;
    }[];
  }[],
  struckTeamIds: ReadonlySet<string> = new Set(),
): TeamCrosstableRoundPairings[] {
  return rounds.map((r) => ({
    roundNumber: r.roundNumber,
    teamPairings: r.teamPairings.map((tp) => ({
      homeTeamId: tp.homeTeamId,
      awayTeamId: tp.awayTeamId,
      homeScore: tp.homeScore,
      awayScore: tp.awayScore,
      ...(struckTeamIds.has(tp.homeTeamId) || (tp.awayTeamId !== null && struckTeamIds.has(tp.awayTeamId))
        ? { struck: true }
        : {}),
    })),
  }));
}

/** The print crosstable: standings order × the given rounds. */
export function crosstableReportRows(
  standingsRows: readonly Pick<StandingsRow, "playerId" | "name" | "rating" | "rank" | "score">[],
  rounds: CrosstableRoundPairings[],
): CrosstableRow[] {
  const standingsPlayers = standingsRows.map((r) => ({
    playerId: r.playerId,
    name: r.name,
    rating: r.rating,
    rank: r.rank,
    score: r.score,
  }));
  return buildCrosstableMatrix(standingsPlayers, rounds);
}

/** The print team crosstable: team standings order × the given rounds. */
export function teamCrosstableReportRows(
  teamStandingsRows: readonly Pick<
    TeamStandingsRow,
    "teamId" | "name" | "rank" | "matchPoints" | "gamePoints" | "penalty" | "forfeitDeduction"
  >[],
  rounds: TeamCrosstableRoundPairings[],
): TeamCrosstableRow[] {
  const teamEntries = teamStandingsRows.map((r) => ({
    teamId: r.teamId,
    name: r.name,
    rank: r.rank,
    matchPoints: r.matchPoints,
    gamePoints: r.gamePoints,
    penalty: r.penalty,
    forfeitDeduction: r.forfeitDeduction,
  }));
  return buildTeamCrosstableMatrix(teamEntries, rounds);
}

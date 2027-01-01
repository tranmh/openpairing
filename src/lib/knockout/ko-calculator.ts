import { db } from "@/lib/db";
import {
  buildBracketRanking,
  individualBracketRounds,
  teamBracketRounds,
} from "./bracket-ranking";
import { loadPublicBracketMatches } from "@/lib/league/held-results";

export interface KoStandingsEntry {
  rank: number;
  playerId: string;
  playerName: string;
  eliminatedInRound: string | null; // label like "Quarter-Final" or null if still in
}

export interface KoStandingsResult {
  entries: KoStandingsEntry[];
  isComplete: boolean;
}

/** The Round columns the bracket ranking reads. */
const BRACKET_ROUND_SELECT = {
  roundNumber: true,
  koBracketType: true,
  koRoundIndex: true,
  koTiebreakStage: true,
  koParentRoundNumber: true,
  koManualResolutions: true,
} as const;

/** The Tournament columns the bracket ranking reads. */
const BRACKET_TOURNAMENT_SELECT = {
  status: true,
  koTotalRounds: true,
  koBracketFormat: true,
  koGrandFinalMode: true,
} as const;

/**
 * Which rounds a knockout standings reads: the whole tournament (default), or
 * one stage of a pipeline and / or the rounds up to one round number — the
 * public `standings.json` and the kiosk table ask for "after round n"
 * (follow-up F-A8).
 */
export interface KoStandingsOptions {
  stageId?: string;
  upToRound?: number;
  /**
   * A public surface (team leagues, Phase 6 item 7): a team match whose
   * captain report awaits approval in a division that does not release
   * results before approval has no winner yet (`loadPublicBracketMatches`;
   * the flag is read only when a match awaits approval). The dashboard
   * leaves it unset: every entered result.
   */
  publicView?: boolean;
}

function roundWhere(tournamentId: string, options: Pick<KoStandingsOptions, "stageId" | "upToRound">) {
  return {
    tournamentId,
    ...(options.stageId ? { stageId: options.stageId } : {}),
    ...(options.upToRound !== undefined ? { roundNumber: { lte: options.upToRound } } : {}),
  };
}

/**
 * Calculate knockout standings from the bracket rounds (`buildBracketRanking`):
 * every entrant from round 1 on, the players still in at rank 1, the
 * eliminated by the bracket round they went out in — the third-place match
 * and, in double elimination, the loser bracket and the grand final included.
 *
 * Tiebreak sub-rounds (koTiebreakStage != null) are folded into their parent
 * bracket round — counting them as standalone rounds would corrupt the ranks.
 */
export async function calculateKoStandings(
  tournamentId: string,
  options: KoStandingsOptions = {},
): Promise<KoStandingsResult> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: BRACKET_TOURNAMENT_SELECT,
  });

  const rounds = await db.round.findMany({
    where: roundWhere(tournamentId, options),
    orderBy: { roundNumber: "asc" },
    select: {
      ...BRACKET_ROUND_SELECT,
      pairings: {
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

  const players = await db.player.findMany({
    where: { tournamentId },
    select: { id: true, name: true, active: true },
  });
  const playerMap = new Map(players.map((p) => [p.id, p.name]));

  const ranking = buildBracketRanking({
    rounds: individualBracketRounds(rounds),
    koTotalRounds: tournament?.koTotalRounds ?? null,
    doubleElimination: tournament?.koBracketFormat === "DOUBLE_ELIMINATION",
    grandFinalMode: tournament?.koGrandFinalMode ?? null,
    withdrawn: new Set(players.filter((p) => p.active === false).map((p) => p.id)),
  });

  const entries: KoStandingsEntry[] = ranking.map((r) => ({
    rank: r.rank,
    playerId: r.playerId,
    playerName: playerMap.get(r.playerId) ?? "Unknown",
    eliminatedInRound: null,
  }));

  return { entries, isComplete: tournament?.status === "COMPLETED" };
}

/**
 * Calculate team knockout standings (single elimination; same ranking).
 */
export async function calculateTeamKoStandings(
  tournamentId: string,
  options: KoStandingsOptions = {},
): Promise<KoStandingsResult> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: BRACKET_TOURNAMENT_SELECT,
  });

  const rounds = await db.round.findMany({
    where: roundWhere(tournamentId, options),
    orderBy: { roundNumber: "asc" },
    select: {
      ...BRACKET_ROUND_SELECT,
      teamPairings: {
        select: {
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
          // Read only for a public view (no change to the dashboard's query).
          ...(options.publicView ? { reportStatus: true as const } : {}),
          boardPairings: { select: { result: true } },
        },
      },
    },
  });
  const shown = options.publicView ? await loadPublicBracketMatches(tournamentId, rounds) : rounds;

  const teams = await db.team.findMany({
    where: { tournamentId },
    select: { id: true, name: true, active: true },
  });
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));

  const ranking = buildBracketRanking({
    rounds: teamBracketRounds(shown),
    koTotalRounds: tournament?.koTotalRounds ?? null,
    doubleElimination: false,
    grandFinalMode: null,
    withdrawn: new Set(teams.filter((t) => t.active === false).map((t) => t.id)),
  });

  const entries: KoStandingsEntry[] = ranking.map((r) => ({
    rank: r.rank,
    playerId: r.playerId,
    playerName: teamMap.get(r.playerId) ?? "Unknown",
    eliminatedInRound: null,
  }));

  return { entries, isComplete: tournament?.status === "COMPLETED" };
}

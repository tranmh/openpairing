/**
 * The round as the arbiter's pairing views read it back
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3): one loader for the
 * round GET / PATCH (`rounds/[roundNumber]`), the pairing editor's save
 * (`rounds/[roundNumber]/pairings`, through `loadRoundWithPairings` in
 * `src/lib/pairing/manual-edit-reads.ts`) and the colour swap
 * (`rounds/[roundNumber]/pairings/swap-colors`). Reads through `db`, outside
 * any transaction.
 *
 * Every game (and every board) carries its matched broadcast game, for the
 * live badge: each caller's view replaces its round with the answer. Only
 * the round route reads the team matches (`teamMatches`).
 *
 * Also `scoresBeforeForRound`, the points carried into the round that only
 * the round GET adds to this shape.
 */
import { db } from "@/lib/db";
import { isTeamTournament } from "@/lib/tournament-types";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { loadScoresBefore, type ScoresBeforePayload } from "@/lib/pairing/scores-before";
import { stageSystemForTournamentType } from "@/lib/stages/mapping";

const PLAYER_SELECT = {
  select: { id: true, name: true, ratingNational: true, ratingInternational: true, startingRank: true },
} as const;

/**
 * Matched broadcast game, for the live badge in the pairings view, and the
 * online game's status: a started one locks its game in the pairing editors
 * (`isLockedGame`, src/lib/pairing/locked-games.ts).
 */
const BROADCAST_GAME = {
  broadcastGame: { select: { id: true, status: true } },
  onlineGame: { select: { status: true } },
} as const;

const TEAM_ROSTER_SELECT = {
  select: {
    id: true,
    name: true,
    shortName: true,
    members: {
      orderBy: { boardNumber: "asc" as const },
      include: {
        player: PLAYER_SELECT,
      },
    },
  },
} as const;

export type LoadRoundOptions = {
  /**
   * Read the tournament type first and, for a team type, include the round's
   * team matches (in `TEAM_MATCH_ORDER`) with both rosters and their boards.
   * Only the round route reads them.
   */
  teamMatches: boolean;
};

/** The round with its games (board order) and players; null when there is none. */
export async function loadRound(tournamentId: string, roundNumber: number, options: LoadRoundOptions) {
  const tournament = options.teamMatches
    ? await db.tournament.findUnique({
        where: { id: tournamentId },
        select: { type: true },
      })
    : null;

  return db.round.findUnique({
    where: {
      tournamentId_roundNumber: { tournamentId, roundNumber },
    },
    include: {
      pairings: {
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
        include: {
          whitePlayer: PLAYER_SELECT,
          blackPlayer: PLAYER_SELECT,
          ...BROADCAST_GAME,
        },
      },
      ...(options.teamMatches
        ? {
            teamPairings: tournament?.type && isTeamTournament(tournament.type)
              ? {
                  orderBy: TEAM_MATCH_ORDER,
                  include: {
                    homeTeam: TEAM_ROSTER_SELECT,
                    awayTeam: TEAM_ROSTER_SELECT,
                    boardPairings: {
                      orderBy: { boardNumber: "asc" },
                      include: {
                        whitePlayer: PLAYER_SELECT,
                        blackPlayer: PLAYER_SELECT,
                        ...BROADCAST_GAME,
                      },
                    },
                  },
                }
              : false,
          }
        : {}),
    },
  });
}

/**
 * Points each player / team takes into this round, for the arbiter's pairing
 * list and manual-pairing editor. Only the GET carries them: the client keeps
 * them per round, separately from the pairings, so the mutation responses
 * (which re-select the round via loadRound) need not recompute standings.
 *
 * The round's STAGE system decides (a SWISS → KNOCKOUT pipeline's bracket
 * rounds get nothing), falling back to the tournament type for rounds without
 * a stage. Best effort: a failing standings computation must never break the
 * round payload itself, so it degrades to "no points shown".
 */
export async function scoresBeforeForRound(
  tournamentId: string,
  roundNumber: number,
  stageId: string | null,
): Promise<ScoresBeforePayload> {
  try {
    const stage = stageId
      ? await db.stage.findUnique({ where: { id: stageId }, select: { pairingSystem: true } })
      : null;
    let system = stage?.pairingSystem;
    if (!system) {
      const tournament = await db.tournament.findUnique({
        where: { id: tournamentId },
        select: { type: true },
      });
      if (!tournament) return {};
      system = stageSystemForTournamentType(tournament.type);
    }
    return await loadScoresBefore(tournamentId, roundNumber, system);
  } catch (err) {
    console.error("scoresBeforeForRound failed", err);
    return {};
  }
}

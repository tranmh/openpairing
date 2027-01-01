import { expandEncounter } from "@/lib/encounter/single-games";
import { rowPoints } from "./round-points";
import { getPlayerScore, isGameNotPlayed } from "./score";
import { creditsUnplayed, unplayedCreditCutoffs } from "./withdrawal";
import type {
  TournamentContext,
  PlayerData,
  RoundData,
  OpponentResult,
  TournamentSettings,
} from "./types";

/**
 * Build a pre-computed context from tournament data.
 * Called once per standings request and shared across all tiebreak functions.
 */
export function buildContext(
  players: PlayerData[],
  rounds: RoundData[],
  tournament: TournamentSettings,
  /**
   * Withdrawn player → last round whose byes / forfeits still count
   * (`unplayedCreditCutoffs`, read over every completed round by
   * `resolveCreditCutoffs`). Absent: derived from `rounds`.
   */
  creditCutoffs?: ReadonlyMap<string, number>,
): TournamentContext {
  const playerMap = new Map<string, PlayerData>();
  const playerScores = new Map<string, number>();
  const playerOpponents = new Map<string, OpponentResult[]>();

  for (const p of players) {
    playerMap.set(p.id, p);
    playerScores.set(p.id, p.pointsAdd ?? 0);
    playerOpponents.set(p.id, []);
  }

  // A withdrawn player (`active === false`; undefined counts as active) keeps
  // every game played at the board and the byes / forfeits scored before the
  // withdrawal; only those of rounds after it credit nothing (withdrawal.ts).
  const cutoffs =
    creditCutoffs ??
    unplayedCreditCutoffs(
      players.filter((p) => p.active === false).map((p) => p.id),
      rounds,
    );
  const credits = (playerId: string, result: RoundData["pairings"][number]["result"], roundNumber: number) =>
    playerMap.get(playerId)?.active !== false ||
    creditsUnplayed(result, roundNumber, cutoffs.get(playerId));

  for (const round of rounds) {
    for (const pairing of round.pairings) {
      const { whitePlayerId, blackPlayerId, result } = pairing;

      const whiteScore = rowPoints(tournament, round, pairing, true);
      if (credits(whitePlayerId, result, round.roundNumber)) {
        playerScores.set(
          whitePlayerId,
          (playerScores.get(whitePlayerId) ?? 0) + whiteScore,
        );
      }

      if (blackPlayerId) {
        const blackScore = rowPoints(tournament, round, pairing, false);
        if (credits(blackPlayerId, result, round.roundNumber)) {
          playerScores.set(
            blackPlayerId,
            (playerScores.get(blackPlayerId) ?? 0) + blackScore,
          );
        }

        // A forfeit, or a game left NOT_PLAYED in a closed round: no game.
        const forfeit = isGameNotPlayed(result);
        // Normalized 1/0.5/0 result for rating math — omit pairingsAccordingTo
        // so the points system never leaks into Elo/DWZ formulas.
        const whiteGameScore = getPlayerScore(result, true);
        const blackGameScore = getPlayerScore(result, false);
        // An encounter is rated game by game.
        const games = round.encounter && pairing.encounterResults != null ? expandEncounter(pairing) : null;
        const gamesOf = (id: string) =>
          games && {
            games: games.map((g) => ({
              gameScore: getPlayerScore(g.result, g.whitePlayerId === id),
              isForfeit: isGameNotPlayed(g.result),
            })),
          };
        playerOpponents.get(whitePlayerId)?.push({
          opponentId: blackPlayerId,
          score: whiteScore,
          gameScore: whiteGameScore,
          roundNumber: round.roundNumber,
          isForfeit: forfeit,
          ...gamesOf(whitePlayerId),
        });
        playerOpponents.get(blackPlayerId)?.push({
          opponentId: whitePlayerId,
          score: blackScore,
          gameScore: blackGameScore,
          roundNumber: round.roundNumber,
          isForfeit: forfeit,
          ...gamesOf(blackPlayerId),
        });
      }
    }
  }

  return { players: playerMap, rounds, playerScores, playerOpponents, tournament, creditCutoffs: cutoffs };
}

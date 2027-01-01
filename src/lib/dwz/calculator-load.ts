/** What the DWZ calculator starts from: a player's rating, their rated games so far and the game to come. */
import { db } from "@/lib/db";
import { loadHallRound } from "@/lib/hall/tables";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import { currentGames } from "@/lib/player-reports/store";
import { getPlayerScore, isForfeit } from "@/lib/tiebreak/score";
import { loadPlayerDwzHistory } from "./loader";

export interface CalculatorGame {
  round: number;
  opponent: string;
  /** 0: no DWZ. */
  rating: number;
  score: number;
}

export interface CalculatorStart {
  player: { id: string; name: string; dwz: number; index: number };
  games: CalculatorGame[];
  next: Omit<CalculatorGame, "score"> | null;
}

export async function loadCalculator(tournamentId: string, playerId: string): Promise<CalculatorStart | null> {
  const history = await loadPlayerDwzHistory(tournamentId, playerId, { publicView: true });
  if (!history) return null;
  const { player } = history;
  // A game on the board: rated for nobody without an opponent or a result yet.
  const games = history.rawGames
    .filter((g) => g.opponentId !== null && !isForfeit(g.result) && (["WHITE_WIN", "BLACK_WIN", "DRAW"] as string[]).includes(g.result))
    .map((g) => ({ round: g.roundNumber, opponent: g.opponentName ?? "", rating: g.opponentRating, score: getPlayerScore(g.result, g.isWhite) }))
    .sort((a, b) => a.round - b.round);
  const current = (await currentGames(tournamentId, [playerId])).get(playerId);
  let next: CalculatorStart["next"] = null;
  if (current?.black && !current.decided) {
    const shown = !current.team || (await loadHallRound(tournamentId, current.round, true))?.tables.some((t) => t.games.includes(current.id));
    const opponent = current.white.id === playerId ? current.black : current.white;
    const row = shown ? await db.player.findUnique({ where: { id: opponent.id }, select: { ratingNational: true, ratingNationalAtStart: true } }) : null;
    if (row) next = { round: current.round, opponent: opponent.name, rating: resolveStartRating(row.ratingNationalAtStart, row.ratingNational) };
  }
  return { player: { id: player.id, name: player.name, dwz: player.ratingOld, index: player.indexOld }, games, next };
}

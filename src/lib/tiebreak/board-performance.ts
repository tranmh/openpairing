import type { GameResult } from "@/generated/prisma/client";
import { getScoreForWhite, getScoreForBlack } from "./score";

export interface BoardPerformanceRow {
  boardNumber: number;
  entries: BoardPerformanceEntry[];
}

export interface BoardPerformanceEntry {
  teamId: string;
  teamName: string;
  playerId: string;
  playerName: string;
  rating: number;
  gamesPlayed: number;
  score: number;
  percentage: number;
}

interface BoardPairingInput {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  whitePlayerName: string;
  blackPlayerName: string | null;
  whitePlayerRating: number;
  blackPlayerRating: number;
  homeTeamId: string;
  homeTeamName: string;
  awayTeamId: string | null;
  awayTeamName: string | null;
  /**
   * The side white sat for when the board was seated (`BoardPairing.whiteIsHome`).
   * Absent / null (a row without a recorded side): white counts for the home team.
   */
  whiteIsHome?: boolean | null;
}

/**
 * Calculate board performance from flat board pairing data.
 * Pure function — no DB access.
 */
export function calculateBoardPerformanceFromData(
  boardPairings: BoardPairingInput[],
  boardCount: number,
): BoardPerformanceRow[] {
  // Group by board number
  const byBoard = new Map<number, BoardPairingInput[]>();
  for (const bp of boardPairings) {
    if (!byBoard.has(bp.boardNumber)) byBoard.set(bp.boardNumber, []);
    byBoard.get(bp.boardNumber)!.push(bp);
  }

  const rows: BoardPerformanceRow[] = [];

  for (let board = 1; board <= boardCount; board++) {
    const pairings = byBoard.get(board) ?? [];

    // Accumulate per-player stats
    const playerStats = new Map<string, {
      teamId: string;
      teamName: string;
      playerName: string;
      rating: number;
      gamesPlayed: number;
      score: number;
    }>();

    for (const bp of pairings) {
      if (bp.result === "NOT_PLAYED") continue;
      // The teams the two players sat for (colours alternate between the boards).
      const home = { id: bp.homeTeamId, name: bp.homeTeamName };
      const away = bp.awayTeamId ? { id: bp.awayTeamId, name: bp.awayTeamName ?? bp.homeTeamName } : home;
      const [whiteTeam, blackTeam] = bp.whiteIsHome === false ? [away, home] : [home, away];

      // White player
      const wKey = bp.whitePlayerId;
      if (!playerStats.has(wKey)) {
        playerStats.set(wKey, {
          teamId: whiteTeam.id,
          teamName: whiteTeam.name,
          playerName: bp.whitePlayerName,
          rating: bp.whitePlayerRating,
          gamesPlayed: 0,
          score: 0,
        });
      }
      const wStats = playerStats.get(wKey)!;
      wStats.gamesPlayed += 1;
      wStats.score += getScoreForWhite(bp.result);

      // Black player (if not bye)
      if (bp.blackPlayerId) {
        const bKey = bp.blackPlayerId;
        if (!playerStats.has(bKey)) {
          playerStats.set(bKey, {
            teamId: blackTeam.id,
            teamName: blackTeam.name,
            playerName: bp.blackPlayerName!,
            rating: bp.blackPlayerRating,
            gamesPlayed: 0,
            score: 0,
          });
        }
        const bStats = playerStats.get(bKey)!;
        bStats.gamesPlayed += 1;
        bStats.score += getScoreForBlack(bp.result);
      }
    }

    const entries: BoardPerformanceEntry[] = Array.from(playerStats.entries()).map(
      ([playerId, stats]) => ({
        teamId: stats.teamId,
        teamName: stats.teamName,
        playerId,
        playerName: stats.playerName,
        rating: stats.rating,
        gamesPlayed: stats.gamesPlayed,
        score: stats.score,
        percentage: stats.gamesPlayed > 0
          ? Math.round((stats.score / stats.gamesPlayed) * 100)
          : 0,
      }),
    );

    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.percentage - a.percentage;
    });

    rows.push({ boardNumber: board, entries });
  }

  return rows;
}

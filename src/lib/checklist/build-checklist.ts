import type { GameResult } from "@/generated/prisma/client";
import { gameResultToScore } from "@/lib/pairing/converter";

export interface ChecklistEntry {
  playerId: string;
  name: string;
  rating: number;
  startingRank: number;
  score: number;
  colorHistory: ("W" | "B" | "bye" | null)[];
  opponents: ({
    name: string;
    result: string;
  } | null)[];
  floatStatus: "up" | "down" | null;
}

export interface ChecklistRound {
  roundNumber: number;
  pairings: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: GameResult;
    encounterResults?: unknown;
    whitePlayer: { id: string; name: string };
    blackPlayer: { id: string; name: string } | null;
  }[];
}

export interface ChecklistPlayer {
  id: string;
  name: string;
  rating: number;
  startingRank: number;
}

/** The points of one row for one player. */
export type ChecklistPoints = (
  round: ChecklistRound,
  pairing: ChecklistRound["pairings"][number],
  isWhite: boolean,
) => number;

const ordinaryPoints: ChecklistPoints = (_round, pairing, isWhite) =>
  isWhite ? gameResultToScore(pairing.result) : scoreForBlack(pairing.result);

export function buildChecklist(
  players: ChecklistPlayer[],
  rounds: ChecklistRound[],
  /** Encounters score by their own rules (`encounterPoints`); default 1 / ½ / 0. */
  points: ChecklistPoints = ordinaryPoints,
): ChecklistEntry[] {
  const entries: ChecklistEntry[] = [];

  for (const player of players) {
    const colorHistory: ("W" | "B" | "bye" | null)[] = [];
    const opponents: ({ name: string; result: string } | null)[] = [];
    let score = 0;

    for (const round of rounds) {
      const pairing = round.pairings.find(
        (p) => p.whitePlayerId === player.id || p.blackPlayerId === player.id,
      );

      if (!pairing) {
        colorHistory.push(null);
        opponents.push(null);
        continue;
      }

      const isWhite = pairing.whitePlayerId === player.id;
      const isBye = pairing.blackPlayerId === null;

      if (isBye) {
        colorHistory.push("bye");
        const byeScore = points(round, pairing, true);
        opponents.push({ name: "bye", result: String(byeScore) });
        score += byeScore;
      } else if (isWhite) {
        colorHistory.push("W");
        const pointsForWhite = points(round, pairing, true);
        opponents.push({
          name: pairing.blackPlayer?.name ?? "?",
          result: String(pointsForWhite),
        });
        score += pointsForWhite;
      } else {
        colorHistory.push("B");
        const pointsForBlack = points(round, pairing, false);
        opponents.push({
          name: pairing.whitePlayer.name,
          result: String(pointsForBlack),
        });
        score += pointsForBlack;
      }
    }

    // Float status: compare player's score before last round to opponent's score before last round
    let floatStatus: "up" | "down" | null = null;
    if (rounds.length > 0) {
      const lastRound = rounds[rounds.length - 1];
      const lastPairing = lastRound.pairings.find(
        (p) => p.whitePlayerId === player.id || p.blackPlayerId === player.id,
      );

      if (lastPairing && lastPairing.blackPlayerId !== null) {
        const isWhiteLast = lastPairing.whitePlayerId === player.id;
        const opponentId = isWhiteLast
          ? lastPairing.blackPlayerId!
          : lastPairing.whitePlayerId;

        // Compute scores before the last round for both players
        const playerScoreBefore = computeScoreBeforeRound(
          player.id,
          rounds.slice(0, -1),
          points,
        );
        const opponentScoreBefore = computeScoreBeforeRound(
          opponentId,
          rounds.slice(0, -1),
          points,
        );

        if (playerScoreBefore > opponentScoreBefore) {
          floatStatus = "down";
        } else if (playerScoreBefore < opponentScoreBefore) {
          floatStatus = "up";
        }
      }
    }

    entries.push({
      playerId: player.id,
      name: player.name,
      rating: player.rating,
      startingRank: player.startingRank,
      score,
      colorHistory,
      opponents,
      floatStatus,
    });
  }

  // Sort by starting rank
  entries.sort((a, b) => a.startingRank - b.startingRank);

  return entries;
}

function scoreForBlack(result: GameResult): number {
  if (result === "DRAW" || result === "DRAW_FORFEIT" || result === "HALF_POINT_BYE") return 0.5;
  if (result === "BLACK_WIN" || result === "BLACK_WIN_FORFEIT") return 1;
  return 0;
}

function computeScoreBeforeRound(
  playerId: string,
  rounds: ChecklistRound[],
  points: ChecklistPoints,
): number {
  let score = 0;
  for (const round of rounds) {
    const pairing = round.pairings.find(
      (p) => p.whitePlayerId === playerId || p.blackPlayerId === playerId,
    );
    if (!pairing) continue;

    score += points(round, pairing, pairing.whitePlayerId === playerId);
  }
  return score;
}

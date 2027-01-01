// src/lib/fide/title-certificate.ts
//
// Builds the per-player data for the FIDE "Certificate of Title Result" (IT1)
// report. Each certificate documents the rated games a player achieved a title
// norm with: opponent details, score, average opponent rating, rating
// performance and which norm(s) were achieved.
//
// A certificate is only produced for players who achieved at least one norm.
import type { GameResult, TimeControlType } from "@/generated/prisma/client";
import { getScoreForWhite, getScoreForBlack, isForfeit } from "@/lib/tiebreak/score";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isQuickGame } from "@/lib/match-format/sections";
import { selectReportedPlayers } from "@/lib/player-participation";
import {
  calculateNormEligibility,
  calculatePerformanceRating,
  getPerformanceThreshold,
  type NormOpponent,
  type NormType,
} from "./title-norm";

export interface CertificatePlayer {
  id: string;
  name: string;
  fideId: string | null;
  federation: string | null;
  title: string | null;
  ratingInternational: number;
  birthDate: Date | null;
  sex: string | null;
  /**
   * False for a withdrawn (deactivated) player: still an opponent for norm
   * purposes, and still certified if they played. Absent = active.
   */
  active?: boolean;
}

export interface CertificatePairing {
  whitePlayerId: string | null;
  blackPlayerId: string | null;
  result: string;
  /** The single games of a Swiss encounter: each is a game of the certificate. */
  encounterResults?: unknown;
  /** A rapid or blitz game of a match of several formats is no norm game. */
  gameFormat?: TimeControlType | null;
}

export interface CertificateRound {
  roundNumber: number;
  pairings: CertificatePairing[];
}

export interface CertificateGame {
  round: number;
  opponentName: string;
  opponentFideId: string | null;
  opponentFederation: string | null;
  opponentTitle: string | null;
  opponentRating: number;
  color: "white" | "black";
  /** Score from the certificate holder's perspective: 1 / 0.5 / 0. */
  score: number;
}

export interface AchievedNorm {
  normType: NormType;
  performanceRating: number;
  requiredPerformance: number;
}

export interface TitleCertificate {
  playerId: string;
  playerName: string;
  fideId: string | null;
  federation: string | null;
  title: string | null;
  rating: number;
  birthDate: Date | null;
  games: CertificateGame[];
  gameCount: number;
  score: number;
  averageOpponentRating: number;
  performanceRating: number;
  achievedNorms: AchievedNorm[];
}

/**
 * Build title-result certificates for every player who achieved a norm.
 *
 * Only rated games count toward a norm, so forfeits, byes and unplayed games
 * are excluded — mirroring the norm-list report logic. Pass the whole roster
 * including withdrawn players: games against them are norm games.
 */
export function buildTitleCertificates(
  players: CertificatePlayer[],
  rounds: CertificateRound[],
): TitleCertificate[] {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const certificates: TitleCertificate[] = [];
  const reported = selectReportedPlayers(
    players,
    rounds.flatMap((round) => round.pairings),
  );

  for (const player of reported) {
    const games: CertificateGame[] = [];
    const opponents: NormOpponent[] = [];
    let score = 0;

    for (const round of rounds) {
      for (const pairing of round.pairings.flatMap(expandEncounter)) {
        const result = pairing.result as GameResult;
        if (result === "NOT_PLAYED") continue;
        if (isForfeit(result) || isQuickGame(pairing)) continue;

        let isWhite: boolean;
        let opponentId: string | null;
        if (pairing.whitePlayerId === player.id && pairing.blackPlayerId) {
          isWhite = true;
          opponentId = pairing.blackPlayerId;
        } else if (pairing.blackPlayerId === player.id && pairing.whitePlayerId) {
          isWhite = false;
          opponentId = pairing.whitePlayerId;
        } else {
          continue;
        }

        const opp = playerMap.get(opponentId);
        if (!opp) continue;

        const gameScore = isWhite
          ? getScoreForWhite(result)
          : getScoreForBlack(result);
        score += gameScore;
        opponents.push({
          ratingInternational: opp.ratingInternational,
          title: opp.title,
          federation: opp.federation,
        });
        games.push({
          round: round.roundNumber,
          opponentName: opp.name,
          opponentFideId: opp.fideId,
          opponentFederation: opp.federation,
          opponentTitle: opp.title,
          opponentRating: opp.ratingInternational,
          color: isWhite ? "white" : "black",
          score: gameScore,
        });
      }
    }

    const eligibility = calculateNormEligibility(
      {
        name: player.name,
        id: player.id,
        ratingInternational: player.ratingInternational,
        sex: player.sex,
      },
      opponents,
      score,
    );

    const achievedNorms: AchievedNorm[] = eligibility.norms
      .filter((n) => n.achieved)
      .map((n) => ({
        normType: n.normType,
        performanceRating: n.performanceRating,
        requiredPerformance: getPerformanceThreshold(n.normType),
      }));

    if (achievedNorms.length === 0) continue;

    const opponentRatings = opponents.map((o) => o.ratingInternational);
    const averageOpponentRating =
      opponentRatings.length > 0
        ? Math.round(
            opponentRatings.reduce((s, r) => s + r, 0) / opponentRatings.length,
          )
        : 0;
    const performanceRating = calculatePerformanceRating(score, opponentRatings);

    games.sort((a, b) => a.round - b.round);

    certificates.push({
      playerId: player.id,
      playerName: player.name,
      fideId: player.fideId,
      federation: player.federation,
      title: player.title,
      rating: player.ratingInternational,
      birthDate: player.birthDate,
      games,
      gameCount: games.length,
      score,
      averageOpponentRating,
      performanceRating,
      achievedNorms,
    });
  }

  // Best performance first, so the most significant results lead the report.
  certificates.sort((a, b) => b.performanceRating - a.performanceRating);
  return certificates;
}

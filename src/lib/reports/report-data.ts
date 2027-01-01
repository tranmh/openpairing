// src/lib/reports/report-data.ts
//
// Report data shared by the dashboard reports page (HTML print views in
// `reports/_views/`) and the Excel export (`src/lib/export/excel-reports.ts`).
// The HTML page is the reference: these builders are its code, and Excel
// calls them with the rows of its own tournament query. Pure functions, no
// database access: each surface keeps its query, and the parity test
// (`src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx`)
// runs both against one tournament.

import type { GameResult } from "@/generated/prisma/client";
import {
  calculateNormEligibility,
  calculatePerformanceRating,
  collectNormGames,
  type NormOpponent,
  type NormPairing,
  type PlayerNormEligibility,
} from "@/lib/fide/title-norm";
import { expandEncounter } from "@/lib/encounter/single-games";
import { selectReportedPlayers } from "@/lib/player-participation";
import { getScoreForWhite, getScoreForBlack, isForfeit } from "@/lib/tiebreak/score";
import type { PlayerCardData } from "./types";

// ─── Title norms (norm list, IT3) ───────────────────────────────────────────

/** The player fields the norm builders read. */
export interface NormReportPlayer {
  id: string;
  name: string;
  ratingInternational: number;
  sex: string | null;
  title: string | null;
  federation: string | null;
  active: boolean;
}

/**
 * Norm eligibility, unsorted, of every player a norm report lists: the active
 * players plus every withdrawn player who played one of `completedRounds`'
 * games (`selectReportedPlayers`). Opponents come from the whole roster, and
 * only played games count: NOT_PLAYED, forfeits and byes are skipped
 * (`collectNormGames`). Pass the COMPLETED rounds only.
 */
export function buildNormEligibilities(
  players: readonly NormReportPlayer[],
  completedRounds: readonly { pairings: readonly NormPairing[] }[],
): PlayerNormEligibility[] {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  return selectReportedPlayers(
    players,
    completedRounds.flatMap((round) => round.pairings),
  ).map((player) => {
    const { opponents, score } = collectNormGames(player.id, completedRounds, playerMap);
    return calculateNormEligibility(player, opponents, score);
  });
}

/**
 * Norm-list order, sorting in place: norm achievers first, then by the
 * performance rating of the first norm, descending (stable for ties).
 */
export function sortNormEligibilities(
  eligibilities: PlayerNormEligibility[],
): PlayerNormEligibility[] {
  return eligibilities.sort((a, b) => {
    const aHasNorm = a.norms.some((n) => n.achieved) ? 1 : 0;
    const bHasNorm = b.norms.some((n) => n.achieved) ? 1 : 0;
    if (aHasNorm !== bHasNorm) return bHasNorm - aHasNorm;
    const aPerf = a.norms.length > 0 ? a.norms[0].performanceRating : 0;
    const bPerf = b.norms.length > 0 ? b.norms[0].performanceRating : 0;
    return bPerf - aPerf;
  });
}

/** The players who achieved at least one norm, in input order. */
export function normAchievers(
  eligibilities: readonly PlayerNormEligibility[],
): PlayerNormEligibility[] {
  return eligibilities.filter((e) => e.norms.some((n) => n.achieved));
}

/** Every achieved norm, comma-separated ("IM, WGM, WIM"). */
export function achievedNormLabel(eligibility: PlayerNormEligibility): string {
  return eligibility.norms
    .filter((n) => n.achieved)
    .map((n) => n.normType)
    .join(", ");
}

// ─── Player cards ───────────────────────────────────────────────────────────

/** The player fields a player card shows. */
export interface PlayerCardPlayer extends NormReportPlayer {
  ratingNational: number;
  dwzIndex: number | null;
  fideId: string | null;
  nationalId: string | null;
  club: string | null;
  birthDate: Date | null;
  startingRank: number;
}

/** A round as the player cards read it: every pairing with both players. */
export interface PlayerCardRound {
  roundNumber: number;
  pairings: readonly {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: GameResult | string;
    /** The single games of a Swiss encounter: one row of the card each. */
    encounterResults?: unknown;
    whitePlayer: { name: string; ratingInternational: number } | null;
    blackPlayer: { name: string; ratingInternational: number } | null;
  }[];
}

/**
 * One card per player the report lists (the active players plus every
 * withdrawn player who appears in a pairing of `rounds`), in `players` order.
 * Pass EVERY round, played or not: a card shows each pairing the player is in
 * (a pending game with an empty result, a bye that is already set) and has no
 * row for a round the player is not paired in. The total sums every entered
 * result; the game count, the performance rating and (when `ratedFide`) the
 * norm check read the entered results with an opponent, forfeits excluded
 * from the rating figures: the performance and the norm check score the
 * played games only (a bye's or forfeit's point is in the total, not in them).
 */
export function buildPlayerCards(
  allPlayers: readonly PlayerCardPlayer[],
  rounds: readonly PlayerCardRound[],
  ratedFide: boolean,
): PlayerCardData[] {
  const playerMap = new Map(allPlayers.map((p) => [p.id, p]));
  const players = selectReportedPlayers(
    allPlayers,
    rounds.flatMap((round) => round.pairings),
  );

  return players.map((player) => {
    const roundEntries: PlayerCardData["rounds"] = [];
    let totalScore = 0;
    let gameCount = 0;
    const opponentRatings: number[] = [];
    // The points of the played games only (no bye, forfeit or pending game):
    // the performance and the norm check divide them by the opponents above,
    // as the norm list does (`collectNormGames`).
    let ratedScore = 0;
    const normOpponents: NormOpponent[] = [];
    let normScore = 0;

    for (const round of rounds) {
      for (const pairing of round.pairings.flatMap(expandEncounter)) {
        const result = pairing.result as GameResult;

        if (pairing.whitePlayerId === player.id) {
          roundEntries.push({
            roundNumber: round.roundNumber,
            opponentName: pairing.blackPlayer?.name ?? null,
            opponentRating: pairing.blackPlayer?.ratingInternational ?? null,
            color: "W",
            result,
          });

          if (result !== "NOT_PLAYED") {
            const points = getScoreForWhite(result);
            totalScore += points;
            gameCount++;

            if (!isForfeit(result) && pairing.blackPlayer) {
              opponentRatings.push(pairing.blackPlayer.ratingInternational);
              ratedScore += points;
              const opp = playerMap.get(pairing.blackPlayerId!);
              if (opp) {
                normOpponents.push({
                  ratingInternational: opp.ratingInternational,
                  title: opp.title,
                  federation: opp.federation,
                });
                normScore += points;
              }
            }
          }
        } else if (pairing.blackPlayerId === player.id) {
          roundEntries.push({
            roundNumber: round.roundNumber,
            opponentName: pairing.whitePlayer?.name ?? null,
            opponentRating: pairing.whitePlayer?.ratingInternational ?? null,
            color: "B",
            result,
          });

          if (result !== "NOT_PLAYED") {
            const points = getScoreForBlack(result);
            totalScore += points;
            gameCount++;

            if (!isForfeit(result) && pairing.whitePlayer) {
              opponentRatings.push(pairing.whitePlayer.ratingInternational);
              ratedScore += points;
              const opp = playerMap.get(pairing.whitePlayerId);
              if (opp) {
                normOpponents.push({
                  ratingInternational: opp.ratingInternational,
                  title: opp.title,
                  federation: opp.federation,
                });
                normScore += points;
              }
            }
          }
        }
      }
    }

    const performanceRating = calculatePerformanceRating(ratedScore, opponentRatings);

    let norms = null;
    if (ratedFide) {
      norms = calculateNormEligibility(player, normOpponents, normScore).norms;
    }

    return {
      name: player.name,
      title: player.title,
      ratingInternational: player.ratingInternational,
      ratingNational: player.ratingNational,
      dwzIndex: player.dwzIndex,
      fideId: player.fideId,
      nationalId: player.nationalId,
      federation: player.federation,
      club: player.club,
      birthDate: player.birthDate,
      startingRank: player.startingRank,
      totalScore,
      gameCount,
      performanceRating,
      norms,
      rounds: roundEntries,
    };
  });
}

// ─── Arbiter report ─────────────────────────────────────────────────────────

/**
 * The arbiter report's player figures: every registered player, withdrawn
 * ones included, and those with a FIDE rating. The page counts them with two
 * queries; Excel passes its roster.
 */
export function arbiterReportCounts(
  players: readonly { ratingInternational: number }[],
): { playerCount: number; fideRatedCount: number } {
  return {
    playerCount: players.length,
    fideRatedCount: players.filter((p) => p.ratingInternational > 0).length,
  };
}

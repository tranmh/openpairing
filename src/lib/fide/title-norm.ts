// src/lib/fide/title-norm.ts
import type { GameResult, TimeControlType } from "@/generated/prisma/client";
import { expandEncounter } from "@/lib/encounter/single-games";
import { isQuickGame } from "@/lib/match-format/sections";
import { getScoreForWhite, getScoreForBlack, isForfeit } from "@/lib/tiebreak/score";
import { getRatingDifference } from "./fide-tables";

export type NormType = "GM" | "IM" | "WGM" | "WIM";

export interface NormCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface NormResult {
  normType: NormType;
  achieved: boolean;
  performanceRating: number;
  checks: NormCheck[];
}

export interface PlayerNormEligibility {
  playerName: string;
  playerId: string;
  fideRating: number;
  score: number;
  gameCount: number;
  norms: NormResult[];
}

export interface NormOpponent {
  ratingInternational: number;
  title: string | null;
  federation: string | null;
}

// --- Thresholds ---

const MIN_GAMES: Record<NormType, number> = { GM: 9, IM: 7, WGM: 7, WIM: 7 };
const MIN_AVG_OPP_RATING: Record<NormType, number> = {
  GM: 2380,
  IM: 2230,
  WGM: 2180,
  WIM: 2030,
};
const PERFORMANCE_THRESHOLD: Record<NormType, number> = {
  GM: 2600,
  IM: 2450,
  WGM: 2400,
  WIM: 2250,
};

const TITLED_SET = new Set([
  "GM",
  "IM",
  "WGM",
  "WIM",
  "FM",
  "WFM",
  "CM",
  "WCM",
]);
const GM_PLUS = new Set(["GM"]);
const IM_PLUS = new Set(["GM", "IM"]);

// --- Individual check functions ---

export function checkMinGames(
  gameCount: number,
  normType: NormType,
): NormCheck {
  const min = MIN_GAMES[normType];
  return {
    name: "Minimum games",
    passed: gameCount >= min,
    detail: `${gameCount} games played (need ${min}+)`,
  };
}

export function checkMinOpponentRating(
  avgRating: number,
  normType: NormType,
): NormCheck {
  const min = MIN_AVG_OPP_RATING[normType];
  return {
    name: "Average opponent rating",
    passed: avgRating >= min,
    detail: `Average opponent rating ${Math.round(avgRating)} (need ${min}+)`,
  };
}

export function checkFederationDiversity(opponents: NormOpponent[]): NormCheck {
  const feds = new Map<string, number>();
  for (const opp of opponents) {
    if (opp.federation) {
      feds.set(opp.federation, (feds.get(opp.federation) ?? 0) + 1);
    }
  }

  const fedCount = feds.size;
  const maxFromOneFed = Math.max(...feds.values(), 0);
  const maxPercent =
    opponents.length > 0 ? maxFromOneFed / opponents.length : 0;

  const minFeds = opponents.length >= 9 ? 3 : 2;
  const passed = fedCount >= minFeds && maxPercent <= 0.6;

  return {
    name: "Federation diversity",
    passed,
    detail: `${fedCount} federations, max ${Math.round(maxPercent * 100)}% from one (need ${minFeds}+ feds, max 60%)`,
  };
}

export function checkTitledOpponents(
  opponents: NormOpponent[],
  normType: NormType,
): NormCheck {
  const titled = opponents.filter(
    (o) => o.title && TITLED_SET.has(o.title),
  );
  const titledCount = titled.length;
  const halfOrMore = titledCount >= Math.ceil(opponents.length / 2);

  let specialCount = 0;
  let specialLabel = "";

  if (normType === "GM") {
    specialCount = opponents.filter(
      (o) => o.title && GM_PLUS.has(o.title),
    ).length;
    specialLabel = "GMs";
  } else if (normType === "IM") {
    specialCount = opponents.filter(
      (o) => o.title && IM_PLUS.has(o.title),
    ).length;
    specialLabel = "IM+ titled";
  } else {
    // WGM/WIM: just need 3 titled opponents
    return {
      name: "Titled opponents",
      passed: titledCount >= 3,
      detail: `${titledCount} titled opponents (need 3+)`,
    };
  }

  const passed = specialCount >= 3 && halfOrMore;
  return {
    name: "Titled opponents",
    passed,
    detail: `${specialCount} ${specialLabel}, ${titledCount}/${opponents.length} titled (need 3+ ${specialLabel}, 50%+ titled)`,
  };
}

/** Required rating performance (Rp) for a norm — the FIDE threshold. */
export function getPerformanceThreshold(normType: NormType): number {
  return PERFORMANCE_THRESHOLD[normType];
}

export function checkPerformanceThreshold(
  performanceRating: number,
  normType: NormType,
): NormCheck {
  const threshold = PERFORMANCE_THRESHOLD[normType];
  return {
    name: "Performance rating",
    passed: performanceRating >= threshold,
    detail: `Performance ${Math.round(performanceRating)} (need ${threshold}+)`,
  };
}

/**
 * Calculate FIDE performance rating using proper Table 8.1a lookup.
 * Performance = average opponent rating + dp(fractional score)
 */
export function calculatePerformanceRating(
  score: number,
  opponentRatings: number[],
): number {
  if (opponentRatings.length === 0) return 0;
  const avgRating =
    opponentRatings.reduce((s, r) => s + r, 0) / opponentRatings.length;
  const fractional = score / opponentRatings.length;
  const dp = getRatingDifference(fractional);
  return Math.round(avgRating + dp);
}

// --- Orchestrator ---

export function calculateNormEligibility(
  player: {
    name: string;
    id: string;
    ratingInternational: number;
    sex: string | null;
  },
  opponents: NormOpponent[],
  score: number,
): PlayerNormEligibility {
  const normTypes: NormType[] =
    player.sex === "w" ? ["GM", "IM", "WGM", "WIM"] : ["GM", "IM"];

  const opponentRatings = opponents.map((o) => o.ratingInternational);
  const avgRating =
    opponentRatings.length > 0
      ? opponentRatings.reduce((s, r) => s + r, 0) / opponentRatings.length
      : 0;
  const performanceRating = calculatePerformanceRating(score, opponentRatings);

  const norms: NormResult[] = normTypes.map((normType) => {
    const checks: NormCheck[] = [
      checkMinGames(opponents.length, normType),
      checkMinOpponentRating(avgRating, normType),
      checkFederationDiversity(opponents),
      checkTitledOpponents(opponents, normType),
      checkPerformanceThreshold(performanceRating, normType),
    ];
    return {
      normType,
      achieved: checks.every((c) => c.passed),
      performanceRating,
      checks,
    };
  });

  return {
    playerName: player.name,
    playerId: player.id,
    fideRating: player.ratingInternational,
    score,
    gameCount: opponents.length,
    norms,
  };
}

/** A pairing as the norm collectors read it (individual or board game). */
export interface NormPairing {
  whitePlayerId: string | null;
  blackPlayerId: string | null;
  result: string;
  /** The single games of a Swiss encounter: each is a norm game. */
  encounterResults?: unknown;
  /** A rapid or blitz game of a match of several formats is no norm game. */
  gameFormat?: TimeControlType | null;
}

/**
 * Collect a player's norm-relevant games: the opponent list and the score
 * over rated games only — NOT_PLAYED, forfeits and byes are skipped, as are
 * games whose opponent is missing from `playersById`. Build `playersById` from
 * the WHOLE roster, withdrawn players included: a game played against an
 * opponent who withdrew later is still a norm game.
 */
export function collectNormGames(
  playerId: string,
  rounds: readonly { pairings: readonly NormPairing[] }[],
  playersById: ReadonlyMap<string, NormOpponent>,
): { opponents: NormOpponent[]; score: number } {
  const opponents: NormOpponent[] = [];
  let score = 0;

  for (const round of rounds) {
    for (const pairing of round.pairings.flatMap(expandEncounter)) {
      const result = pairing.result as GameResult;
      if (result === "NOT_PLAYED") continue;
      if (isForfeit(result) || isQuickGame(pairing)) continue;

      let opponentId: string | null;
      let isWhite: boolean;
      if (pairing.whitePlayerId === playerId && pairing.blackPlayerId) {
        isWhite = true;
        opponentId = pairing.blackPlayerId;
      } else if (pairing.blackPlayerId === playerId && pairing.whitePlayerId) {
        isWhite = false;
        opponentId = pairing.whitePlayerId;
      } else {
        continue;
      }

      const opp = playersById.get(opponentId);
      if (!opp) continue;
      opponents.push({
        ratingInternational: opp.ratingInternational,
        title: opp.title,
        federation: opp.federation,
      });
      score += isWhite ? getScoreForWhite(result) : getScoreForBlack(result);
    }
  }

  return { opponents, score };
}

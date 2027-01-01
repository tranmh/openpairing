/**
 * The settings of a club's own rating (docs/plans/club-rating.md): defaults
 * and limits. A club without a stored row uses the defaults.
 */
import type { ClubGameConfirmation, ClubRatingVariant, TimeControlType } from "@/generated/prisma/client";

export const RATING_MODES = ["STANDARD", "RAPID", "BLITZ"] as const satisfies readonly TimeControlType[];
export const RATING_VARIANTS = ["PER_MODE", "COMBINED"] as const satisfies readonly ClubRatingVariant[];
export const GAME_CONFIRMATIONS = ["OPPONENT", "IMMEDIATE", "ADMIN"] as const satisfies readonly ClubGameConfirmation[];

export interface ClubRatingConfig {
  startRating: number;
  kFactor: number;
  variant: ClubRatingVariant;
  weightStandard: number;
  weightRapid: number;
  weightBlitz: number;
  gameConfirmation: ClubGameConfirmation;
}

export const CLUB_RATING_DEFAULTS: ClubRatingConfig = {
  startRating: 1500,
  kFactor: 20,
  variant: "PER_MODE",
  weightStandard: 1,
  weightRapid: 1,
  weightBlitz: 1,
  gameConfirmation: "OPPONENT",
};

/** One table of the club: a time control's (PER_MODE) or the only one (COMBINED). */
export type RatingScope = TimeControlType | "ALL";

/** The tables of a club, in display order. */
export function ratingScopes(config: Pick<ClubRatingConfig, "variant">): readonly RatingScope[] {
  return config.variant === "COMBINED" ? ["ALL"] : RATING_MODES;
}

export function scopeOf(mode: TimeControlType, config: Pick<ClubRatingConfig, "variant">): RatingScope {
  return config.variant === "COMBINED" ? "ALL" : mode;
}

/** The K-factor of one game: weighted by its time control in the COMBINED variant only. */
export function kFactorOf(mode: TimeControlType, config: ClubRatingConfig): number {
  if (config.variant !== "COMBINED") return config.kFactor;
  const weight = { STANDARD: config.weightStandard, RAPID: config.weightRapid, BLITZ: config.weightBlitz }[mode];
  return config.kFactor * weight;
}

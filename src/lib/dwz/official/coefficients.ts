// src/lib/dwz/official/coefficients.ts
//
// Port of the pure helpers feeding the official calculators, from
// portal64godwz `internal/services/evaluation_service.go` (~lines 360-433):
// getPlayerRating, calculateDevelopmentCoefficient, calculateAljechinChangeFactor.
//
// The Go originals are methods on EvaluationService and issue a GORM COUNT to
// discover the player's lifetime game count. That query is the only impure
// part; here it is lifted into an explicit `totalGames` parameter so the math
// stays a pure function. The caller (WP4 service layer) supplies the count.

/** Rating system selector, mirroring the Go string switch. */
export type OfficialRatingSystem = "dwz" | "elo" | "fide";

/** The subset of Go `models.Player` that `getPlayerRating` reads. */
export interface OfficialPlayerRatings {
  dwzRating?: number | null;
  eloRating?: number | null;
  fideRating?: number | null;
}

/** Rating used when the player is missing or has no rating in the system. */
export const OFFICIAL_DEFAULT_RATING = 1200;

/**
 * Port of Go `(*EvaluationService).getPlayerRating`.
 *
 * Unknown rating systems and null ratings both fall through to 1200 — note
 * that Go's `nil` pointer check is reproduced with a `== null` check, so a
 * stored rating of 0 IS returned as 0 (Go would too: the pointer is non-nil).
 */
export function officialGetPlayerRating(
  player: OfficialPlayerRatings | null | undefined,
  ratingSystem: string,
): number {
  if (player == null) {
    return OFFICIAL_DEFAULT_RATING; // Default rating for unrated players
  }

  switch (ratingSystem) {
    case "dwz":
      if (player.dwzRating != null) return player.dwzRating;
      break;
    case "elo":
      if (player.eloRating != null) return player.eloRating;
      break;
    case "fide":
      if (player.fideRating != null) return player.fideRating;
      break;
  }

  return OFFICIAL_DEFAULT_RATING;
}

/**
 * Port of Go `(*EvaluationService).calculateDevelopmentCoefficient`.
 *
 * @param totalGames lifetime game count for the player (the GORM COUNT in Go).
 * @param gameCount  games in the tournament being evaluated.
 */
export function officialCalculateDevelopmentCoefficient(
  totalGames: number,
  gameCount: number,
): number {
  let baseCoefficient = 0.1;

  if (totalGames < 30) {
    baseCoefficient = 0.25;
  } else if (totalGames < 50) {
    baseCoefficient = 0.15;
  }

  if (gameCount >= 9) {
    baseCoefficient *= 1.2;
  }

  return baseCoefficient;
}

/**
 * Port of Go `(*EvaluationService).calculateAljechinChangeFactor`.
 *
 * The Go signature takes a `gameCount` it never reads — unlike the development
 * coefficient there is no ≥9-games bump here, and unlike
 * `calculateAljechinDampening` in rating.go there is no rating-based branch.
 * The parameter is kept for signature parity and marked unused.
 */
export function officialCalculateAljechinChangeFactor(
  totalGames: number,
  gameCount?: number,
): number {
  void gameCount;

  let baseFactor = 0.08;

  if (totalGames < 20) {
    baseFactor = 0.2;
  } else if (totalGames < 40) {
    baseFactor = 0.12;
  }

  return baseFactor;
}

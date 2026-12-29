import type { UnratedHandling } from "@/generated/prisma/client";

/**
 * Tournament-level policy for players without a usable rating (DWZ / Elo = 0).
 *
 * - ESTIMATE_REQUIRED (default): the preflight blocks round generation until
 *   every player has a rating > 0 for the configured sortingDisplay. Pairings
 *   and tiebreaks proceed unchanged.
 * - SORT_TO_END: pairing/seeding accept rating 0 and treat it as the lowest
 *   plausible estimate (rating 0 already sorts to the bottom by virtue of the
 *   numeric comparison). The calculator drops ratings-based tiebreaks per
 *   FIDE C.07 Art. 10.
 * - BLANKET_DEFAULT: substitute `unratedDefaultRating` at the pairing-input
 *   and tiebreak boundaries. The substituted value is NEVER written back to
 *   Player.
 */
export interface UnratedPolicy {
  unratedHandling: UnratedHandling;
  unratedDefaultRating: number | null;
}

/**
 * Substitute a rating of 0 with the configured default when the policy is
 * BLANKET_DEFAULT and the default is a positive integer. Returns the input
 * rating untouched in all other cases — including a missing policy (legacy
 * call sites) and a BLANKET_DEFAULT with no configured default (which is an
 * arbiter configuration error the preflight will surface).
 */
export function applyUnratedPolicy(
  rating: number,
  policy?: UnratedPolicy | null,
): number {
  if (rating > 0) return rating;
  if (!policy) return rating;
  if (policy.unratedHandling !== "BLANKET_DEFAULT") return rating;
  if (policy.unratedDefaultRating == null || policy.unratedDefaultRating <= 0) {
    return rating;
  }
  return policy.unratedDefaultRating;
}

/**
 * True when the policy can produce valid ratings for all players. BLANKET_DEFAULT
 * without a configured default value is treated as misconfigured.
 */
export function isUnratedPolicyConfigured(policy?: UnratedPolicy | null): boolean {
  if (!policy) return true;
  if (policy.unratedHandling !== "BLANKET_DEFAULT") return true;
  return policy.unratedDefaultRating != null && policy.unratedDefaultRating > 0;
}

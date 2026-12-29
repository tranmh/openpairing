import type { SortingDisplay } from "@/generated/prisma/client";
import type { PairingPlayer } from "./types";
import type { UnratedPolicy } from "./unrated";

export type PreflightErrorCode =
  | "NO_RATING_FOR_DISPLAY"
  | "BLANKET_DEFAULT_NOT_CONFIGURED";

export interface PreflightError {
  code: PreflightErrorCode;
  count: number;
  sortingDisplay: SortingDisplay;
  affectedNames: string[];
  remainingCount: number;
}

/**
 * Validate pairing input before sending to the bbpPairings engine.
 * Returns null if valid, or a structured PreflightError. The caller is
 * responsible for translating the error into a user-facing message — keeping
 * library code free of locale-specific strings.
 *
 * Behaviour depends on the tournament's UnratedHandling policy:
 * - ESTIMATE_REQUIRED (default, back-compat): block when any player has
 *   rating ≤ 0.
 * - SORT_TO_END: accept rating 0 (engine sorts them to the bottom; the
 *   standings calculator drops ratings-based tiebreaks per FIDE C.07 Art. 10).
 * - BLANKET_DEFAULT: accept rating 0 only if the tournament has a configured
 *   `unratedDefaultRating` > 0; otherwise block with a misconfiguration error.
 */
export function validatePairingInput(
  pairingPlayers: PairingPlayer[],
  sortingDisplay: SortingDisplay,
  rawPlayers: { id: string; name: string }[],
  policy?: UnratedPolicy | null,
): PreflightError | null {
  const zeroRatingPlayers = pairingPlayers.filter((p) => p.rating <= 0);
  if (zeroRatingPlayers.length === 0) return null;

  const nameMap = new Map(rawPlayers.map((p) => [p.id, p.name]));
  const maxNames = 5;
  const affectedNames = zeroRatingPlayers
    .slice(0, maxNames)
    .map((p) => nameMap.get(p.id) ?? p.id);

  const handling = policy?.unratedHandling ?? "ESTIMATE_REQUIRED";

  if (handling === "SORT_TO_END") return null;
  if (handling === "BLANKET_DEFAULT") {
    const def = policy?.unratedDefaultRating ?? null;
    if (def != null && def > 0) return null;
    return {
      code: "BLANKET_DEFAULT_NOT_CONFIGURED",
      count: zeroRatingPlayers.length,
      sortingDisplay,
      affectedNames,
      remainingCount: Math.max(0, zeroRatingPlayers.length - maxNames),
    };
  }

  return {
    code: "NO_RATING_FOR_DISPLAY",
    count: zeroRatingPlayers.length,
    sortingDisplay,
    affectedNames,
    remainingCount: Math.max(0, zeroRatingPlayers.length - maxNames),
  };
}

/**
 * Translate a PreflightError into the `{ error, details }` shape returned by
 * the round-generation API. The translator should resolve `pairing.*` and
 * `sortingDisplay.*` keys (typically two `getTranslations` instances passed in
 * as a tuple). `fideType` is forwarded to the `sortingDisplay.*` ICU `select`
 * so the embedded label spells out Standard/Rapid/Blitz for FIDE-rated tournaments.
 *
 * `code`, `count` and `affectedNames` ride along so the client can key its
 * round-1 "draw lots without ratings" dialog off `NO_RATING_FOR_DISPLAY`
 * instead of localized text.
 */
export function formatPreflightError(
  error: PreflightError,
  tPairing: (key: string, values?: Record<string, string | number>) => string,
  tSortingDisplay: (
    key: string,
    values?: Record<string, string | number>,
  ) => string,
  fideType: string,
): {
  error: string;
  details: string[];
  code: PreflightErrorCode;
  count: number;
  affectedNames: string[];
} {
  const label = tSortingDisplay(error.sortingDisplay, { fideType });
  const message =
    error.code === "BLANKET_DEFAULT_NOT_CONFIGURED"
      ? tPairing("preflightBlanketDefaultNotConfigured", { count: error.count })
      : tPairing("preflightNoRating", { count: error.count, label });
  const namesJoined = error.affectedNames.join(", ");
  const details =
    error.remainingCount > 0
      ? tPairing("preflightNoRatingAffectedMore", {
          names: namesJoined,
          remaining: error.remainingCount,
        })
      : tPairing("preflightNoRatingAffected", { names: namesJoined });
  return {
    error: message,
    details: [details],
    code: error.code,
    count: error.count,
    affectedNames: error.affectedNames,
  };
}

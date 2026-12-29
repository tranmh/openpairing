import type { RatingListType } from "@/generated/prisma/client";

/**
 * FIDE-flavour precedence for picking a player's `ratingInternational` when
 * the tournament's preferred flavour is missing for that human.
 *
 * FIDE practice (mirrored from the arbiter workflow in Swiss-Manager): a
 * Rapid/Blitz event seeds by its own flavour first, then the STANDARD Elo —
 * never the third flavour before Standard. The national rating (DWZ) comes
 * after all Elo flavours via `sortingDisplay = INT_THEN_NAT_RATING`
 * (per-player coalesce in src/lib/player-sorting.ts).
 */
export function fideFallbackOrder(
  preferred: RatingListType | string | null | undefined,
): ReadonlyArray<RatingListType> {
  switch (preferred) {
    case "FIDE_RAPID":
      return ["FIDE_RAPID", "FIDE_STANDARD", "FIDE_BLITZ"] as RatingListType[];
    case "FIDE_BLITZ":
      return ["FIDE_BLITZ", "FIDE_STANDARD", "FIDE_RAPID"] as RatingListType[];
    default:
      return ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as RatingListType[];
  }
}

/**
 * The FIDE list flavour a tournament of the given time-control type should
 * default to. Used to derive `fideRatingType` when the arbiter picks a
 * Bedenkzeittyp and has not overridden the rating flavour themselves.
 */
export type FideRatingFlavour = "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ";

export function fideRatingTypeForTimeControl(
  timeControlType: string | null | undefined,
): FideRatingFlavour {
  switch (timeControlType) {
    case "RAPID":
      return "FIDE_RAPID";
    case "BLITZ":
      return "FIDE_BLITZ";
    default:
      return "FIDE_STANDARD";
  }
}

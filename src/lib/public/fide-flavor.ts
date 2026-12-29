/**
 * The `fideType` value passed to the `tournament.*HeaderFide` /
 * `tournament.fideRatedBadge` ICU `select` keys. Use "NONE" for
 * non-FIDE tournaments so the `other` branch fires and the generic
 * label (e.g. "Wertung") is returned.
 */
export type FideFlavor =
  | "FIDE_STANDARD"
  | "FIDE_RAPID"
  | "FIDE_BLITZ"
  | "NONE";

export function fideFlavor(t: {
  ratedFide: boolean;
  fideRatingType: string | null | undefined;
}): FideFlavor {
  if (!t.ratedFide) return "NONE";
  switch (t.fideRatingType) {
    case "FIDE_STANDARD":
    case "FIDE_RAPID":
    case "FIDE_BLITZ":
      return t.fideRatingType;
    default:
      return "NONE";
  }
}

/**
 * The `standings.*` i18n key for the live rating-preview column header. FIDE
 * (Elo) tournaments use the generic "Rating preview"; national/DSB
 * tournaments keep the DWZ-specific "DWZ preview" because the preview is the
 * provisional DWZ. Pass the result of `fideFlavor(tournament)`.
 */
export function ratingPreviewLabelKey(flavor: FideFlavor): "ratingPreview" | "dwzPreview" {
  return flavor === "NONE" ? "dwzPreview" : "ratingPreview";
}

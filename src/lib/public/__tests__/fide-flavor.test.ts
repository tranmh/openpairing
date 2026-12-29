import { describe, it, expect } from "vitest";
import { fideFlavor, ratingPreviewLabelKey } from "../fide-flavor";

describe("fideFlavor", () => {
  it("returns the FIDE list type for a FIDE-rated tournament", () => {
    expect(fideFlavor({ ratedFide: true, fideRatingType: "FIDE_BLITZ" })).toBe(
      "FIDE_BLITZ",
    );
    expect(fideFlavor({ ratedFide: true, fideRatingType: "FIDE_RAPID" })).toBe(
      "FIDE_RAPID",
    );
    expect(
      fideFlavor({ ratedFide: true, fideRatingType: "FIDE_STANDARD" }),
    ).toBe("FIDE_STANDARD");
  });

  it("returns NONE when the tournament is not FIDE-rated", () => {
    expect(
      fideFlavor({ ratedFide: false, fideRatingType: "FIDE_BLITZ" }),
    ).toBe("NONE");
    expect(
      fideFlavor({ ratedFide: false, fideRatingType: "FIDE_STANDARD" }),
    ).toBe("NONE");
  });

  it("falls back to NONE for null/undefined/unknown FIDE types", () => {
    expect(fideFlavor({ ratedFide: true, fideRatingType: null })).toBe("NONE");
    expect(fideFlavor({ ratedFide: true, fideRatingType: undefined })).toBe(
      "NONE",
    );
    expect(
      fideFlavor({ ratedFide: true, fideRatingType: "FIDE_LIGHTNING" }),
    ).toBe("NONE");
  });
});

describe("ratingPreviewLabelKey", () => {
  it("uses the generic rating-preview label for FIDE/Elo tournaments", () => {
    expect(ratingPreviewLabelKey("FIDE_STANDARD")).toBe("ratingPreview");
    expect(ratingPreviewLabelKey("FIDE_RAPID")).toBe("ratingPreview");
    expect(ratingPreviewLabelKey("FIDE_BLITZ")).toBe("ratingPreview");
  });

  it("keeps the DWZ-specific label for national (non-FIDE) tournaments", () => {
    expect(ratingPreviewLabelKey("NONE")).toBe("dwzPreview");
  });
});

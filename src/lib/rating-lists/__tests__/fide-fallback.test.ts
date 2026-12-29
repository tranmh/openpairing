import { describe, test, expect } from "vitest";
import {
  fideFallbackOrder,
  fideRatingTypeForTimeControl,
} from "../fide-fallback";

describe("fideFallbackOrder", () => {
  test("Rapid events: Rapid → Standard → Blitz", () => {
    expect(fideFallbackOrder("FIDE_RAPID")).toEqual([
      "FIDE_RAPID",
      "FIDE_STANDARD",
      "FIDE_BLITZ",
    ]);
  });

  test("Blitz events: Blitz → Standard → Rapid (Standard before the third flavour)", () => {
    expect(fideFallbackOrder("FIDE_BLITZ")).toEqual([
      "FIDE_BLITZ",
      "FIDE_STANDARD",
      "FIDE_RAPID",
    ]);
  });

  test("Standard / unset / non-FIDE preference: Standard → Rapid → Blitz", () => {
    for (const preferred of ["FIDE_STANDARD", null, undefined, "DWZ"]) {
      expect(fideFallbackOrder(preferred)).toEqual([
        "FIDE_STANDARD",
        "FIDE_RAPID",
        "FIDE_BLITZ",
      ]);
    }
  });
});

describe("fideRatingTypeForTimeControl", () => {
  test("maps Bedenkzeittyp to the matching FIDE list flavour", () => {
    expect(fideRatingTypeForTimeControl("RAPID")).toBe("FIDE_RAPID");
    expect(fideRatingTypeForTimeControl("BLITZ")).toBe("FIDE_BLITZ");
    expect(fideRatingTypeForTimeControl("STANDARD")).toBe("FIDE_STANDARD");
    expect(fideRatingTypeForTimeControl(null)).toBe("FIDE_STANDARD");
  });
});

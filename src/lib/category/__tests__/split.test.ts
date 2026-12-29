import { describe, expect, it } from "vitest";
import { splitPlayersByCategory, type SplitCategory } from "../split";

const player = (name: string, extra: Partial<{ birthDate: Date | null; ratingNational: number; sex: string | null; klassenstufe: string | null }> = {}) => ({
  name,
  birthDate: null,
  ratingNational: 0,
  ratingInternational: 0,
  sex: null,
  klassenstufe: null,
  ...extra,
});
const cat = (c: Partial<SplitCategory> & Pick<SplitCategory, "type" | "name" | "maxValue">): SplitCategory => ({
  minValue: null,
  genderFilter: null,
  ...c,
});
const names = (groups: Map<string, { name: string }[]>) =>
  Object.fromEntries([...groups].map(([k, v]) => [k, v.map((p) => p.name)]));

describe("splitPlayersByCategory", () => {
  it("splits a school field by grade ranges (FINDING-12)", () => {
    const groups = splitPlayersByCategory(
      [player("a", { klassenstufe: "3a" }), player("b", { klassenstufe: "Kl 5/7" }), player("c", { klassenstufe: "Kl 3/4" }), player("d")],
      [cat({ type: "GRADE", name: "Kl 3/4", minValue: 3, maxValue: 4 }), cat({ type: "GRADE", name: "Kl 5/7", minValue: 5, maxValue: 7 })],
      "NAT_THEN_INT_RATING",
    );
    expect(names(groups)).toEqual({ "Kl 3/4": ["a", "c"], "Kl 5/7": ["b"], Other: ["d"] });
  });

  it("an AGE category holds the players born in its year or later (not an age compared with a year)", () => {
    const groups = splitPlayersByCategory(
      [player("young", { birthDate: new Date("2014-05-01") }), player("old", { birthDate: new Date("1990-05-01") })],
      [cat({ type: "AGE", name: "U12", maxValue: 2014 })],
      "NAT_THEN_INT_RATING",
    );
    expect(names(groups)).toEqual({ U12: ["young"], Other: ["old"] });
  });

  it("RATING is 'under maxValue' as in the standings; the first matching category wins; empty groups are dropped", () => {
    const groups = splitPlayersByCategory(
      [player("1500", { ratingNational: 1500 }), player("1600", { ratingNational: 1600 }), player("2100", { ratingNational: 2100 })],
      [cat({ type: "RATING", name: "U1600", maxValue: 1600 }), cat({ type: "RATING", name: "U2000", maxValue: 2000 }), cat({ type: "RATING", name: "U1000", maxValue: 1000 })],
      "NAT_THEN_INT_RATING",
    );
    expect(names(groups)).toEqual({ U1600: ["1500"], U2000: ["1600"], Other: ["2100"] });
  });

  it("the gender modifier applies", () => {
    const groups = splitPlayersByCategory(
      [player("f", { sex: "F" }), player("m", { sex: "M" })],
      [cat({ type: "RATING", name: "Women", maxValue: 9999, genderFilter: "F" })],
      "NAT_THEN_INT_RATING",
    );
    expect(names(groups)).toEqual({ Women: ["f"], Other: ["m"] });
  });
});

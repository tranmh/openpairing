import { describe, it, expect } from "vitest";
import type { HighlightType } from "@/generated/prisma/client";
import { HIGHLIGHT_META, formatHighlightDescription } from "../highlight-format";

const ALL_TYPES: HighlightType[] = [
  "GIANT_SLAYER",
  "UPSET_GIANT_SLAYER",
  "STREAK_3",
  "STREAK_5",
  "COMEBACK",
  "CLUB_DERBY",
  "PERFECT_HALF",
  "BOARD_HERO",
];

// fakeT echoes the key plus a JSON dump of any interpolation vars so tests can
// assert both which key was chosen and which values were passed.
const fakeT = (key: string, vars?: Record<string, unknown>): string =>
  vars ? `${key}|${JSON.stringify(vars)}` : key;

describe("HIGHLIGHT_META", () => {
  it("covers all 8 highlight types with non-empty icon + labelKey", () => {
    for (const type of ALL_TYPES) {
      const meta = HIGHLIGHT_META[type];
      expect(meta).toBeDefined();
      expect(meta.icon.length).toBeGreaterThan(0);
      expect(meta.labelKey.length).toBeGreaterThan(0);
    }
  });

  it("has a meta entry for every key and no extras", () => {
    expect(Object.keys(HIGHLIGHT_META).sort()).toEqual([...ALL_TYPES].sort());
  });
});

describe("formatHighlightDescription", () => {
  it("interpolates both ratings for UPSET_GIANT_SLAYER", () => {
    const out = formatHighlightDescription(
      "UPSET_GIANT_SLAYER",
      { playerRating: 1500, opponentRating: 1850 },
      fakeT,
    );
    expect(out).toContain("highlightDescUpsetGiantSlayer");
    expect(out).toContain("1500");
    expect(out).toContain("1850");
  });

  it("interpolates both ratings for GIANT_SLAYER", () => {
    const out = formatHighlightDescription(
      "GIANT_SLAYER",
      { playerRating: 1600, opponentRating: 1780 },
      fakeT,
    );
    expect(out).toContain("highlightDescGiantSlayer");
    expect(out).toContain("1600");
    expect(out).toContain("1780");
  });

  it("reads length for STREAK_5", () => {
    const out = formatHighlightDescription("STREAK_5", { length: 5 }, fakeT);
    expect(out).toContain("highlightDescStreak5");
    expect(out).toContain("5");
  });

  it("reads length for STREAK_3", () => {
    const out = formatHighlightDescription("STREAK_3", { length: 3 }, fakeT);
    expect(out).toContain("highlightDescStreak3");
    expect(out).toContain("3");
  });

  it("reads round for PERFECT_HALF", () => {
    const out = formatHighlightDescription("PERFECT_HALF", { round: 4 }, fakeT);
    expect(out).toContain("highlightDescPerfectHalf");
    expect(out).toContain("4");
  });

  it("returns a static description for COMEBACK / CLUB_DERBY / BOARD_HERO", () => {
    expect(formatHighlightDescription("COMEBACK", {}, fakeT)).toContain(
      "highlightDescComeback",
    );
    expect(formatHighlightDescription("CLUB_DERBY", {}, fakeT)).toContain(
      "highlightDescClubDerby",
    );
    expect(formatHighlightDescription("BOARD_HERO", {}, fakeT)).toContain(
      "highlightDescBoardHero",
    );
  });

  it("falls back to the generic key when slayer ratings are missing", () => {
    expect(formatHighlightDescription("GIANT_SLAYER", {}, fakeT)).toBe(
      "highlightDescGeneric",
    );
    expect(
      formatHighlightDescription("UPSET_GIANT_SLAYER", { playerRating: 1500 }, fakeT),
    ).toBe("highlightDescGeneric");
  });

  it("falls back to the generic key when slayer ratings are not numbers", () => {
    expect(
      formatHighlightDescription(
        "GIANT_SLAYER",
        { playerRating: "x", opponentRating: 1800 },
        fakeT,
      ),
    ).toBe("highlightDescGeneric");
  });

  it("falls back to the generic key when streak length is missing", () => {
    expect(formatHighlightDescription("STREAK_5", {}, fakeT)).toBe(
      "highlightDescGeneric",
    );
  });

  it("falls back to the generic key when perfect-half round is missing", () => {
    expect(formatHighlightDescription("PERFECT_HALF", {}, fakeT)).toBe(
      "highlightDescGeneric",
    );
  });
});

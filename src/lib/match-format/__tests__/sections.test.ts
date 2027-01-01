import { classifyMatch } from "@/lib/knockout/match-status";
import { gameSectionFields, minutesPerPlayer, readRoundSections, readSections, sectionOfGame, sectionsTotal, timeControlIssue, type MatchSection } from "../sections";
import { changedMatchFormat } from "../change";
import { matchOrder } from "../match";

const SECTIONS: MatchSection[] = [
  { format: "RAPID", timeControl: "15+10", games: 1, weight: 2 },
  { format: "BLITZ", timeControl: "3+2", games: 2, weight: 1 },
];

/** A match from A's points per game (1, 0.5, 0; null = open), colours alternating. */
const match = (points: (number | null)[], sections: MatchSection[] | null = SECTIONS) =>
  points.map((p, i) => {
    const aWhite = i % 2 === 0;
    const result = p === null ? "NOT_PLAYED" : p === 0.5 ? "DRAW" : (p === 1) === aWhite ? "WHITE_WIN" : "BLACK_WIN";
    return { result, whitePlayerId: aWhite ? "A" : "B", blackPlayerId: aWhite ? "B" : "A", koMatchNumber: i + 1, gameWeight: gameSectionFields(sections, i + 1).gameWeight } as Parameters<typeof classifyMatch>[0][number];
  });

describe("sections", () => {
  it("give every game its format, time control and weight", () => {
    expect(sectionsTotal(SECTIONS)).toBe(3);
    expect([1, 2, 3, 4].map((n) => sectionOfGame(SECTIONS, n)?.format ?? null)).toEqual(["RAPID", "BLITZ", "BLITZ", null]);
    expect(gameSectionFields(SECTIONS, 1)).toEqual({ gameFormat: "RAPID", gameTimeControl: "15+10", gameWeight: 2 });
    expect(gameSectionFields(null, 1)).toEqual({ gameFormat: null, gameTimeControl: null, gameWeight: null });
  });
  it("read the stored text; anything broken counts as none", () => {
    expect(readSections(JSON.stringify(SECTIONS))).toEqual(SECTIONS);
    for (const bad of [null, "", "{", "[]", '[{"format":"RAPID"}]', JSON.stringify([{ ...SECTIONS[0], weight: 0 }])]) expect(readSections(bad)).toBeNull();
    expect(readRoundSections(JSON.stringify({ "2": SECTIONS, "4": [] }))).toEqual({ "2": SECTIONS });
  });
});

describe("time control against the format", () => {
  it("reckons 60 moves", () => {
    expect(["15+10", "3 + 2", "90/40+30+30", "5", "3 min + 2 s", "schnell"].map(minutesPerPlayer)).toEqual([25, 5, 150, 5, 5, null]);
  });
  it("warns when it belongs to another format", () => {
    expect(timeControlIssue("RAPID", "15+10")).toBeNull();
    expect(timeControlIssue("BLITZ", "3+2")).toBeNull();
    expect(timeControlIssue("BLITZ", "10+0")).toBeNull();
    expect(timeControlIssue("RAPID", "10+0")).toMatchObject({ code: "otherFormat", format: "BLITZ" });
    expect(timeControlIssue("RAPID", "60+0")).toMatchObject({ code: "otherFormat", format: "STANDARD" });
    expect(timeControlIssue("BLITZ", "2+1")).toMatchObject({ code: "tooShort" });
    expect(timeControlIssue("BLITZ", "x")).toEqual({ code: "unreadable" });
  });
});

describe("a match of rapid ×2 and two blitz games", () => {
  const status = (points: (number | null)[], playAll = false) => classifyMatch(match(points), 3, { playAll }).status;
  it("A wins the rapid game and draws the first blitz game: 2½ : ½ is decided", () => {
    expect(status([1, null, null])).toBe("ongoing");
    expect(status([1, 0.5, null])).toBe("decided");
    expect(status([1, 0.5, null], true)).toBe("ongoing");
  });
  it("A loses both blitz games: 2 : 2 is level", () => {
    expect(status([1, 0, null])).toBe("ongoing");
    expect(status([1, 0, 0])).toBe("tied");
  });
  it("the same results with every game counting 1 are not level", () => {
    expect(classifyMatch(match([1, 0, 0], null), 3, {}).status).toBe("decided");
  });
});

describe("changing one round", () => {
  it("a round has either its own number of games or its own sections; a match keeps them on the tournament", () => {
    const own = { koRoundGames: { "4": 2 }, koRoundSections: null, matchSections: null };
    expect(changedMatchFormat(own, { key: "4", sections: SECTIONS })).toEqual({ koRoundGames: {}, koRoundSections: JSON.stringify({ "4": SECTIONS }) });
    expect(changedMatchFormat({ koRoundSections: JSON.stringify({ "4": SECTIONS }) }, { key: "4", games: 2 })).toEqual({ koRoundGames: { "4": 2 }, koRoundSections: null });
    expect(changedMatchFormat({ isMatch: true, matchSections: null }, { key: "2", sections: SECTIONS })).toEqual({ matchSections: JSON.stringify(SECTIONS) });
  });
  it("White of game 1", () => {
    expect([matchOrder(["A", "B"], "FIRST"), matchOrder(["A", "B"], "SECOND"), matchOrder(["A", "B"], "DRAW").sort()]).toEqual([["A", "B"], ["B", "A"], ["A", "B"]]);
  });
});

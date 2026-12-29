import { describe, it, expect } from "vitest";
import { generateBoardPairings } from "../team-board-generator";

const homeMembers = [
  { playerId: "h1", boardNumber: 1 },
  { playerId: "h2", boardNumber: 2 },
  { playerId: "h3", boardNumber: 3 },
  { playerId: "h4", boardNumber: 4 },
];

const awayMembers = [
  { playerId: "a1", boardNumber: 1 },
  { playerId: "a2", boardNumber: 2 },
  { playerId: "a3", boardNumber: 3 },
  { playerId: "a4", boardNumber: 4 },
];

describe("generateBoardPairings — withdrawn members", () => {
  // A withdrawn player (Player.active = false) is never seated; the members
  // below move up (DSB "Aufrücken"), so a reserve fills the last board.
  type Member = { playerId: string; boardNumber: number; active?: boolean };

  it("skips an inactive member and seats the next one (reserve moves up)", () => {
    const home: Member[] = [
      { playerId: "h1", boardNumber: 1 },
      { playerId: "h2", boardNumber: 2, active: false },
      { playerId: "h3", boardNumber: 3 },
    ];
    const away: Member[] = [
      { playerId: "a1", boardNumber: 1 },
      { playerId: "a2", boardNumber: 2 },
    ];
    const result = generateBoardPairings(home, away, 2, "WHITE", true);
    expect(result).toEqual([
      { boardNumber: 1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "h3", blackPlayerId: "a2", whiteIsHome: true },
    ]);
    expect(JSON.stringify(result)).not.toContain("h2");
  });

  it("members without an `active` flag count as active (callers that do not load it)", () => {
    const home: Member[] = [{ playerId: "h1", boardNumber: 1 }];
    const away: Member[] = [{ playerId: "a1", boardNumber: 1, active: true }];
    expect(generateBoardPairings(home, away, 1, "WHITE", true)).toEqual([
      { boardNumber: 1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
    ]);
  });
});

describe("generateBoardPairings", () => {
  it("alternates colors when colorForHome=WHITE and allBoardsSameColor=false", () => {
    const result = generateBoardPairings(homeMembers, awayMembers, 4, "WHITE", false);
    expect(result).toEqual([
      { boardNumber: 1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "a2", blackPlayerId: "h2", whiteIsHome: false },
      { boardNumber: 3, whitePlayerId: "h3", blackPlayerId: "a3", whiteIsHome: true },
      { boardNumber: 4, whitePlayerId: "a4", blackPlayerId: "h4", whiteIsHome: false },
    ]);
  });

  it("alternates colors when colorForHome=BLACK and allBoardsSameColor=false", () => {
    const result = generateBoardPairings(homeMembers, awayMembers, 4, "BLACK", false);
    expect(result).toEqual([
      { boardNumber: 1, whitePlayerId: "a1", blackPlayerId: "h1", whiteIsHome: false },
      { boardNumber: 2, whitePlayerId: "h2", blackPlayerId: "a2", whiteIsHome: true },
      { boardNumber: 3, whitePlayerId: "a3", blackPlayerId: "h3", whiteIsHome: false },
      { boardNumber: 4, whitePlayerId: "h4", blackPlayerId: "a4", whiteIsHome: true },
    ]);
  });

  it("all boards same color when colorForHome=WHITE and allBoardsSameColor=true", () => {
    const result = generateBoardPairings(homeMembers, awayMembers, 4, "WHITE", true);
    expect(result).toEqual([
      { boardNumber: 1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
      { boardNumber: 2, whitePlayerId: "h2", blackPlayerId: "a2", whiteIsHome: true },
      { boardNumber: 3, whitePlayerId: "h3", blackPlayerId: "a3", whiteIsHome: true },
      { boardNumber: 4, whitePlayerId: "h4", blackPlayerId: "a4", whiteIsHome: true },
    ]);
  });

  it("all boards same color when colorForHome=BLACK and allBoardsSameColor=true", () => {
    const result = generateBoardPairings(homeMembers, awayMembers, 4, "BLACK", true);
    expect(result).toEqual([
      { boardNumber: 1, whitePlayerId: "a1", blackPlayerId: "h1", whiteIsHome: false },
      { boardNumber: 2, whitePlayerId: "a2", blackPlayerId: "h2", whiteIsHome: false },
      { boardNumber: 3, whitePlayerId: "a3", blackPlayerId: "h3", whiteIsHome: false },
      { boardNumber: 4, whitePlayerId: "a4", blackPlayerId: "h4", whiteIsHome: false },
    ]);
  });

  it("only uses members up to boardCount", () => {
    const result = generateBoardPairings(homeMembers, awayMembers, 2, "WHITE", false);
    expect(result).toHaveLength(2);
    expect(result[0].boardNumber).toBe(1);
    expect(result[1].boardNumber).toBe(2);
  });
});

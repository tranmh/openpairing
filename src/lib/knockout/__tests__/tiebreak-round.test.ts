import { describe, it, expect } from "vitest";
import {
  buildIndividualTiebreakPairings,
  buildTeamTiebreakPairings,
} from "../tiebreak-round";
import type { KoMatchResult } from "../types";
import type { KoTeamMatchResult } from "../team-knockout";

describe("buildIndividualTiebreakPairings", () => {
  const tiedMatch: KoMatchResult = {
    slotNumber: 7,
    playerAId: "p1",
    playerBId: "p2",
    playerAScore: 0.5,
    playerBScore: 0.5,
  };

  it("BLITZ → 2 pairings per match with alternating colors", () => {
    const pairings = buildIndividualTiebreakPairings([tiedMatch], "BLITZ");
    expect(pairings).toHaveLength(2);
    expect(pairings[0].whitePlayerId).toBe("p1");
    expect(pairings[0].blackPlayerId).toBe("p2");
    expect(pairings[0].koMatchNumber).toBe(1);
    expect(pairings[1].whitePlayerId).toBe("p2");
    expect(pairings[1].blackPlayerId).toBe("p1");
    expect(pairings[1].koMatchNumber).toBe(2);
  });

  it("RAPID → 2 pairings per match (same shape as blitz)", () => {
    expect(buildIndividualTiebreakPairings([tiedMatch], "RAPID")).toHaveLength(2);
  });

  it("ARMAGEDDON → 1 asymmetric pairing per match (white = parent's white)", () => {
    const pairings = buildIndividualTiebreakPairings([tiedMatch], "ARMAGEDDON");
    expect(pairings).toHaveLength(1);
    expect(pairings[0].whitePlayerId).toBe("p1");
    expect(pairings[0].blackPlayerId).toBe("p2");
    expect(pairings[0].koMatchNumber).toBe(1);
  });

  it("inherits koBracketSlot from the parent tied match", () => {
    const pairings = buildIndividualTiebreakPairings([tiedMatch], "ARMAGEDDON");
    expect(pairings[0].koBracketSlot).toBe(7);
  });

  it("handles multiple tied matches independently", () => {
    const m2: KoMatchResult = {
      slotNumber: 9,
      playerAId: "p3",
      playerBId: "p4",
      playerAScore: 1,
      playerBScore: 1,
    };
    const pairings = buildIndividualTiebreakPairings([tiedMatch, m2], "BLITZ");
    expect(pairings).toHaveLength(4);
    expect(pairings[0].koBracketSlot).toBe(7);
    expect(pairings[2].koBracketSlot).toBe(9);
  });
});

describe("buildTeamTiebreakPairings", () => {
  const tiedTeamMatch: KoTeamMatchResult = {
    slotNumber: 3,
    homeTeamId: "t1",
    awayTeamId: "t2",
    homeScore: 2,
    awayScore: 2,
  };

  it("BLITZ team match → 2 games × boardCount boards per match", () => {
    const pairings = buildTeamTiebreakPairings([tiedTeamMatch], "BLITZ", 4);
    expect(pairings).toHaveLength(2 * 4);
  });

  it("ARMAGEDDON team match → 1 top-board game only", () => {
    const pairings = buildTeamTiebreakPairings([tiedTeamMatch], "ARMAGEDDON", 4);
    expect(pairings).toHaveLength(1);
    expect(pairings[0].boardNumber).toBe(1);
  });

  it("alternates colors per game-block AND per board (XOR convention)", () => {
    const pairings = buildTeamTiebreakPairings([tiedTeamMatch], "BLITZ", 2);
    // game 1 board 1: home plays white  → home is white side
    // game 1 board 2: home plays black  (board reversal)
    // game 2 board 1: home plays black  (game reversal)
    // game 2 board 2: home plays white  (both reversals → back to white)
    expect(pairings[0].homeTeamId).toBe("t1"); // board1 g1: home is white
    expect(pairings[1].homeTeamId).toBe("t2"); // board2 g1: away is white
    expect(pairings[2].homeTeamId).toBe("t2"); // board1 g2: away is white
    expect(pairings[3].homeTeamId).toBe("t1"); // board2 g2: home is white
  });
});

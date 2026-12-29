import { describe, expect, it } from "vitest";
import { candidatesFromIndividualRound, candidatesFromTeamRound } from "../candidates";

const noChess960 = { chess960: false, chess960Mode: "ROUND" as const, chess960Sp: null };
const round = { chess960Sp: null };

describe("candidatesFromIndividualRound", () => {
  it("maps pairings with byes as null black", () => {
    const candidates = candidatesFromIndividualRound(noChess960, round, [
      {
        id: "p1",
        boardNumber: 1,
        chess960Sp: null,
        whitePlayer: { name: "Anderson, Paul" },
        blackPlayer: { name: "Bergmann, Klara" },
      },
      { id: "p2", boardNumber: 2, chess960Sp: null, whitePlayer: { name: "Costa, Maria" }, blackPlayer: null },
    ]);
    expect(candidates).toEqual([
      { id: "p1", boardNumber: 1, whiteName: "Anderson, Paul", blackName: "Bergmann, Klara", chess960Sp: null },
      { id: "p2", boardNumber: 2, whiteName: "Costa, Maria", blackName: null, chess960Sp: null },
    ]);
  });

  it("resolves the expected Chess960 SP per mode", () => {
    const gameMode = { chess960: true, chess960Mode: "GAME" as const, chess960Sp: null };
    const candidates = candidatesFromIndividualRound(gameMode, { chess960Sp: 7 }, [
      {
        id: "p1",
        boardNumber: 1,
        chess960Sp: 192,
        whitePlayer: { name: "A" },
        blackPlayer: { name: "B" },
      },
    ]);
    expect(candidates[0].chess960Sp).toBe(192);

    const roundMode = { chess960: true, chess960Mode: "ROUND" as const, chess960Sp: null };
    expect(
      candidatesFromIndividualRound(roundMode, { chess960Sp: 7 }, [
        { id: "p1", boardNumber: 1, chess960Sp: null, whitePlayer: { name: "A" }, blackPlayer: { name: "B" } },
      ])[0].chess960Sp,
    ).toBe(7);
  });
});

describe("candidatesFromTeamRound", () => {
  it("numbers venue boards as a running counter over match order", () => {
    const candidates = candidatesFromTeamRound(noChess960, round, [
      {
        id: "tp1",
        boardPairings: [
          // intentionally out of order — sorted by boardNumber within the match
          { id: "bp2", boardNumber: 2, chess960Sp: null, whitePlayer: { name: "A2" }, blackPlayer: { name: "B2" } },
          { id: "bp1", boardNumber: 1, chess960Sp: null, whitePlayer: { name: "A1" }, blackPlayer: { name: "B1" } },
        ],
      },
      {
        id: "tp2",
        boardPairings: [
          { id: "bp3", boardNumber: 1, chess960Sp: null, whitePlayer: { name: "C1" }, blackPlayer: { name: "D1" } },
        ],
      },
    ]);
    expect(candidates.map((c) => [c.id, c.boardNumber])).toEqual([
      ["bp1", 1],
      ["bp2", 2],
      ["bp3", 3],
    ]);
  });
});

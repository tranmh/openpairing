import { describe, it, expect } from "vitest";
import {
  apiResultToHomeResult,
  applyBoardSwap,
  boardSides,
  boardSwapUpdates,
  homeAwayResultLabel,
  homeResultToApiResult,
} from "../team-result-logic";
import type { BoardPairingData, PlayerInfo, TeamPairingData, TeamRoundData } from "../pairing-types";

const player = (id: string): PlayerInfo => ({ id, name: id, ratingNational: 0, ratingInternational: 0, startingRank: 1 });
const H1 = player("h1");
const H2 = player("h2");
const H3 = player("h3");
const A1 = player("a1");
const A2 = player("a2");

function board(id: string, white: PlayerInfo, black: PlayerInfo | null, extra: Partial<BoardPairingData> = {}): BoardPairingData {
  return { id, boardNumber: Number(id.slice(1)), result: "NOT_PLAYED", whitePlayer: white, blackPlayer: black, ...extra };
}

function match(boards: BoardPairingData[], away: boolean = true): TeamPairingData {
  return {
    id: "tp1",
    homeScore: 0,
    awayScore: 0,
    homeTeam: { id: "H", name: "Home", shortName: null, members: [H1, H2, H3].map((p, i) => ({ boardNumber: i + 1, player: p })) },
    awayTeam: away ? { id: "A", name: "Away", shortName: null, members: [A1, A2].map((p, i) => ({ boardNumber: i + 1, player: p })) } : null,
    boardPairings: boards,
  };
}

describe("boardSides", () => {
  it("white on the home roster: white is home", () => {
    const b = board("b1", H1, A1);
    expect(boardSides(b, match([b]))).toEqual({ isWhiteHome: true, homePlayer: H1, awayPlayer: A1 });
  });

  it("white on the away roster: black is home", () => {
    const b = board("b2", A2, H2);
    expect(boardSides(b, match([b]))).toEqual({ isWhiteHome: false, homePlayer: H2, awayPlayer: A2 });
  });

  it("the side recorded on the board wins over the rosters", () => {
    const b = board("b1", H1, A1, { whiteIsHome: false });
    expect(boardSides(b, match([b]))).toEqual({ isWhiteHome: false, homePlayer: A1, awayPlayer: H1 });
  });

  it("a bye's board is the home team's; its away player is null", () => {
    const b = board("b1", player("x"), null);
    expect(boardSides(b, match([b], false))).toEqual({ isWhiteHome: true, homePlayer: b.whitePlayer, awayPlayer: null });
  });
});

describe("home / away results", () => {
  const FLIPPED: [string, string][] = [
    ["WHITE_WIN", "BLACK_WIN"],
    ["BLACK_WIN", "WHITE_WIN"],
    ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"],
    ["BLACK_WIN_FORFEIT", "WHITE_WIN_FORFEIT"],
  ];
  const SYMMETRIC = ["NOT_PLAYED", "DRAW", "DRAW_FORFEIT", "DOUBLE_FORFEIT"];

  it("white at home: every value and label passes through", () => {
    for (const [v] of FLIPPED) {
      expect(homeResultToApiResult(v, true)).toBe(v);
      expect(apiResultToHomeResult(v, true)).toBe(v);
    }
    expect(homeAwayResultLabel("WHITE_WIN", true)).toBe("1 - 0");
    expect(homeAwayResultLabel("BLACK_WIN_FORFEIT", true)).toBe("0 - 1 ff");
  });

  it("black at home: wins and forfeit wins flip both ways, symmetric results stay", () => {
    for (const [v, flipped] of FLIPPED) {
      expect(homeResultToApiResult(v, false)).toBe(flipped);
      expect(apiResultToHomeResult(v, false)).toBe(flipped);
      expect(apiResultToHomeResult(homeResultToApiResult(v, false), false)).toBe(v);
    }
    for (const v of SYMMETRIC) {
      expect(homeResultToApiResult(v, false)).toBe(v);
      expect(apiResultToHomeResult(v, false)).toBe(v);
    }
  });

  it("black at home: the label reads home–away", () => {
    expect(homeAwayResultLabel("WHITE_WIN", false)).toBe("0 - 1");
    expect(homeAwayResultLabel("BLACK_WIN", false)).toBe("1 - 0");
    expect(homeAwayResultLabel("WHITE_WIN_FORFEIT", false)).toBe("0 - 1 ff");
    expect(homeAwayResultLabel("BLACK_WIN_FORFEIT", false)).toBe("1 - 0 ff");
    expect(homeAwayResultLabel("DRAW", false)).toBe("½ - ½");
    expect(homeAwayResultLabel("NOT_PLAYED", false)).toBe("—");
  });
});

describe("boardSwapUpdates", () => {
  const b1 = board("b1", H1, A1);
  const b2 = board("b2", A2, H2);
  const tp = match([b1, b2]);

  it("a team-mate not seated in the match takes the seat: one update", () => {
    expect(boardSwapUpdates(tp, b1, "white", "h3")).toEqual([{ boardPairingId: "b1", whitePlayerId: "h3", blackPlayerId: "a1" }]);
  });

  it("a team-mate seated on another board: the two swap (two updates)", () => {
    expect(boardSwapUpdates(tp, b1, "white", "h2")).toEqual([
      { boardPairingId: "b1", whitePlayerId: "h2", blackPlayerId: "a1" },
      { boardPairingId: "b2", whitePlayerId: "a2", blackPlayerId: "h1" },
    ]);
  });

  it("the black seat swaps against a white seat of the other board", () => {
    expect(boardSwapUpdates(tp, b2, "white", "a1")).toEqual([
      { boardPairingId: "b2", whitePlayerId: "a1", blackPlayerId: "h2" },
      { boardPairingId: "b1", whitePlayerId: "h1", blackPlayerId: "a2" },
    ]);
  });
});

describe("applyBoardSwap", () => {
  const b1 = board("b1", H1, A1);
  const b2 = board("b2", A2, H2);
  const other: TeamPairingData = { ...match([board("b9", H3, A2)]), id: "tp2" };
  const round: TeamRoundData = { id: "r1", roundNumber: 1, status: "PAIRED", teamPairings: [match([b1, b2]), other] };

  it("re-seats the boards of that match from the rosters and leaves the others alone", () => {
    const next = applyBoardSwap(round, "tp1", boardSwapUpdates(round.teamPairings[0], b1, "white", "h2"));
    expect(next.teamPairings[0].boardPairings.map((b) => [b.whitePlayer.id, b.blackPlayer?.id])).toEqual([
      ["h2", "a1"],
      ["a2", "h1"],
    ]);
    expect(next.teamPairings[1]).toBe(other);
    expect(round.teamPairings[0].boardPairings[0].whitePlayer).toBe(H1);
  });

  it("a player neither roster holds leaves the seat as it was", () => {
    const next = applyBoardSwap(round, "tp1", [{ boardPairingId: "b1", whitePlayerId: "zz", blackPlayerId: "a1" }]);
    expect(next.teamPairings[0].boardPairings[0].whitePlayer).toBe(H1);
  });
});

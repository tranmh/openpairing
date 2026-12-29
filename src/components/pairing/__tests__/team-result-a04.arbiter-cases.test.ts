/**
 * Arbiter cases: the team view's boards — which player sits for the home
 * team, the home–away result mapping, and the lineup swap. A short team's
 * empty seat is a board without a black player (buildMatchBoards).
 */
import { describe, expect, it } from "vitest";
import {
  apiResultToHomeResult,
  applyBoardSwap,
  boardSides,
  boardSwapUpdates,
  homeAwayResultLabel,
  homeResultToApiResult,
} from "../team-result-logic";
import type { BoardPairingData, PlayerInfo, TeamPairingData, TeamRoundData } from "../pairing-types";

const P = (id: string): PlayerInfo => ({ id, name: `N-${id}`, ratingNational: 1500, ratingInternational: 0, startingRank: 1 });
const H = [P("h1"), P("h2"), P("h3"), P("h4")];
const A = [P("a1"), P("a2"), P("a3")];

function board(id: string, n: number, white: PlayerInfo, black: PlayerInfo | null, extra: Partial<BoardPairingData> = {}): BoardPairingData {
  return { id, boardNumber: n, result: "NOT_PLAYED", whitePlayer: white, blackPlayer: black, ...extra };
}

/** Home 4 members vs away 3 members on 4 boards, alternating colours, board 4 lost by away. */
function shortMatch(): TeamPairingData {
  return {
    id: "tp",
    homeScore: 1,
    awayScore: 0,
    homeTeam: { id: "H", name: "Home", shortName: null, members: H.map((p, i) => ({ boardNumber: i + 1, player: p })) },
    awayTeam: { id: "A", name: "Away", shortName: null, members: A.map((p, i) => ({ boardNumber: i + 1, player: p })) },
    boardPairings: [
      board("b1", 1, H[0], A[0], { whiteIsHome: true }),
      board("b2", 2, A[1], H[1], { whiteIsHome: false }),
      board("b3", 3, H[2], A[2], { whiteIsHome: true }),
      board("b4", 4, H[3], null, { whiteIsHome: true, result: "WHITE_WIN_FORFEIT" }),
    ],
  };
}

describe("boardSwapUpdates — a short team's empty seat", () => {
  it("moving the home player of the forfeit board onto board 1 does not throw (regression)", () => {
    const tp = shortMatch();
    expect(() => boardSwapUpdates(tp, tp.boardPairings[0], "white", "h4")).not.toThrow();
  });

  it("…and sends only the clicked board: the forfeit board has no seat to swap against", () => {
    const tp = shortMatch();
    expect(boardSwapUpdates(tp, tp.boardPairings[0], "white", "h4")).toEqual([
      { boardPairingId: "b1", whitePlayerId: "h4", blackPlayerId: "a1" },
    ]);
  });

  it("a home player on black (board 2) swapped with the board-3 white home player: both boards updated", () => {
    const tp = shortMatch();
    expect(boardSwapUpdates(tp, tp.boardPairings[1], "black", "h3")).toEqual([
      { boardPairingId: "b2", whitePlayerId: "a2", blackPlayerId: "h3" },
      { boardPairingId: "b3", whitePlayerId: "h2", blackPlayerId: "a3" },
    ]);
  });

  it("an away player swapped between boards 1 and 3 (both black)", () => {
    const tp = shortMatch();
    expect(boardSwapUpdates(tp, tp.boardPairings[0], "black", "a3")).toEqual([
      { boardPairingId: "b1", whitePlayerId: "h1", blackPlayerId: "a3" },
      { boardPairingId: "b3", whitePlayerId: "h3", blackPlayerId: "a1" },
    ]);
  });

  it("a reserve not seated in the match takes the seat: one update", () => {
    const tp = shortMatch();
    tp.homeTeam.members!.push({ boardNumber: 5, player: P("h5") });
    expect(boardSwapUpdates(tp, tp.boardPairings[2], "white", "h5")).toEqual([
      { boardPairingId: "b3", whitePlayerId: "h5", blackPlayerId: "a3" },
    ]);
  });
});

describe("applyBoardSwap — the optimistic re-seat", () => {
  const round = (tp: TeamPairingData): TeamRoundData => ({ id: "r", roundNumber: 2, status: "PAIRED", teamPairings: [tp] });

  it("the two swapped boards show their new players, the others stay the same objects", () => {
    const tp = shortMatch();
    const out = applyBoardSwap(round(tp), "tp", boardSwapUpdates(tp, tp.boardPairings[1], "black", "h3"));
    const boards = out.teamPairings[0].boardPairings;
    expect(boards[1].blackPlayer!.id).toBe("h3");
    expect(boards[2].whitePlayer.id).toBe("h2");
    expect(boards[0]).toBe(tp.boardPairings[0]);
    expect(boards[3]).toBe(tp.boardPairings[3]);
  });

  it("another match id: the round is re-built but its matches are untouched", () => {
    const tp = shortMatch();
    const out = applyBoardSwap(round(tp), "other", [{ boardPairingId: "b1", whitePlayerId: "h2", blackPlayerId: "a1" }]);
    expect(out.teamPairings[0]).toBe(tp);
  });

  it("the forfeit board's missing black player stays missing after an update naming nobody on the rosters", () => {
    const tp = shortMatch();
    const out = applyBoardSwap(round(tp), "tp", [{ boardPairingId: "b4", whitePlayerId: "h4", blackPlayerId: "ghost" }]);
    expect(out.teamPairings[0].boardPairings[3].blackPlayer).toBeNull();
  });
});

describe("boardSides", () => {
  it("the forfeit board of a short away team: the home player is home, nobody away", () => {
    const tp = shortMatch();
    expect(boardSides(tp.boardPairings[3], tp)).toMatchObject({ isWhiteHome: true, homePlayer: H[3], awayPlayer: null });
  });

  it("a forfeit board where the HOME team is short: the away player is white and away", () => {
    const tp = shortMatch();
    const b = board("bx", 4, A[2], null, { whiteIsHome: false, result: "WHITE_WIN_FORFEIT" });
    expect(boardSides(b, tp)).toMatchObject({ isWhiteHome: false, homePlayer: null, awayPlayer: A[2] });
  });

  it("no recorded side, rosters do not know white, black is on the away roster: white is home", () => {
    const tp = shortMatch();
    const b = board("bx", 1, P("stranger"), A[0]);
    expect(boardSides(b, tp).isWhiteHome).toBe(true);
  });

  it("no recorded side and neither player on a roster: counted as the away team's white board", () => {
    const tp = shortMatch();
    expect(boardSides(board("bx", 1, P("x"), P("y")), tp).isWhiteHome).toBe(false);
  });

  it("a team without member lists loaded falls back to the recorded side", () => {
    const tp: TeamPairingData = { ...shortMatch(), homeTeam: { id: "H", name: "H", shortName: null }, awayTeam: { id: "A", name: "A", shortName: null } };
    expect(boardSides(board("bx", 2, A[0], H[0], { whiteIsHome: false }), tp).isWhiteHome).toBe(false);
  });
});

describe("home–away results", () => {
  it.each(["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT", "NOT_PLAYED"])(
    "%s survives a round trip home → api → home on a black-home board",
    (r) => {
      expect(apiResultToHomeResult(homeResultToApiResult(r, false), false)).toBe(r);
    },
  );

  it("home wins on a board where home has black: the API stores BLACK_WIN", () => {
    expect(homeResultToApiResult("WHITE_WIN", false)).toBe("BLACK_WIN");
  });

  it("a home forfeit win where home has black is stored as a black forfeit win", () => {
    expect(homeResultToApiResult("WHITE_WIN_FORFEIT", false)).toBe("BLACK_WIN_FORFEIT");
  });

  it("the label of a black-home board reads home first: BLACK_WIN shows as 1 - 0", () => {
    expect(homeAwayResultLabel("BLACK_WIN", false)).toBe(homeAwayResultLabel("WHITE_WIN", true));
  });

  it("a draw reads the same on both boards", () => {
    expect(homeAwayResultLabel("DRAW", false)).toBe(homeAwayResultLabel("DRAW", true));
  });
});

import { describe, expect, it } from "vitest";
import { lastDecidedRoundByTeam } from "../withdrawal-round";

describe("lastDecidedRoundByTeam (the withdraw dialog's suggestion in a league)", () => {
  const decided = [{ result: "WHITE_WIN", blackPlayerId: "p" }];
  const open = [{ result: "NOT_PLAYED", blackPlayerId: "p" }];

  it("the team's last round with a decided match, not the division's latest completed round", () => {
    const rounds = lastDecidedRoundByTeam([
      { roundNumber: 1, roundStatus: "COMPLETED", homeTeamId: "a", awayTeamId: "b", boardPairings: decided },
      // Round 2 of a and c postponed (open); round 3 played.
      { roundNumber: 2, roundStatus: "IN_PROGRESS", homeTeamId: "a", awayTeamId: "c", boardPairings: open },
      { roundNumber: 3, roundStatus: "IN_PROGRESS", homeTeamId: "b", awayTeamId: "c", boardPairings: decided },
      // A bye proves nothing.
      { roundNumber: 4, roundStatus: "IN_PROGRESS", homeTeamId: "a", awayTeamId: null, boardPairings: [] },
    ]);
    expect(rounds).toEqual(new Map([["a", 1], ["b", 3], ["c", 3]]));
  });

  it("a forfeit-only or boardless match of a round not completed proves nothing (review finding 1)", () => {
    const forfeitOnly = [{ result: "WHITE_WIN_FORFEIT", blackPlayerId: null }];
    const rounds = lastDecidedRoundByTeam([
      { roundNumber: 1, roundStatus: "PAIRED", homeTeamId: "a", awayTeamId: "b", boardPairings: forfeitOnly },
      { roundNumber: 2, roundStatus: "PAIRED", homeTeamId: "a", awayTeamId: "c", boardPairings: [] },
      // Once its round is completed the forfeit match is decided.
      { roundNumber: 3, roundStatus: "COMPLETED", homeTeamId: "b", awayTeamId: "c", boardPairings: forfeitOnly },
    ]);
    expect(rounds).toEqual(new Map([["b", 3], ["c", 3]]));
  });
});

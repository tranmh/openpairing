// A withdrawn player's byes and forfeits (Player.active === false).
//
// Rule (tiebreak/withdrawal.ts; Altbach FINDING-22): everything scored BEFORE
// the withdrawal stays — games, forfeit wins, byes. Only byes / forfeits of
// rounds AFTER the withdrawal credit nothing. Rounds paired one at a time
// (Swiss) never seat a withdrawn player, so all their rows date from before;
// in a schedule written in one go (round robin, WAM groups; `scheduled`) the
// rounds after the player's last appearance at the board are after it.
// The display flag `withdrawn` lives on the StandingsRow, not on the context.

import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(
  id: string,
  rank: number,
  active: boolean = true,
): PlayerData {
  return {
    id,
    name: id,
    ratingNational: 2000 - rank * 50,
    ratingInternational: 2000 - rank * 50,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
    active,
  };
}

describe("buildContext — what a withdrawn player keeps", () => {
  it("a scheduled BYE after the withdrawal credits nothing", () => {
    // Round robin: p1 played round 1, withdrew, and the schedule still gives
    // p1 the bye of round 2.
    const players: PlayerData[] = [
      makePlayer("p1", 1, /* active */ false),
      makePlayer("p2", 2),
      makePlayer("p3", 3),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        scheduled: true,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }],
      },
      {
        roundNumber: 2,
        scheduled: true,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
          { whitePlayerId: "p2", blackPlayerId: "p3", result: "WHITE_WIN" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(1); // the game, not the bye
    expect(ctx.playerScores.get("p2")).toBe(1);
    expect(ctx.creditCutoffs?.get("p1")).toBe(1);
  });

  it("a scheduled BYE before the withdrawal counts", () => {
    const players: PlayerData[] = [makePlayer("p1", 1, false), makePlayer("p2", 2), makePlayer("p3", 3)];
    const rounds: RoundData[] = [
      { roundNumber: 1, scheduled: true, pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "BYE" }] },
      { roundNumber: 2, scheduled: true, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }] },
      { roundNumber: 3, scheduled: true, pairings: [{ whitePlayerId: "p3", blackPlayerId: "p1", result: "WHITE_WIN_FORFEIT" }] },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(1.5);
    expect(ctx.playerScores.get("p3")).toBe(1);
  });

  it("a forfeit win before the withdrawal counts (Swiss: rows paired one at a time)", () => {
    // Altbach U08: A096 won round 1 by forfeit, then moved to another
    // tournament (withdrawn here) — the point stays, as in the TRF.
    const players: PlayerData[] = [makePlayer("p1", 1), makePlayer("p2", 2, false)];
    const rounds: RoundData[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "BLACK_WIN_FORFEIT" }] },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p2")).toBe(1);
    expect(ctx.playerScores.get("p1")).toBe(0);
  });

  it("a late entrant's missed-round byes count after a withdrawal (Swiss)", () => {
    const players: PlayerData[] = [makePlayer("p1", 1, false)];
    const rounds: RoundData[] = [
      { roundNumber: 1, pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "HALF_POINT_BYE" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "BYE" }] },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(1.5);
  });

  it("cutoffs passed in win over the folded rounds (standings after round N)", () => {
    // Round robin, standings after round 1: p1's bye in round 1 is before an
    // appearance in round 2 (not folded), so it counts — as in the full table.
    const players: PlayerData[] = [makePlayer("p1", 1, false), makePlayer("p2", 2)];
    const rounds: RoundData[] = [
      { roundNumber: 1, scheduled: true, pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "BYE" }] },
    ];
    expect(buildContext(players, rounds, SETTINGS).playerScores.get("p1")).toBe(0);
    expect(buildContext(players, rounds, SETTINGS, new Map([["p1", 2]])).playerScores.get("p1")).toBe(1);
  });

  it("STILL counts regular game-result points (no bye/forfeit) for the deactivated player", () => {
    // Game points earned BEFORE the withdrawal are preserved: the engine
    // records WHITE_WIN/DRAW/BLACK_WIN only for games that actually happened.
    const players: PlayerData[] = [
      makePlayer("p1", 1, /* active */ false), // since deactivated
      makePlayer("p2", 2),
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          // played a real game and won (this was before deactivation)
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
        ],
      },
    ];

    const ctx = buildContext(players, rounds, SETTINGS);
    // The pre-deactivation win stays on the books.
    expect(ctx.playerScores.get("p1")).toBe(1);
    expect(ctx.playerScores.get("p2")).toBe(0);
  });

  it("active players' BYE still credits normally", () => {
    // Regression guard for the active-player happy path.
    const players: PlayerData[] = [
      makePlayer("p1", 1), // active
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(1);
  });

  it("missing `active` field defaults to active=true (backward compat)", () => {
    // WAM standings and other callers may not set `active`. Treat undefined as
    // true so we never silently strip points from data that doesn't know about
    // the field.
    const players: PlayerData[] = [
      {
        id: "p1",
        name: "p1",
        ratingNational: 1500,
        ratingInternational: 1500,
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
        startingRank: 1,
        rankCorrection: null,
        pointsAdd: null,
        dwzIndex: null,
        birthDate: null,
        // no `active` field
      },
    ];
    const rounds: RoundData[] = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" },
        ],
      },
    ];
    const ctx = buildContext(players, rounds, SETTINGS);
    expect(ctx.playerScores.get("p1")).toBe(1);
  });
});

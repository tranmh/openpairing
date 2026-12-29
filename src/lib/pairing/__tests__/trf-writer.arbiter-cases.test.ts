/**
 * Arbiter's view of the TRF handed to the Swiss engines (bbpPairings /
 * JaVaFo). Every expectation is worked out by hand from the TRF-2016/26
 * result codes and FIDE C.04 (who is in the round, what each player scored,
 * which colours were played), not copied from the writer's output.
 */
import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import type { Player as TrfPlayer, Tournament } from "@echecs/trf";
import {
  buildReverseIdMap,
  pairingInputToTrf,
  teamPairingInputToTrf,
} from "../trf-writer";
import { roundsToPastGames } from "../converter";
import type { PairingControls, PairingInput, PairingPlayer, PastGame } from "../types";
import type { GameResult } from "@/generated/prisma/client";

function players(n: number, withdrawn: number[] = []): PairingPlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    rating: 2400 - i * 10,
    ...(withdrawn.includes(i + 1) ? { withdrawn: true } : {}),
  }));
}

function trf(input: PairingInput, round: number, dialect?: "bbp" | "javafo"): Tournament {
  const parsed = parse(pairingInputToTrf(input, round, dialect ? { dialect } : undefined));
  if (!parsed) throw new Error("TRF did not parse back");
  return parsed;
}

function byNumber(t: Tournament): Map<number, TrfPlayer> {
  return new Map(t.players.map((p) => [p.pairingNumber, p]));
}

/** One stored round (Prisma result enum) → engine history. */
function rounds(
  ...rs: Array<Array<[string, string | null, GameResult]>>
): PastGame[][] {
  return roundsToPastGames(
    rs.map((r) => ({
      pairings: r.map(([w, b, result]) => ({ whitePlayerId: w, blackPlayerId: b, result })),
    })),
  );
}

describe("TRF points column — what the engine thinks each player has scored", () => {
  it("3 rounds: win, draw, loss totals 1.5 for p1", () => {
    const t = trf(
      {
        players: players(4),
        gameHistory: rounds(
          [["p1", "p2", "WHITE_WIN"], ["p3", "p4", "DRAW"]],
          [["p3", "p1", "DRAW"], ["p2", "p4", "BLACK_WIN"]],
          [["p1", "p4", "BLACK_WIN"], ["p2", "p3", "WHITE_WIN"]],
        ),
      },
      4,
    );
    const p = byNumber(t);
    // p1: 1 + 0.5 + 0 ; p2: 0 + 0 + 1 ; p3: 0.5 + 0.5 + 0 ; p4: 0.5 + 1 + 1
    expect(p.get(1)!.points).toBe(1.5);
    expect(p.get(2)!.points).toBe(1);
    expect(p.get(3)!.points).toBe(1);
    expect(p.get(4)!.points).toBe(2.5);
  });

  it("sum of points over the field equals one point per decided played game", () => {
    const t = trf(
      {
        players: players(6),
        gameHistory: rounds(
          [["p1", "p4", "WHITE_WIN"], ["p5", "p2", "DRAW"], ["p3", "p6", "BLACK_WIN"]],
          [["p6", "p1", "DRAW"], ["p2", "p3", "WHITE_WIN"], ["p4", "p5", "DRAW"]],
        ),
      },
      3,
    );
    const total = t.players.reduce((s, p) => s + p.points, 0);
    expect(total).toBe(6); // 3 boards × 2 rounds
  });

  it("a double forfeit adds 0 to both players (not 1 to black)", () => {
    const t = trf(
      {
        players: players(4),
        gameHistory: rounds([["p1", "p2", "DOUBLE_FORFEIT"], ["p3", "p4", "WHITE_WIN"]]),
      },
      2,
    );
    const p = byNumber(t);
    expect(p.get(1)!.points).toBe(0);
    expect(p.get(2)!.points).toBe(0);
    expect(t.players.reduce((s, x) => s + x.points, 0)).toBe(1);
  });

  it("an unplayed game (NOT_PLAYED in a completed round) scores 0 for both", () => {
    const t = trf(
      { players: players(2), gameHistory: rounds([["p1", "p2", "NOT_PLAYED"]]) },
      2,
    );
    const p = byNumber(t);
    expect(p.get(1)!.points).toBe(0);
    expect(p.get(2)!.points).toBe(0);
  });

  it("a draw by forfeit (DRAW_FORFEIT) gives ½ to each side", () => {
    const t = trf(
      { players: players(2), gameHistory: rounds([["p1", "p2", "DRAW_FORFEIT"]]) },
      2,
    );
    const p = byNumber(t);
    expect(p.get(1)!.points).toBe(0.5);
    expect(p.get(2)!.points).toBe(0.5);
  });

  it("forfeit wins count the full point for the winner and none for the no-show", () => {
    const t = trf(
      {
        players: players(4),
        gameHistory: rounds([["p1", "p2", "BLACK_WIN_FORFEIT"], ["p3", "p4", "WHITE_WIN_FORFEIT"]]),
      },
      2,
    );
    const p = byNumber(t);
    expect([1, 2, 3, 4].map((n) => p.get(n)!.points)).toEqual([0, 1, 1, 0]);
  });

  it("all-draw tournament: every player has rounds/2 points", () => {
    const t = trf(
      {
        players: players(4),
        gameHistory: rounds(
          [["p1", "p3", "DRAW"], ["p2", "p4", "DRAW"]],
          [["p4", "p1", "DRAW"], ["p3", "p2", "DRAW"]],
          [["p1", "p2", "DRAW"], ["p3", "p4", "DRAW"]],
        ),
      },
      4,
    );
    for (const pl of t.players) expect(pl.points).toBe(1.5);
  });
});

describe("TRF byes — requested, pairing-allocated and absent", () => {
  it("a full-point bye (PAB) reaches the engine as '+' without opponent and 1 point", () => {
    const t = trf(
      { players: players(3), gameHistory: rounds([["p1", "p2", "DRAW"], ["p3", null, "BYE"]]) },
      2,
    );
    const r = byNumber(t).get(3)!;
    expect(r.results[0]).toMatchObject({ round: 1, opponentId: null, result: "+" });
    expect(r.points).toBe(1);
  });

  it("a requested half-point bye reaches the engine as 'H' and ½ point", () => {
    const t = trf(
      { players: players(3), gameHistory: rounds([["p1", "p2", "WHITE_WIN"], ["p3", null, "HALF_POINT_BYE"]]) },
      2,
    );
    const r = byNumber(t).get(3)!;
    expect(r.results[0]).toMatchObject({ opponentId: null, result: "H" });
    expect(r.points).toBe(0.5);
  });

  it("a zero-point bye scores 0 and carries no opponent and no colour", () => {
    const t = trf(
      { players: players(3), gameHistory: rounds([["p1", "p2", "WHITE_WIN"], ["p3", null, "ZERO_POINT_BYE"]]) },
      2,
    );
    const r = byNumber(t).get(3)!;
    expect(r.results[0].opponentId).toBeNull();
    expect(r.results[0].color).toBe("-");
    expect(r.points).toBe(0);
  });

  it("a bye never gives a colour (C.04: unplayed rounds do not count for colour)", () => {
    const t = trf(
      { players: players(3), gameHistory: rounds([["p1", "p2", "DRAW"], ["p3", null, "BYE"]]) },
      2,
    );
    expect(byNumber(t).get(3)!.results[0].color).toBe("-");
  });

  it("a player missing from a round (absent, no row) gets 'Z' and 0 points", () => {
    const t = trf(
      {
        players: players(3),
        gameHistory: rounds([["p1", "p2", "WHITE_WIN"]], [["p3", "p1", "DRAW"]]),
      },
      3,
    );
    const p3 = byNumber(t).get(3)!;
    expect(p3.results[0]).toMatchObject({ round: 1, opponentId: null, result: "Z" });
    expect(p3.results[1]).toMatchObject({ round: 2, opponentId: 1, color: "w", result: "=" });
    expect(p3.points).toBe(0.5);
  });

  it("two byes for the same player in two rounds are both on record (the engine needs them for the no-second-PAB rule)", () => {
    const t = trf(
      {
        players: players(3),
        gameHistory: rounds(
          [["p1", "p2", "DRAW"], ["p3", null, "BYE"]],
          [["p2", "p1", "DRAW"], ["p3", null, "BYE"]],
        ),
      },
      3,
    );
    const p3 = byNumber(t).get(3)!;
    expect(p3.results.map((r) => r.result)).toEqual(["+", "+"]);
    expect(p3.points).toBe(2);
  });
});

describe("TRF for late entrants", () => {
  it("a late entrant in round 3 has 'Z' for rounds 1 and 2 and appears at the end of the list", () => {
    const ps = [...players(4), { id: "late", rating: 2500 }];
    const t = trf(
      {
        players: ps,
        gameHistory: rounds(
          [["p1", "p3", "WHITE_WIN"], ["p2", "p4", "DRAW"]],
          [["p4", "p1", "BLACK_WIN"], ["p3", "p2", "DRAW"]],
        ),
      },
      3,
    );
    const late = byNumber(t).get(5)!;
    expect(late.results.map((r) => r.result)).toEqual(["Z", "Z"]);
    expect(late.points).toBe(0);
    // the late entrant's rating stays what the arbiter entered
    expect(late.rating).toBe(2500);
  });

  it("a late entrant credited with half-point byes for missed rounds carries those points", () => {
    const ps = [...players(2), { id: "late", rating: 1500 }];
    const t = trf(
      {
        players: ps,
        gameHistory: rounds(
          [["p1", "p2", "DRAW"], ["late", null, "HALF_POINT_BYE"]],
          [["p2", "p1", "DRAW"], ["late", null, "HALF_POINT_BYE"]],
        ),
      },
      3,
    );
    const late = byNumber(t).get(3)!;
    expect(late.results.map((r) => r.result)).toEqual(["H", "H"]);
    expect(late.points).toBe(1);
  });
});

describe("TRF for withdrawn players", () => {
  it("a player withdrawn after round 2 keeps his played games and is 'Z' for round 3", () => {
    const t = trf(
      {
        players: players(4, [2]),
        gameHistory: rounds(
          [["p1", "p2", "DRAW"], ["p3", "p4", "WHITE_WIN"]],
          [["p2", "p3", "WHITE_WIN"], ["p4", "p1", "DRAW"]],
        ),
      },
      3,
    );
    const p2 = byNumber(t).get(2)!;
    expect(p2.results.map((r) => r.result)).toEqual(["=", "1", "Z"]);
    expect(p2.results[2]).toMatchObject({ round: 3, opponentId: null, color: "-" });
    expect(p2.points).toBe(1.5);
  });

  it("a player withdrawn before round 1 has exactly one entry: 'Z' for round 1", () => {
    const t = trf({ players: players(3, [3]), gameHistory: [] }, 1);
    const p3 = byNumber(t).get(3)!;
    expect(p3.results).toHaveLength(1);
    expect(p3.results[0]).toMatchObject({ round: 1, result: "Z" });
  });

  it("everybody withdrawn: every player is 'Z' for the round and the file still parses", () => {
    const t = trf({ players: players(3, [1, 2, 3]), gameHistory: [] }, 1);
    for (const p of t.players) expect(p.results.map((r) => r.result)).toEqual(["Z"]);
  });

  it("withdrawn players keep their pairing number — the opponents' cross-references stay valid", () => {
    const t = trf(
      { players: players(4, [1]), gameHistory: rounds([["p1", "p4", "BLACK_WIN"], ["p2", "p3", "DRAW"]]) },
      2,
    );
    expect(byNumber(t).get(4)!.results[0]).toMatchObject({ opponentId: 1, color: "b", result: "1" });
  });
});

describe("TRF colours and opponents", () => {
  it("colour history alternates as played: W, B, W for p1", () => {
    const t = trf(
      {
        players: players(4),
        gameHistory: rounds(
          [["p1", "p3", "DRAW"], ["p4", "p2", "DRAW"]],
          [["p2", "p1", "DRAW"], ["p3", "p4", "DRAW"]],
          [["p1", "p4", "DRAW"], ["p2", "p3", "DRAW"]],
        ),
      },
      4,
    );
    const p1 = byNumber(t).get(1)!;
    expect(p1.results.map((r) => r.color)).toEqual(["w", "b", "w"]);
    expect(p1.results.map((r) => r.opponentId)).toEqual([3, 2, 4]);
  });

  it("every played game appears on both cards with opposite colours and mutual opponents", () => {
    const t = trf(
      {
        players: players(6),
        gameHistory: rounds(
          [["p1", "p4", "WHITE_WIN"], ["p5", "p2", "DRAW"], ["p3", "p6", "BLACK_WIN"]],
          [["p6", "p1", "DRAW"], ["p2", "p3", "WHITE_WIN"], ["p4", "p5", "DRAW"]],
        ),
      },
      3,
    );
    const p = byNumber(t);
    for (const pl of t.players) {
      for (const r of pl.results) {
        if (r.opponentId == null) continue;
        const opp = p.get(r.opponentId)!.results.find((x) => x.round === r.round)!;
        expect(opp.opponentId).toBe(pl.pairingNumber);
        expect(new Set([opp.color, r.color])).toEqual(new Set(["w", "b"]));
      }
    }
  });

  it("result codes are complementary on both cards ('1' ↔ '0', '=' ↔ '=')", () => {
    const t = trf(
      { players: players(4), gameHistory: rounds([["p1", "p2", "BLACK_WIN"], ["p3", "p4", "DRAW"]]) },
      2,
    );
    const p = byNumber(t);
    expect(p.get(1)!.results[0].result).toBe("0");
    expect(p.get(2)!.results[0].result).toBe("1");
    expect(p.get(3)!.results[0].result).toBe("=");
    expect(p.get(4)!.results[0].result).toBe("=");
  });
});

describe("TRF header: rounds (XXR) and initial colour", () => {
  it.each([
    [1, undefined, 1],
    [3, 9, 9],
    [9, 9, 9],
    [10, 9, 10], // an extra round added past the planned count
    [1, 1, 1],
  ])("pairing round %i with totalRounds %s writes XXR %i", (round, total, expected) => {
    const controls: PairingControls | undefined = total ? { totalRounds: total } : undefined;
    const t = trf({ players: players(2), gameHistory: [], controls }, round);
    expect(t.rounds).toBe(expected);
  });

  it("initial colour defaults to white for player 1", () => {
    expect(trf({ players: players(2), gameHistory: [] }, 1).initialColour).toBe("W");
  });

  it("initial colour black is passed through", () => {
    expect(
      trf({ players: players(2), gameHistory: [], controls: { initialColor: "B" } }, 1).initialColour,
    ).toBe("B");
  });

  it("player names are anonymised and ratings passed as entered, incl. unrated 0", () => {
    const t = trf(
      { players: [{ id: "a", rating: 0 }, { id: "b", rating: 2850 }], gameHistory: [] },
      1,
    );
    expect(t.players.map((p) => p.name)).toEqual(["Player 1", "Player 2"]);
    expect(t.players[1].rating).toBe(2850);
    expect(t.players[0].rating ?? 0).toBe(0);
  });

  it("a 500-player field gets pairing numbers 1..500 in starting order", () => {
    const t = trf({ players: players(500), gameHistory: [] }, 1);
    expect(t.players).toHaveLength(500);
    expect(t.players.map((p) => p.pairingNumber)).toEqual(
      Array.from({ length: 500 }, (_, i) => i + 1),
    );
  });
});

describe("TRF acceleration (code 250)", () => {
  it("BAKU (C.04.7), 10 players, 9 rounds: GA = players 1–6; 1 point in rounds 1–3, 0.5 in rounds 4–5", () => {
    const t = trf(
      { players: players(10), gameHistory: [], controls: { accelerationType: "BAKU", totalRounds: 9 } },
      1,
    );
    expect(t.acceleratedRounds).toEqual([
      { firstPlayerId: 1, lastPlayerId: 6, firstRound: 1, lastRound: 3, gamePoints: 1, matchPoints: 0 },
      { firstPlayerId: 1, lastPlayerId: 6, firstRound: 4, lastRound: 5, gamePoints: 0.5, matchPoints: 0 },
    ]);
  });

  it("BAKU, 8 players, 7 rounds: accelerated through round 4 (ceil(7/2)), full point in rounds 1–2", () => {
    const t = trf(
      { players: players(8), gameHistory: [], controls: { accelerationType: "BAKU", totalRounds: 7 } },
      1,
    );
    expect(t.acceleratedRounds).toEqual([
      { firstPlayerId: 1, lastPlayerId: 4, firstRound: 1, lastRound: 2, gamePoints: 1, matchPoints: 0 },
      { firstPlayerId: 1, lastPlayerId: 4, firstRound: 3, lastRound: 4, gamePoints: 0.5, matchPoints: 0 },
    ]);
  });

  it("BAKU with a single player has no top half → no 250 line", () => {
    const t = trf(
      { players: players(1), gameHistory: [], controls: { accelerationType: "BAKU", totalRounds: 5 } },
      1,
    );
    expect(t.acceleratedRounds ?? []).toEqual([]);
  });

  it("STANDARD acceleration: top half +1 in rounds 1–2 regardless of length", () => {
    const t = trf(
      { players: players(6), gameHistory: [], controls: { accelerationType: "STANDARD", totalRounds: 11 } },
      1,
    );
    expect(t.acceleratedRounds).toEqual([
      { firstPlayerId: 1, lastPlayerId: 3, firstRound: 1, lastRound: 2, gamePoints: 1, matchPoints: 0 },
    ]);
  });

  it("acceleration counts withdrawn players in the starting list (pairing numbers stay fixed)", () => {
    const t = trf(
      {
        players: players(6, [2]),
        gameHistory: [],
        controls: { accelerationType: "STANDARD", totalRounds: 5 },
      },
      1,
    );
    expect(t.acceleratedRounds?.[0].lastPlayerId).toBe(3);
  });
});

describe("TRF prohibited pairings (code 260)", () => {
  it("a forbidden pair is prohibited from round 1 through the round being paired", () => {
    const t = trf(
      { players: players(4), gameHistory: [[], []], controls: { forbiddenPairs: [["p1", "p4"]] } },
      3,
    );
    expect(t.prohibitedPairings).toEqual([{ firstRound: 1, lastRound: 3, playerIds: [1, 4] }]);
  });

  it("two forbidden pairs produce two separate 260 lines", () => {
    const t = trf(
      {
        players: players(6),
        gameHistory: [],
        controls: { forbiddenPairs: [["p1", "p2"], ["p5", "p3"]] },
      },
      1,
    );
    expect(t.prohibitedPairings).toEqual([
      { firstRound: 1, lastRound: 1, playerIds: [1, 2] },
      { firstRound: 1, lastRound: 1, playerIds: [5, 3] },
    ]);
  });

  it("a club group of three emits one 260 line with all three numbers for this round only", () => {
    const t = trf(
      {
        players: players(6),
        gameHistory: [[], [], [], []],
        controls: { clubGroups: [["p2", "p4", "p6"]] },
      },
      5,
    );
    expect(t.prohibitedPairings).toEqual([{ firstRound: 5, lastRound: 5, playerIds: [2, 4, 6] }]);
  });

  it("a club group left with one member after releases emits nothing", () => {
    const t = trf(
      {
        players: players(4),
        gameHistory: [],
        controls: { clubGroups: [["p1", "p2"]], releasedPlayerIds: new Set(["p1"]) },
      },
      1,
    );
    expect(t.prohibitedPairings ?? []).toEqual([]);
  });

  it("no controls at all → no 250 and no 260", () => {
    const t = trf({ players: players(4), gameHistory: [] }, 1);
    expect(t.acceleratedRounds ?? []).toEqual([]);
    expect(t.prohibitedPairings ?? []).toEqual([]);
  });
});

describe("JaVaFo dialect XXA lines", () => {
  it("BAKU 5 rounds, 4 players: XXA for GA (players 1 and 2): 1 in rounds 1–2, 0.5 in round 3, 0 after", () => {
    const text = pairingInputToTrf(
      { players: players(4), gameHistory: [], controls: { accelerationType: "BAKU", totalRounds: 5 } },
      1,
      { dialect: "javafo" },
    );
    const xxa = text.split("\n").filter((l) => l.startsWith("XXA"));
    expect(xxa).toHaveLength(2);
    expect(xxa[0].trim().split(/\s+/)).toEqual(["XXA", "1", "1.0", "1.0", "0.5", "0.0", "0.0"]);
    expect(xxa[1].trim().split(/\s+/)).toEqual(["XXA", "2", "1.0", "1.0", "0.5", "0.0", "0.0"]);
  });

  it("STANDARD in a 1-round event clamps the history at XXR (no entry for round 2)", () => {
    const text = pairingInputToTrf(
      { players: players(2), gameHistory: [], controls: { accelerationType: "STANDARD", totalRounds: 1 } },
      1,
      { dialect: "javafo" },
    );
    const xxa = text.split("\n").filter((l) => l.startsWith("XXA"));
    expect(xxa.map((l) => l.trim().split(/\s+/))).toEqual([["XXA", "1", "1.0"]]);
  });

  it("XXC follows the initial colour black", () => {
    const text = pairingInputToTrf(
      { players: players(2), gameHistory: [], controls: { initialColor: "B" } },
      1,
      { dialect: "javafo" },
    );
    expect(text.trimEnd().split("\n").at(-1)).toBe("XXC black1");
  });
});

describe("Team TRF — the engine sees match points from the caller", () => {
  it("uses the injected cumulative scores, not the game results", () => {
    const input: PairingInput = {
      players: [
        { id: "A", rating: 2000 },
        { id: "B", rating: 1900 },
      ],
      gameHistory: [[{ white: "A", black: "B", result: 1 }]],
    };
    const parsed = parse(teamPairingInputToTrf(input, 2, new Map([["A", 2], ["B", 0]])))!;
    expect(parsed.players.map((p) => p.points)).toEqual([2, 0]);
    expect(parsed.players.map((p) => p.name)).toEqual(["Team 1", "Team 2"]);
  });

  it("a team missing from the score map gets 0", () => {
    const input: PairingInput = {
      players: [{ id: "A", rating: 2000 }, { id: "B", rating: 1900 }],
      gameHistory: [],
    };
    const parsed = parse(teamPairingInputToTrf(input, 1, new Map()))!;
    expect(parsed.players.map((p) => p.points)).toEqual([0, 0]);
  });

  it("a team bye scored ½ (drawn-match value) is an 'H' entry", () => {
    const input: PairingInput = {
      players: [{ id: "A", rating: 2000 }, { id: "B", rating: 1900 }, { id: "C", rating: 1800 }],
      gameHistory: [[{ white: "A", black: "B", result: 1 }, { white: "C", black: "", result: 0.5 }]],
    };
    const parsed = parse(teamPairingInputToTrf(input, 2, new Map()))!;
    expect(parsed.players[2].results[0]).toMatchObject({ opponentId: null, result: "H" });
  });
});

describe("id maps", () => {
  it("reverse map of 3 players maps 1..3 in input order", () => {
    const r = buildReverseIdMap(players(3));
    expect([...r.entries()]).toEqual([[1, "p1"], [2, "p2"], [3, "p3"]]);
  });
});

// RISK-004. TRF16 (C.04 Annex 2, col. 99 "The scheduled game was not played":
// "- forfeit loss", "+ forfeit win"; cols. 92–97 keep the scheduled opponent
// and colour). FIDE C.04.2 Art. 3.4 "Only played games or matches count in
// situations where the colour sequence is meaningful"; Art. 3.5 two
// participants who did not play "may be paired together in a future round";
// C.04.1 Art. 4: no pairing-allocated bye after scoring a win's points in one
// round without playing.
describe("games not played over the board reach the engine as unplayed", () => {
  const entry = (t: Tournament, n: number, round = 1) => byNumber(t).get(n)!.results[round - 1];

  it("forfeit win for white: '2 w +' / '1 b -' (opponent and scheduled colour kept)", () => {
    const t = trf({ players: players(2), gameHistory: rounds([["p1", "p2", "WHITE_WIN_FORFEIT"]]) }, 2);
    expect(entry(t, 1)).toEqual({ round: 1, opponentId: 2, color: "w", result: "+" });
    expect(entry(t, 2)).toEqual({ round: 1, opponentId: 1, color: "b", result: "-" });
  });

  it("forfeit win for black: white '-', black '+'", () => {
    const t = trf({ players: players(2), gameHistory: rounds([["p1", "p2", "BLACK_WIN_FORFEIT"]]) }, 2);
    expect(entry(t, 1).result).toBe("-");
    expect(entry(t, 2).result).toBe("+");
  });

  it("double forfeit: '-' on both sides, 0 points each", () => {
    const t = trf({ players: players(2), gameHistory: rounds([["p1", "p2", "DOUBLE_FORFEIT"]]) }, 2);
    expect([entry(t, 1).result, entry(t, 2).result]).toEqual(["-", "-"]);
    expect(t.players.map((p) => p.points)).toEqual([0, 0]);
  });

  it("½–½ without play: TRF16 has no unplayed-draw code → '0000 - H' for both (½, no colour, no meeting)", () => {
    const t = trf({ players: players(2), gameHistory: rounds([["p1", "p2", "DRAW_FORFEIT"]]) }, 2);
    expect(entry(t, 1)).toEqual({ round: 1, opponentId: null, color: "-", result: "H" });
    expect(entry(t, 2)).toEqual({ round: 1, opponentId: null, color: "-", result: "H" });
    expect(t.players.map((p) => p.points)).toEqual([0.5, 0.5]);
  });

  it("a played game keeps '1' / '0' with colours", () => {
    const t = trf({ players: players(2), gameHistory: rounds([["p1", "p2", "WHITE_WIN"]]) }, 2);
    expect([entry(t, 1).result, entry(t, 2).result]).toEqual(["1", "0"]);
  });

  it("a full-point bye stays '0000 - +' in the engine input (both engines bar the bye after it)", () => {
    const t = trf({ players: players(3), gameHistory: rounds([["p1", "p2", "WHITE_WIN"], ["p3", null, "BYE"]]) }, 2);
    expect(entry(t, 3)).toEqual({ round: 1, opponentId: null, color: "-", result: "+" });
  });

  it("the team writer uses the same codes for its board-less history (a played match keeps colours)", () => {
    const parsed = parse(
      teamPairingInputToTrf(
        { players: players(2), gameHistory: [[{ white: "p1", black: "p2", result: 1, blackScore: 0 }]] },
        2,
        new Map(),
      ),
    )!;
    expect(parsed.players[0].results[0]).toMatchObject({ opponentId: 2, color: "w", result: "1" });
  });
});

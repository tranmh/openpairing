import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import {
  pairingInputToTrf,
  teamPairingInputToTrf,
  buildIdMap,
  buildReverseIdMap,
} from "../trf-writer";
import type { PairingInput } from "../types";

// Value-pinning tests for the engine-TRF data flow (players, results, points,
// XXR). Existing suites focus on withdrawn handling and controls; the exact
// result codes, colors, opponent cross-references and score accumulation the
// engines actually consume were unpinned (an off-by-one in the opponent map or
// a dropped half point would have survived).

describe("buildReverseIdMap", () => {
  it("is the exact inverse of buildIdMap and includes withdrawn players", () => {
    const players = [
      { id: "a", rating: 2000 },
      { id: "b", rating: 1900, withdrawn: true },
      { id: "c", rating: 1800 },
    ];
    const idMap = buildIdMap(players);
    const reverse = buildReverseIdMap(players);

    expect(reverse.get(1)).toBe("a");
    expect(reverse.get(2)).toBe("b"); // withdrawn still mapped
    expect(reverse.get(3)).toBe("c");
    expect(reverse.size).toBe(3);
    for (const [id, num] of idMap) {
      expect(reverse.get(num)).toBe(id);
    }
  });

  it("returns an empty map for no players", () => {
    expect(buildReverseIdMap([]).size).toBe(0);
  });
});

describe("pairingInputToTrf — result codes, colors, opponents (round-trip)", () => {
  it("emits a draw as '=' for both sides with correct colors and opponents", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
      ],
      gameHistory: [[{ white: "p1", black: "p2", result: 0.5 }]],
    };

    const parsed = parse(pairingInputToTrf(input, 2))!;
    const [w, b] = parsed.players;

    expect(w.results[0]).toEqual({ round: 1, opponentId: 2, color: "w", result: "=" });
    expect(b.results[0]).toEqual({ round: 1, opponentId: 1, color: "b", result: "=" });
    expect(w.points).toBe(0.5);
    expect(b.points).toBe(0.5);
  });

  it("emits decisive games as '1'/'0' seen from each side", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p2", result: 1 }, // white win
          { white: "p3", black: "p4", result: 0 }, // black win
        ],
      ],
    };

    const parsed = parse(pairingInputToTrf(input, 2))!;
    const byNum = new Map(parsed.players.map((p) => [p.pairingNumber, p]));

    expect(byNum.get(1)!.results[0]).toEqual({ round: 1, opponentId: 2, color: "w", result: "1" });
    expect(byNum.get(2)!.results[0]).toEqual({ round: 1, opponentId: 1, color: "b", result: "0" });
    expect(byNum.get(3)!.results[0]).toEqual({ round: 1, opponentId: 4, color: "w", result: "0" });
    expect(byNum.get(4)!.results[0]).toEqual({ round: 1, opponentId: 3, color: "b", result: "1" });
  });

  it("emits bye rows without opponent: full → '+', half → 'H', zero → '-'", () => {
    // Repo convention (pinned): full-point bye is written as '+' (forfeit-win
    // code) rather than TRF16 'U'/'F', and zero-point bye as '-' rather than
    // 'Z'. Equivalent for C.04.1.d bye-allocation purposes: '+' and 'U' both
    // block a second allocated bye; '-' and 'Z' both don't.
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "", result: 1 },
          { white: "p2", black: "", result: 0.5 },
          { white: "p3", black: "", result: 0 },
        ],
      ],
    };

    const parsed = parse(pairingInputToTrf(input, 2))!;
    const byNum = new Map(parsed.players.map((p) => [p.pairingNumber, p]));

    expect(byNum.get(1)!.results[0]).toEqual({ round: 1, opponentId: null, color: "-", result: "+" });
    expect(byNum.get(2)!.results[0]).toEqual({ round: 1, opponentId: null, color: "-", result: "H" });
    expect(byNum.get(3)!.results[0]).toEqual({ round: 1, opponentId: null, color: "-", result: "-" });
    expect(byNum.get(1)!.points).toBe(1);
    expect(byNum.get(2)!.points).toBe(0.5);
    expect(byNum.get(3)!.points).toBe(0);
  });

  it("accumulates points across rounds without dropping half points", () => {
    // p1: win (1) + draw (0.5) + half bye (0.5) = 2.0
    // p2: loss (0) + draw (0.5) + win (1)       = 1.5
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p2", result: 1 },
          { white: "p3", black: "p4", result: 0.5 },
        ],
        [
          { white: "p2", black: "p1", result: 0.5 },
          { white: "p4", black: "p3", result: 1 },
        ],
        [
          { white: "p1", black: "", result: 0.5 }, // half bye
          { white: "p2", black: "p3", result: 1 }, // p2 wins
        ],
      ],
      controls: { totalRounds: 5 },
    };

    const parsed = parse(pairingInputToTrf(input, 4))!;
    const points = new Map(parsed.players.map((p) => [p.pairingNumber, p.points]));
    expect(points.get(1)).toBe(2);
    expect(points.get(2)).toBe(1.5);
    expect(points.get(3)).toBe(0.5); // 0.5 + 0 + 0
    expect(points.get(4)).toBe(1.5); // 0.5 + 1 + Z(0) — absent from round 3
    // p4 missing from round 3 → 'Z' (zero-point, absent) for that round
    const p4 = parsed.players.find((p) => p.pairingNumber === 4)!;
    expect(p4.results[2]).toEqual({ round: 3, opponentId: null, color: "-", result: "Z" });
  });

  it("late joiner: active player absent from earlier rounds gets Z there but none for the target round", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "late", rating: 1850 },
      ],
      gameHistory: [[{ white: "p1", black: "p2", result: 1 }]],
    };

    const parsed = parse(pairingInputToTrf(input, 2))!;
    const late = parsed.players.find((p) => p.pairingNumber === 3)!;

    expect(late.results).toEqual([
      { round: 1, opponentId: null, color: "-", result: "Z" },
    ]);
    expect(late.points).toBe(0);
  });

  it("XXR carries totalRounds when set, else the target round", () => {
    const base: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
      ],
      gameHistory: [],
    };

    expect(pairingInputToTrf(base, 1)).toMatch(/^XXR 1$/m);
    expect(pairingInputToTrf({ ...base, controls: { totalRounds: 9 } }, 3)).toMatch(/^XXR 9$/m);
    // XXR must never fall below the round being paired (engines reject it)
    expect(pairingInputToTrf({ ...base, controls: { totalRounds: 2 } }, 4)).toMatch(/^XXR 4$/m);
  });

  it("single player, no history: one player line, valid XXR", () => {
    const trf = pairingInputToTrf(
      { players: [{ id: "solo", rating: 1500 }], gameHistory: [] },
      1,
    );
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(1);
    expect(trf).toMatch(/^XXR 1$/m);
    const parsed = parse(trf)!;
    expect(parsed.players[0].points).toBe(0);
    expect(parsed.players[0].results).toEqual([]);
  });
});

describe("teamPairingInputToTrf — injected cumulative scores", () => {
  const input: PairingInput = {
    players: [
      { id: "t1", rating: 2300 },
      { id: "t2", rating: 2200 },
    ],
    gameHistory: [[{ white: "t1", black: "t2", result: 1 }]],
  };

  it("points column uses the injected score, NOT the per-round accumulation", () => {
    // Match points diverge from the 1/0.5/0 engine history: t1 won the match
    // (history result 1) but carries 2 match points in the standings.
    const scores = new Map([
      ["t1", 2],
      ["t2", 0],
    ]);
    const parsed = parse(teamPairingInputToTrf(input, 2, scores))!;
    const byNum = new Map(parsed.players.map((p) => [p.pairingNumber, p]));
    expect(byNum.get(1)!.points).toBe(2); // injected, not 1
    expect(byNum.get(2)!.points).toBe(0);
    // per-round result codes still come from the game history
    expect(byNum.get(1)!.results[0]).toEqual({ round: 1, opponentId: 2, color: "w", result: "1" });
  });

  it("team missing from the score map defaults to 0 points", () => {
    const parsed = parse(teamPairingInputToTrf(input, 2, new Map([["t1", 2]])))!;
    const t2 = parsed.players.find((p) => p.pairingNumber === 2)!;
    expect(t2.points).toBe(0);
  });
});

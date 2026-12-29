/**
 * Arbiter's view of the Baku acceleration (FIDE C.04.7 "FIDE-approved
 * Accelerated Systems", in force from 1 February 2026,
 * https://handbook.fide.com/chapter/C0407202602):
 *
 * - Art. 1.2: GA = "the first half of the participants, rounded up to the
 *   nearest even number";
 * - Art. 1.3.2: "The last GA-participant shall be the same participant as in
 *   the previous round" (late entries); Note 2: GA may become odd;
 * - Art. 1.4.1: accelerated rounds = the first half (rounded up) of the event;
 * - Art. 1.4.2 / 1.4.3: virtual points = a win (1) before the first half of
 *   the accelerated rounds, halved for the rest; Example 1: nine rounds →
 *   1 point in rounds 1–3, ½ in rounds 4–5.
 *
 * Expected values are worked out by hand from these articles.
 */
import { describe, it, expect } from "vitest";
import {
  bakuAcceleratedRounds,
  bakuFullPointRounds,
  bakuGroupAEnd,
  bakuGroupASize,
  bakuVirtualPoints,
} from "../acceleration";
import { pairingInputToTrf } from "../trf-writer";
import type { PairingPlayer, PastGame } from "../types";

describe("accelerated rounds (Art. 1.4.1) and full-point rounds (Art. 1.4.2)", () => {
  it.each([
    // [total rounds, accelerated, with 1 virtual point]
    [9, 5, 3], // Example 1 of Art. 1.4.4
    [7, 4, 2],
    [5, 3, 2],
    [11, 6, 3],
    [6, 3, 2],
    [4, 2, 1],
    [1, 1, 1],
    [0, 0, 0],
  ])("%i rounds → %i accelerated, %i of them with a full point", (r, accel, full) => {
    expect(bakuAcceleratedRounds(r)).toBe(accel);
    expect(bakuFullPointRounds(r)).toBe(full);
  });

  it("nine rounds: 1, 1, 1, ½, ½, then nothing (Example 1)", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((round) => bakuVirtualPoints(9, round))).toEqual([
      1, 1, 1, 0.5, 0.5, 0, 0, 0, 0,
    ]);
  });

  it("seven rounds: 1, 1, ½, ½, then nothing", () => {
    expect([1, 2, 3, 4, 5].map((round) => bakuVirtualPoints(7, round))).toEqual([1, 1, 0.5, 0.5, 0]);
  });
});

describe("size of GA (Art. 1.2): half the field, rounded up to an even number", () => {
  it.each([
    [10, 6], // 5 → 6
    [9, 6], // 4.5 → 6
    [8, 4],
    [7, 4], // 3.5 → 4
    [20, 10],
    [21, 12], // 10.5 → 12
    [22, 12], // 11 → 12
    [3, 2],
    [2, 0], // GA would hold everybody: no acceleration
    [1, 0],
    [0, 0],
  ])("%i participants → GA of %i", (n, size) => {
    expect(bakuGroupASize(n)).toBe(size);
  });
});

const players = (ids: string[], withdrawn: string[] = []): Pick<PairingPlayer, "id" | "withdrawn">[] =>
  ids.map((id) => ({ id, ...(withdrawn.includes(id) ? { withdrawn: true } : {}) }));

/** Round 1 with every id in `ids` seated (paired in order, odd one a bye). */
function roundOne(ids: string[]): PastGame[] {
  const games: PastGame[] = [];
  for (let i = 0; i < ids.length; i += 2) {
    games.push({ white: ids[i], black: ids[i + 1] ?? "", result: 1 });
  }
  return games;
}

describe("GA fixed by the participants of round 1 (Art. 1.2 / 1.3)", () => {
  const ten = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

  it("round 1 of 10: GA = pairing numbers 1–6", () => {
    expect(bakuGroupAEnd(players(ten), [])).toBe(6);
  });

  it("round 1: a player withdrawn before the start is no participant (9 left → GA of 6 ends at #7)", () => {
    expect(bakuGroupAEnd(players(ten, ["d"]), [])).toBe(7);
  });

  it("round 1: a player with a requested bye IS a participant (given as round-one participant)", () => {
    // "d" is marked absent in the TRF for round 1, but still registered.
    expect(bakuGroupAEnd(players(ten, ["d"]), [], new Set(ten))).toBe(6);
  });

  it("round 2: GA comes from the round-1 rows, a later withdrawal changes nothing", () => {
    expect(bakuGroupAEnd(players(ten, ["b"]), [roundOne(ten)])).toBe(6);
  });

  it("a late entrant placed above the last GA participant joins GA (GA becomes odd, Note 2)", () => {
    // "x" entered after round 1 and is ranked 3rd: the last GA participant
    // ("f") is now pairing number 7 → GA = #1–7 (7 players).
    const order = ["a", "b", "x", "c", "d", "e", "f", "g", "h", "i", "j"];
    expect(bakuGroupAEnd(players(order), [roundOne(ten)])).toBe(7);
  });

  it("a late entrant placed below the last GA participant stays in GB", () => {
    const order = ["a", "b", "c", "d", "e", "f", "g", "x", "h", "i", "j"];
    expect(bakuGroupAEnd(players(order), [roundOne(ten)])).toBe(6);
  });
});

describe("the engine TRF carries the C.04.7 values for every round (code 250)", () => {
  const field = (n: number): PairingPlayer[] =>
    Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, rating: 2400 - i * 10 }));

  it("12 players, 9 rounds: players 1–6 get 1.0 in rounds 1–3 and 0.5 in rounds 4–5", () => {
    const trf = pairingInputToTrf(
      { players: field(12), gameHistory: [], controls: { accelerationType: "BAKU", totalRounds: 9 } },
      1,
    );
    expect(trf).toMatch(/^250\s+0\.0\s+1\.0\s+1\s+3\s+1\s+6$/m);
    expect(trf).toMatch(/^250\s+0\.0\s+0\.5\s+4\s+5\s+1\s+6$/m);
  });

  it("round 4 of a running event still writes rounds 1–3 (the engine needs the pairing scores of the rounds already paired)", () => {
    const ps = field(12);
    const round = (): PastGame[] =>
      Array.from({ length: 6 }, (_, i) => ({ white: ps[i].id, black: ps[i + 6].id, result: 0.5 }));
    const trf = pairingInputToTrf(
      {
        players: ps,
        gameHistory: [round(), round(), round()],
        controls: { accelerationType: "BAKU", totalRounds: 9 },
      },
      4,
    );
    expect(trf).toMatch(/^250\s+0\.0\s+1\.0\s+1\s+3\s+1\s+6$/m);
    expect(trf).toMatch(/^250\s+0\.0\s+0\.5\s+4\s+5\s+1\s+6$/m);
  });

  it("2 players: GA would hold everybody → no 250 line", () => {
    const trf = pairingInputToTrf(
      { players: field(2), gameHistory: [], controls: { accelerationType: "BAKU", totalRounds: 5 } },
      1,
    );
    expect(trf).not.toMatch(/^250/m);
  });
});

/**
 * Arbiter's view of the engine's answer: the `-p` file both bbpPairings and
 * JaVaFo write ("<boards>\n<white> <black>\n…", 0 = bye) turned into boards
 * and byes. The round an arbiter publishes must seat every active player
 * exactly once, never seat a withdrawn player and never invent a full-point
 * bye for an unpairable round.
 */
import { describe, it, expect } from "vitest";
import { collectWithdrawnPairingNumbers, parsePairingOutput } from "../output-parser";
import { buildReverseIdMap } from "../trf-writer";
import type { PairingPlayer } from "../types";

function field(n: number, withdrawn: number[] = []): PairingPlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    rating: 2000 - i,
    ...(withdrawn.includes(i + 1) ? { withdrawn: true } : {}),
  }));
}

function parseFor(output: string, ps: PairingPlayer[]) {
  return parsePairingOutput(
    output,
    buildReverseIdMap(ps),
    ps.length,
    collectWithdrawnPairingNumbers(ps),
  );
}

/** Every active player seated exactly once; no withdrawn player seated. */
function expectSeatedOnce(ps: PairingPlayer[], out: ReturnType<typeof parseFor>) {
  const seated = [
    ...out.pairings.flatMap((p) => [p.white, p.black]),
    ...out.byes.map((b) => b.player),
  ];
  expect(new Set(seated).size).toBe(seated.length);
  const active = ps.filter((p) => !p.withdrawn).map((p) => p.id).sort();
  expect([...seated].sort()).toEqual(active);
}

describe("parsePairingOutput — normal rounds", () => {
  it("2 players: one board, nobody has a bye", () => {
    const ps = field(2);
    const out = parseFor("1\n1 2\n", ps);
    expect(out).toEqual({ pairings: [{ white: "p1", black: "p2" }], byes: [] });
  });

  it("keeps the engine's colour: '4 1' puts player 4 on white", () => {
    const ps = field(4);
    const out = parseFor("2\n4 1\n2 3\n", ps);
    expect(out.pairings).toEqual([
      { white: "p4", black: "p1" },
      { white: "p2", black: "p3" },
    ]);
  });

  it("keeps the engine's board order", () => {
    const ps = field(6);
    const out = parseFor("3\n5 2\n1 6\n3 4\n", ps);
    expect(out.pairings.map((p) => p.white)).toEqual(["p5", "p1", "p3"]);
  });

  it("odd field of 5: two boards and exactly one bye (the one the engine chose)", () => {
    const ps = field(5);
    const out = parseFor("3\n1 3\n2 4\n5 0\n", ps);
    expect(out.byes).toEqual([{ player: "p5" }]);
    expectSeatedOnce(ps, out);
  });

  it("the bye goes to the player the engine named, not the lowest-ranked one", () => {
    const ps = field(5);
    const out = parseFor("3\n1 5\n4 2\n3 0\n", ps);
    expect(out.byes).toEqual([{ player: "p3" }]);
  });

  it("3 players (smallest odd field): one board + one bye", () => {
    const ps = field(3);
    const out = parseFor("2\n2 1\n3 0\n", ps);
    expect(out.pairings).toEqual([{ white: "p2", black: "p1" }]);
    expect(out.byes).toEqual([{ player: "p3" }]);
  });

  it("1 player alone: no boards, a bye for that player", () => {
    const ps = field(1);
    const out = parseFor("1\n1 0\n", ps);
    expect(out).toEqual({ pairings: [], byes: [{ player: "p1" }] });
  });

  it("a 500-player round seats all 500 exactly once", () => {
    const ps = field(500);
    const lines = ["250"];
    for (let i = 1; i <= 250; i++) lines.push(`${i} ${i + 250}`);
    const out = parseFor(lines.join("\n"), ps);
    expect(out.pairings).toHaveLength(250);
    expect(out.byes).toHaveLength(0);
    expectSeatedOnce(ps, out);
  });

  it("output without trailing newline parses the same", () => {
    const ps = field(4);
    expect(parseFor("2\n1 3\n2 4", ps)).toEqual(parseFor("2\n1 3\n2 4\n", ps));
  });

  it("tab separated columns are accepted", () => {
    const ps = field(2);
    expect(parseFor("1\n2\t1\n", ps).pairings).toEqual([{ white: "p2", black: "p1" }]);
  });
});

describe("parsePairingOutput — withdrawn players and requested byes", () => {
  it("a withdrawn player is not given a bye just because the engine did not list him", () => {
    const ps = field(5, [3]);
    const out = parseFor("2\n1 2\n4 5\n", ps);
    expect(out.byes).toEqual([]);
    expectSeatedOnce(ps, out);
  });

  it("two withdrawn players in a field of 7: 5 active → 2 boards + one bye", () => {
    const ps = field(7, [2, 6]);
    const out = parseFor("3\n1 3\n4 5\n7 0\n", ps);
    expect(out.byes).toEqual([{ player: "p7" }]);
    expectSeatedOnce(ps, out);
  });

  it("requested-bye players (passed to the engine as absent) are not re-seated", () => {
    // p1 and p2 announced a bye for this round → they are marked like withdrawn.
    const ps = field(6, [1, 2]);
    const out = parseFor("2\n3 4\n5 6\n", ps);
    expect(out.pairings).toHaveLength(2);
    expect(out.byes).toEqual([]);
    expectSeatedOnce(ps, out);
  });

  it("all players withdrawn: an empty engine answer is no error and seats nobody", () => {
    const ps = field(4, [1, 2, 3, 4]);
    const out = parseFor("0\n", ps);
    expect(out).toEqual({ pairings: [], byes: [] });
  });

  it("only one active player left: the zero-board answer gives that player the bye", () => {
    const ps = field(4, [1, 2, 4]);
    const out = parseFor("0\n", ps);
    expect(out).toEqual({ pairings: [], byes: [{ player: "p3" }] });
  });
});

describe("parsePairingOutput — unpairable rounds must not be published as byes", () => {
  it("zero boards with 2 active players (they already met) → error, not two full-point byes", () => {
    const ps = field(2);
    expect(() => parseFor("0\n", ps)).toThrow(/Pairing impossible/);
  });

  it("zero boards with 3 of 5 active (two withdrawn) → error naming 3 active players", () => {
    const ps = field(5, [1, 5]);
    expect(() => parseFor("0\n", ps)).toThrow(/3 active players/);
  });

  it("the error message tells the arbiter to intervene", () => {
    expect(() => parseFor("0\n", field(4))).toThrow(/arbiter intervention/);
  });

  it("a board-count line only with garbage lines is still treated as zero boards", () => {
    expect(() => parseFor("0\nnonsense\n", field(4))).toThrow(/Pairing impossible/);
  });

  it("completely empty file → parse error (engine crashed before writing)", () => {
    expect(() => parseFor("", field(4))).toThrow(/empty output/);
  });

  // C.04.1 Art. 3: an odd field leaves ONE participant unpaired; TRF16 `U`
  // "At most once for round". More than one active player without an
  // opponent is an incomplete engine answer → engine failure (ENGINE_FAILED
  // block), never several full-point byes.
  it("an answer listing fewer boards than its header declares is refused, not filled with byes", () => {
    // 6 active, "3" boards declared, 2 listed → p5 and p6 unlisted.
    expect(() => parseFor("3\n1 3\n2 4\n", field(6))).toThrow(
      /leaves 2 players without an opponent/,
    );
  });

  it("odd field of 7, two boards listed and no bye line → 3 unlisted → refused", () => {
    expect(() => parseFor("3\n1 4\n2 5\n", field(7))).toThrow(/at most one pairing-allocated bye/);
  });

  it("an explicit bye line plus an unlisted active player → two byes → refused", () => {
    expect(() => parseFor("2\n1 2\n3 0\n", field(4))).toThrow(/Pairing incomplete/);
  });

  it("odd field, engine omitted only its bye line: the one unlisted player gets the bye", () => {
    const ps = field(5);
    const out = parseFor("3\n1 3\n2 4\n", ps);
    expect(out.byes).toEqual([{ player: "p5" }]);
    expectSeatedOnce(ps, out);
  });

  it("unlisted withdrawn / requested-bye players do not count towards the limit", () => {
    // 7 players, p2 + p6 absent (withdrawn or requested bye): 5 active, p7 unlisted.
    const ps = field(7, [2, 6]);
    const out = parseFor("2\n1 3\n4 5\n", ps);
    expect(out.byes).toEqual([{ player: "p7" }]);
    expectSeatedOnce(ps, out);
  });
});

describe("collectWithdrawnPairingNumbers", () => {
  it("the numbers follow the starting list positions, 1-based", () => {
    expect([...collectWithdrawnPairingNumbers(field(10, [1, 10]))]).toEqual([1, 10]);
  });

  it("a player with withdrawn: undefined counts as active", () => {
    expect(collectWithdrawnPairingNumbers([{ id: "a", rating: 1 }]).size).toBe(0);
  });

  it("the withdrawn numbers and the reverse map point at the same players", () => {
    const ps = field(6, [2, 5]);
    const rev = buildReverseIdMap(ps);
    const ids = [...collectWithdrawnPairingNumbers(ps)].map((n) => rev.get(n));
    expect(ids).toEqual(["p2", "p5"]);
  });
});

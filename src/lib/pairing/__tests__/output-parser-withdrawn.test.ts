import { describe, it, expect } from "vitest";
import { parsePairingOutput } from "../output-parser";

/**
 * Regression tests for the deactivated-player bye-stub bug.
 *
 * The TRF emits "Z" for withdrawn players so bbpPairings/JaVaFo skip them.
 * Engines correctly omit those players from the pairing output, but the
 * parser's auto-bye fallback ("any player not in a pairing line gets a bye")
 * used to attribute a BYE to every withdrawn player. Those bye-stubs then got
 * persisted as full-point Pairing rows, surfacing on the pairings page and
 * (before the standings patch) crediting the player as if they had a bye.
 *
 * The fix: callers pass the set of withdrawn pairing numbers so the parser
 * skips them in the fallback loop.
 */
describe("parsePairingOutput — withdrawn players", () => {
  const reverseIdMap = new Map<number, string>([
    [1, "p1"],
    [2, "p2"],
    [3, "p3"],
    [4, "p4"],
    [5, "p5"],
  ]);

  it("does NOT create a bye-stub for withdrawn players in round 1 (Alex's tournament)", () => {
    // Mirrors Test_kampflose_Punkte_16_05__backup.json:
    // 5 players, p3 and p5 deactivated. bbpPairings emits only the
    // active-player pairings: p1 vs p2, p4 with bye. Without the fix,
    // p3 and p5 get auto-byed by the fallback.
    const output = "2\n1 2\n4 0\n";
    const result = parsePairingOutput(output, reverseIdMap, 5, new Set([3, 5]));

    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p4" }]);
  });

  it("still byes the one legitimately unpaired active player when withdrawn set is provided", () => {
    // p3 is active but the engine did not list the bye line (edge case);
    // p4 and p5 are withdrawn. p3 gets the bye, p4 / p5 do not.
    const output = "1\n1 2\n";
    const result = parsePairingOutput(output, reverseIdMap, 5, new Set([4, 5]));

    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("two active players unlisted besides a withdrawn one → refused (C.04.1: one bye at most)", () => {
    const output = "1\n1 2\n";
    expect(() => parsePairingOutput(output, reverseIdMap, 5, new Set([5]))).toThrow(
      /Pairing incomplete: the engine's answer leaves 2 players without an opponent/,
    );
  });

  it("no withdrawn set → every unlisted player counts; three unlisted → refused", () => {
    const output = "1\n1 2\n";
    expect(() => parsePairingOutput(output, reverseIdMap, 5)).toThrow(/leaves 3 players/);
  });

  it("empty withdrawn set behaves like no set", () => {
    const output = "1\n1 2\n";
    expect(() => parsePairingOutput(output, reverseIdMap, 4, new Set())).toThrow(/leaves 2 players/);
    const three = parsePairingOutput(output, reverseIdMap, 3, new Set());
    expect(three.byes).toEqual([{ player: "p3" }]);
  });

  it("all withdrawn-except-two: no byes emitted", () => {
    // 5 players, only p1 and p2 active; p3, p4, p5 withdrawn.
    // bbpPairings pairs the two and emits nothing else.
    const output = "1\n1 2\n";
    const result = parsePairingOutput(output, reverseIdMap, 5, new Set([3, 4, 5]));

    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([]);
  });

  it("odd active count: exactly one bye (the real one), withdrawn skipped", () => {
    // 5 players, p4 and p5 withdrawn → 3 active → 1 game + 1 bye for the
    // odd-one-out among the active set. p4 and p5 must not appear.
    const output = "2\n1 2\n3 0\n";
    const result = parsePairingOutput(output, reverseIdMap, 5, new Set([4, 5]));

    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("withdrawn player explicitly listed in output (0-pair) is still recorded as a bye", () => {
    // Defensive: if an engine ever emits "<n> 0" for a withdrawn player,
    // we honor that explicit instruction. The withdrawn set only controls
    // the auto-bye fallback, not explicit output lines.
    const output = "2\n1 2\n3 0\n";
    const result = parsePairingOutput(output, reverseIdMap, 5, new Set([3, 4, 5]));

    expect(result.pairings).toEqual([{ white: "p1", black: "p2" }]);
    // p3 was explicitly listed → kept; p4, p5 were silent → skipped.
    expect(result.byes).toEqual([{ player: "p3" }]);
  });

  it("withdrawn pairing number with no reverseIdMap entry is a no-op", () => {
    const output = "1\n1 2\n";
    const result = parsePairingOutput(output, reverseIdMap, 3, new Set([99]));

    // 99 is in the withdrawn set but irrelevant since it's outside playerCount;
    // p3 is the only unlisted player → the round's one bye.
    expect(result.byes).toEqual([{ player: "p3" }]);
  });
});

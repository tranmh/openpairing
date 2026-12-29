/**
 * Small edges for rematch-check.ts not covered by rematch-check.test.ts:
 * duplicate rows for the same round, self-referential deserialization guards.
 */
import { describe, it, expect } from "vitest";
import {
  buildOpponentHistory,
  findRematches,
  deserializeOpponentHistory,
} from "../rematch-check";

describe("buildOpponentHistory — duplicate handling", () => {
  it("records a round only once even if the same pairing row repeats", () => {
    const history = buildOpponentHistory([
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b" },
          { whitePlayerId: "a", blackPlayerId: "b" }, // duplicate row
        ],
      },
    ]);
    expect(history.get("a")?.get("b")).toEqual([2]);
  });

  it("sorts round numbers ascending regardless of input order", () => {
    const history = buildOpponentHistory([
      { roundNumber: 7, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "b", blackPlayerId: "a" }] },
    ]);
    expect(history.get("a")?.get("b")).toEqual([2, 7]);
  });
});

describe("deserializeOpponentHistory — defensive input", () => {
  it("tolerates null/undefined input and yields an empty history", () => {
    const fromNull = deserializeOpponentHistory(
      null as unknown as Record<string, Record<string, number[]>>
    );
    expect(fromNull.size).toBe(0);
    expect(findRematches([{ whitePlayerId: "a", blackPlayerId: "b" }], fromNull)).toEqual([]);
  });
});

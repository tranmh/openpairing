import { describe, it, expect } from "vitest";
import {
  buildOpponentHistory,
  findRematches,
  serializeOpponentHistory,
  deserializeOpponentHistory,
} from "../rematch-check";

describe("buildOpponentHistory", () => {
  it("returns an empty history when there are no rounds", () => {
    const history = buildOpponentHistory([]);
    expect(history.size).toBe(0);
  });

  it("records both players as opponents for a real game, color-agnostic", () => {
    const history = buildOpponentHistory([
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
    ]);
    expect(history.get("a")?.get("b")).toEqual([1]);
    expect(history.get("b")?.get("a")).toEqual([1]);
  });

  it("ignores bye rows (no black player)", () => {
    const history = buildOpponentHistory([
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: null }] },
    ]);
    expect(history.size).toBe(0);
  });

  it("ignores empty-string black ids (TRF-style byes)", () => {
    const history = buildOpponentHistory([
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "" }] },
    ]);
    expect(history.size).toBe(0);
  });

  it("accumulates multiple meetings across rounds", () => {
    const history = buildOpponentHistory([
      { roundNumber: 2, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
      { roundNumber: 5, pairings: [{ whitePlayerId: "b", blackPlayerId: "a" }] },
    ]);
    expect(history.get("a")?.get("b")).toEqual([2, 5]);
    expect(history.get("b")?.get("a")).toEqual([2, 5]);
  });
});

describe("findRematches", () => {
  const history = buildOpponentHistory([
    { roundNumber: 3, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
    { roundNumber: 5, pairings: [{ whitePlayerId: "c", blackPlayerId: "d" }] },
    { roundNumber: 6, pairings: [{ whitePlayerId: "d", blackPlayerId: "c" }] },
  ]);

  it("returns nothing for first-time pairings", () => {
    expect(findRematches([{ whitePlayerId: "a", blackPlayerId: "c" }], history)).toEqual([]);
  });

  it("flags a pairing whose players already met, with the round number", () => {
    const out = findRematches([{ whitePlayerId: "a", blackPlayerId: "b" }], history);
    expect(out).toEqual([{ whiteId: "a", blackId: "b", rounds: [3] }]);
  });

  it("detects a rematch even when colors are reversed vs the prior meeting", () => {
    const out = findRematches([{ whitePlayerId: "b", blackPlayerId: "a" }], history);
    expect(out).toEqual([{ whiteId: "b", blackId: "a", rounds: [3] }]);
  });

  it("lists every prior round two players met", () => {
    const out = findRematches([{ whitePlayerId: "c", blackPlayerId: "d" }], history);
    expect(out).toEqual([{ whiteId: "c", blackId: "d", rounds: [5, 6] }]);
  });

  it("ignores bye rows", () => {
    expect(findRematches([{ whitePlayerId: "a", blackPlayerId: null }], history)).toEqual([]);
  });

  it("returns one entry per rematched pairing", () => {
    const out = findRematches(
      [
        { whitePlayerId: "a", blackPlayerId: "b" },
        { whitePlayerId: "c", blackPlayerId: "d" },
        { whitePlayerId: "a", blackPlayerId: null },
      ],
      history,
    );
    expect(out).toHaveLength(2);
  });
});

describe("serialize / deserialize round-trip", () => {
  it("preserves the opponent history through JSON", () => {
    const history = buildOpponentHistory([
      { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
      { roundNumber: 4, pairings: [{ whitePlayerId: "a", blackPlayerId: "b" }] },
    ]);
    const json = JSON.parse(JSON.stringify(serializeOpponentHistory(history)));
    const restored = deserializeOpponentHistory(json);
    expect(restored.get("a")?.get("b")).toEqual([1, 4]);
    expect(findRematches([{ whitePlayerId: "b", blackPlayerId: "a" }], restored)).toEqual([
      { whiteId: "b", blackId: "a", rounds: [1, 4] },
    ]);
  });
});

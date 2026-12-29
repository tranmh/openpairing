/**
 * Board-order display scores for unplayed/forfeit results.
 *
 * cumulativeDisplayScores derives black's points as `1 - whitePoints`,
 * which assumes every decided result is zero-sum. DOUBLE_FORFEIT is not:
 * both players score 0 (see gameResultToBlackScore in converter.ts and
 * PastGame.blackScore in types.ts — the non-zero-sum handling exists
 * everywhere else in this directory). Here black is credited a full point
 * for a double forfeit, which can seat that player's next pairing on a
 * better (lower) board than earned → RISK-006 in docs/qa/test-audit.md.
 * Board order is a rule-2 (risky) surface, so this is documented as a
 * failing test instead of being fixed in place.
 */
import { describe, it, expect } from "vitest";
import { cumulativeDisplayScores } from "../board-order";

describe("cumulativeDisplayScores — forfeit results", () => {
  it("credits a forfeit win to white like a played win", () => {
    const scores = cumulativeDisplayScores([
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN_FORFEIT" },
        ],
      },
    ]);
    expect(scores.get("a")).toBe(1);
    expect(scores.get("b")).toBe(0);
  });

  it("credits a forfeit win to black like a played win", () => {
    const scores = cumulativeDisplayScores([
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: "b", result: "BLACK_WIN_FORFEIT" },
        ],
      },
    ]);
    expect(scores.get("a")).toBe(0);
    expect(scores.get("b")).toBe(1);
  });

  it("credits nothing for a zero-point bye", () => {
    const scores = cumulativeDisplayScores([
      {
        pairings: [
          { whitePlayerId: "a", blackPlayerId: null, result: "ZERO_POINT_BYE" },
        ],
      },
    ]);
    expect(scores.get("a")).toBe(0);
  });

  it("DRAW_FORFEIT credits ½ to each player (half point, game unplayed)", () => {
    const scores = cumulativeDisplayScores([
      {
        pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "DRAW_FORFEIT" }],
      },
    ]);
    expect(scores.get("a")).toBe(0.5);
    expect(scores.get("b")).toBe(0.5);
  });

  it(
    "RISK-006: DOUBLE_FORFEIT credits NEITHER player",
    () => {
      const scores = cumulativeDisplayScores([
        {
          pairings: [
            { whitePlayerId: "a", blackPlayerId: "b", result: "DOUBLE_FORFEIT" },
          ],
        },
      ]);
      expect(scores.get("a")).toBe(0);
      // Standings award 0/0 for a double forfeit (gameResultToScore +
      // gameResultToBlackScore); display seating must agree or a
      // double-forfeiting player is seated a full point too high.
      expect(scores.get("b")).toBe(0);
    }
  );
});

import { describe, expect, test } from "vitest";
import { checkPendingRoundsAbove } from "../pending-rounds-above";

/**
 * Review F6 (decision 2): lowering `rounds` below a PENDING round that holds
 * rows is refused, naming the highest such round and what it holds; empty
 * placeholders above the new count are to be deleted.
 */
describe("checkPendingRoundsAbove", () => {
  const round = (roundNumber: number, exclusions = 0, otherRows = 0) => ({ id: `r${roundNumber}`, roundNumber, exclusions, otherRows });

  test("the highest PENDING round that holds rows names the block", () => {
    expect(checkPendingRoundsAbove(5, [round(6, 2), round(7, 1, 3), round(8)])).toEqual({
      block: {
        code: "ROUNDS_BELOW_PENDING_ROUND",
        error: { ns: "tournamentApi", key: "cannotShrinkRoundsBelowPendingRound" },
        params: { rounds: 5, round: 7, exclusions: 1, otherRows: 3 },
      },
    });
  });

  test("only empty placeholders above: their ids, to delete", () => {
    expect(checkPendingRoundsAbove(5, [round(6), round(7)])).toEqual({ deleteIds: ["r6", "r7"] });
    expect(checkPendingRoundsAbove(5, [])).toEqual({ deleteIds: [] });
  });
});

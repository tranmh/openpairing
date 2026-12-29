import { describe, expect, test } from "vitest";
import {
  additionResult,
  PAIRING_EDIT_STRUCTURAL_CODES,
  pairingEditStructuralError,
  resetsByeResult,
  type PairingMutation,
} from "../manual-edit";

/** Round rows: A–B on board 1, C alone (bye) on board 2. */
const ROWS = [
  { id: "r1", whitePlayerId: "A", blackPlayerId: "B" },
  { id: "r2", whitePlayerId: "C", blackPlayerId: null },
];

const edit = (m: Partial<PairingMutation>): PairingMutation => ({ updates: [], deletions: [], additions: [], ...m });

describe("pairingEditStructuralError", () => {
  test.each<[string, PairingMutation, boolean, ReturnType<typeof pairingEditStructuralError>]>([
    ["an empty edit", edit({}), false, null],
    ["a deletion of a row of the round", edit({ deletions: ["r1"] }), false, null],
    ["a deletion of a row of another round", edit({ deletions: ["x"] }), false, { code: "pairingNotInRound", params: { pairingId: "x" } }],
    [
      "an update of a row of another round",
      edit({ updates: [{ pairingId: "y", whitePlayerId: "A", blackPlayerId: "B" }] }),
      false,
      { code: "pairingNotInRound", params: { pairingId: "y" } },
    ],
    [
      "deletions are checked before updates",
      edit({ deletions: ["x"], updates: [{ pairingId: "y", whitePlayerId: "A", blackPlayerId: "B" }] }),
      false,
      { code: "pairingNotInRound", params: { pairingId: "x" } },
    ],
    [
      "an addition seating a player of an unchanged row",
      edit({ additions: [{ whitePlayerId: "C", blackPlayerId: "D" }] }),
      false,
      { code: "duplicatePlayerInRound" },
    ],
    [
      "an update seating the same player twice",
      edit({ updates: [{ pairingId: "r1", whitePlayerId: "A", blackPlayerId: "A" }] }),
      false,
      { code: "duplicatePlayerInRound" },
    ],
    [
      "a player freed by a deletion seated again",
      edit({ deletions: ["r2"], additions: [{ whitePlayerId: "C", blackPlayerId: "D" }] }),
      false,
      null,
    ],
    [
      "a player freed by an update seated again",
      edit({
        updates: [{ pairingId: "r1", whitePlayerId: "A", blackPlayerId: "D" }],
        additions: [{ whitePlayerId: "B", blackPlayerId: null }],
      }),
      false,
      null,
    ],
    [
      "knockout: a second game between the same players",
      edit({ additions: [{ whitePlayerId: "B", blackPlayerId: "A" }] }),
      true,
      null,
    ],
    [
      "knockout: a row of another round is still refused",
      edit({ deletions: ["x"] }),
      true,
      { code: "pairingNotInRound", params: { pairingId: "x" } },
    ],
  ])("%s", (_name, mutation, knockout, expected) => {
    expect(pairingEditStructuralError(ROWS, mutation, knockout)).toEqual(expected);
  });

  test("knockout defaults to false", () => {
    expect(pairingEditStructuralError(ROWS, edit({ additions: [{ whitePlayerId: "B", blackPlayerId: "A" }] }))).toEqual({
      code: "duplicatePlayerInRound",
    });
  });

  test("the key list names every code", () => {
    expect([...PAIRING_EDIT_STRUCTURAL_CODES].sort()).toEqual(["duplicatePlayerInRound", "pairingNotInRound"]);
  });
});

describe("resetsByeResult (an update of a row of the round)", () => {
  test.each([
    // A bye row (placeholder of a round made by hand) gets a black player: reset.
    ["BYE", "B", true],
    ["HALF_POINT_BYE", "B", true],
    ["ZERO_POINT_BYE", "B", true],
    // Still a player alone: the bye stays.
    ["BYE", null, false],
    ["HALF_POINT_BYE", null, false],
    // Nothing to reset.
    ["NOT_PLAYED", "B", false],
    ["NOT_PLAYED", null, false],
    // An entered result is kept (the locked-games rule refuses re-pairing it).
    ["WHITE_WIN", "B", false],
    ["DRAW", "B", false],
    ["BLACK_WIN_FORFEIT", "B", false],
    ["DOUBLE_FORFEIT", null, false],
  ] as const)("%s, black %s → %s", (prev, black, reset) => {
    expect(resetsByeResult(prev, black)).toBe(reset);
  });
});

describe("additionResult (a row added by the editor)", () => {
  test.each([
    ["B", "NOT_PLAYED"],
    [null, "BYE"],
  ] as const)("black %s → %s", (black, result) => {
    expect(additionResult(black)).toBe(result);
  });
});

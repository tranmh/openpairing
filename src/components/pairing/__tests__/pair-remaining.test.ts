import { describe, it, test, expect } from "vitest";
import {
  computePairingDiff,
  countUnpairedPlayers,
  canPairRemainingType,
} from "../pairing-editor-logic";

/**
 * "Rest automatisch paaren" in the manual pairing editor: save unsaved edits
 * first (via the normal save path), then POST regenerate { keepPaired: true }.
 */

const pl = (id: string) => ({ id, name: id });
type Row = {
  id: string;
  boardNumber: number;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string } | null;
  result: string;
};
const row = (id: string, board: number, w: string, b: string | null): Row => ({
  id,
  boardNumber: board,
  whitePlayer: pl(w),
  blackPlayer: b ? pl(b) : null,
  result: b ? "NOT_PLAYED" : "BYE",
});

describe("computePairingDiff", () => {
  const original = [row("r1", 1, "A", null), row("r2", 2, "B", null), row("r3", 3, "C", null)];

  it("no local change → empty diff", () => {
    const diff = computePairingDiff(original, original.map((r) => ({ ...r })));
    expect(diff).toEqual({ updates: [], deletions: [], additions: [] });
  });

  it("pairing two bye rows by hand → one update + one deletion", () => {
    const local = [{ ...original[0], blackPlayer: pl("B"), result: "NOT_PLAYED" }, original[2]];
    expect(computePairingDiff(original, local)).toEqual({
      updates: [
        { pairingId: "r1", whitePlayerId: "A", blackPlayerId: "B", boardNumber: 1 },
        { pairingId: "r3", whitePlayerId: "C", blackPlayerId: null, boardNumber: 2 },
      ],
      deletions: ["r2"],
      additions: [],
    });
  });

  it("new rows (id new-…) become additions", () => {
    const local = [...original, row("new-1", 4, "D", "E")];
    expect(computePairingDiff(original, local).additions).toEqual([
      { whitePlayerId: "D", blackPlayerId: "E", boardNumber: 4 },
    ]);
  });
});

describe("countUnpairedPlayers", () => {
  it("counts players sitting alone on a row", () => {
    expect(countUnpairedPlayers([row("a", 1, "A", "B"), row("b", 2, "C", null), row("c", 3, "D", null)])).toBe(2);
    expect(countUnpairedPlayers([row("a", 1, "A", "B")])).toBe(0);
  });
});

describe("canPairRemainingType", () => {
  test.each([
    ["SWISS", true],
    ["SWISS_TEAM", false],
    ["ROUND_ROBIN", false],
    ["RR_TEAM", false],
    ["WAM", false],
    ["KNOCKOUT", false],
    ["KNOCKOUT_TEAM", false],
  ] as const)("%s → %s", (type, expected) => {
    expect(canPairRemainingType(type)).toBe(expected);
  });
});

// The view side (request, save-first, gates, block, toasts):
// view-behaviour/pairings-view.test.tsx, "pairing editor".

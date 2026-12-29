import { describe, it, expect } from "vitest";
import { assignPlayersToGroups } from "../group-assignment";
import { compareWamGroupNames } from "../group-order";

// ─── Batch 08 audit: RISK-012 — group names overflow the alphabet ─────
//
// assignPlayersToGroups names groups String.fromCharCode(65 + i): A, B, …, Z.
// Beyond 26 groups the ASCII table continues into punctuation — group 27 is
// "[", then "\", "]", "^", "_", "`", then LOWERCASE a, b, … These names are
// persisted to Player.group by the wam-groups route and rendered as
// "Group [" in standings, pairings, and exports.
//
// Reachable with realistic inputs: the route caps nothing but a minimum of 3
// players (in-tournament pools are bounded at ≤500 by design), and
// solveGroupSizes(108, 4) legitimately yields 27 groups of 4. Every player
// count ≥ 105 with default size 4 can exceed 26 groups.
//
// Fixed: beyond 26 groups every group is numbered "1".."N" (`wamGroupLabel`).
// Excel-style AA/AB names were not an option: the WAM group order
// (`compareWamGroupNames`, a collator) sorts "AA" between "A" and "B", and it
// also sorted "[", "\", … and "a" before or between the letters.

function players(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    rating: 2200 - i,
    club: "",
    jokerPoints: 0,
  }));
}

describe("group naming beyond 26 groups (RISK-012)", () => {
  it("108 players at default size 4 (27 groups) are numbered 1..27, in draw order under the WAM group order", () => {
    const groups = assignPlayersToGroups(players(108), 4, "SEQUENTIAL");
    expect(groups).toHaveLength(27);
    const names = groups.map((g) => g.groupName);
    expect(names).toEqual(Array.from({ length: 27 }, (_, i) => String(i + 1)));
    expect([...names].sort(compareWamGroupNames)).toEqual(names);
  });

  it("guard: 26 groups (104 players) stay within A–Z", () => {
    const groups = assignPlayersToGroups(players(104), 4, "SEQUENTIAL");
    expect(groups).toHaveLength(26);
    expect(groups.map((g) => g.groupName).join("")).toBe(
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    );
  });
});

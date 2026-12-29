import { describe, it, expect } from "vitest";
import { wamGroupSizes } from "../group-sizes";

/**
 * Altbach FINDING-31: CONVERT_WAM_GROUPS_UNEVEN read the group sizes from the
 * active players, so a withdrawal after the complete group phase made the
 * conversion claim "players of smaller groups played fewer games".
 */
const group = (g: string, n: number, active = true) =>
  Array.from({ length: n }, (_, i) => ({ id: `${g}${i}`, active, group: g }));

describe("wamGroupSizes", () => {
  it("a player withdrawn after playing still counts in their group", () => {
    const players = [...group("A", 3), { id: "A9", active: false, group: "A" }, ...group("B", 4)];
    expect(wamGroupSizes(players, new Set(["A9"]))).toEqual([4, 4]);
  });

  it("a player withdrawn before playing anything does not count", () => {
    const players = [...group("A", 3), { id: "A9", active: false, group: "A" }, ...group("B", 4)];
    expect(wamGroupSizes(players, new Set())).toEqual([3, 4]);
  });

  it("a late entrant (active, no game yet) makes the group larger", () => {
    expect(wamGroupSizes([...group("A", 5), ...group("B", 4)], new Set())).toEqual([5, 4]);
  });

  it("players without a group are left out", () => {
    expect(wamGroupSizes([{ id: "x", active: true, group: null }, ...group("A", 4)], new Set(["x"]))).toEqual([4]);
  });
});

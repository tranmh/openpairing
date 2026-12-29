import { describe, it, expect, vi } from "vitest";
import { loadWamGroupNames, wamGroupNames } from "../group-names";

/** F-A5: the groups a late entrant or a moved player can join in a WAM. */
describe("wamGroupNames", () => {
  it("distinct, trimmed, non-empty, in natural order", () => {
    expect(wamGroupNames([{ group: "B" }, { group: " A " }, { group: null }, { group: "" }, { group: "A" }, { group: "Group 10" }, { group: "Group 2" }])).toEqual([
      "A",
      "B",
      "Group 2",
      "Group 10",
    ]);
  });

  it("no group at all: none", () => {
    expect(wamGroupNames([{ group: null }])).toEqual([]);
  });
});

describe("loadWamGroupNames", () => {
  it("reads the distinct groups of the tournament's players", async () => {
    const findMany = vi.fn(async () => [{ group: "B" }, { group: "A" }]);
    expect(await loadWamGroupNames("t1", { player: { findMany } } as never)).toEqual(["A", "B"]);
    expect(findMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", group: { not: null } },
      distinct: ["group"],
      select: { group: true },
    });
  });
});

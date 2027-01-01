import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { hrefWithGroup } from "@/lib/wam/group-href";
import { buildGroupSheets } from "../group-sheets";
import { inGroupOnShow, wamGroupView } from "../group-view";

const player = (id: string, group: string | null) => ({ id, name: id.toUpperCase(), rating: 1500, group });

describe("group on show", () => {
  const field = [player("a", "10"), player("b", "2"), player("c", null)];

  it("lists the groups in their order and takes the one in the address", () => {
    expect(wamGroupView(field, "2")).toEqual({ groups: ["2", "10"], selected: "2" });
  });

  it("shows all groups without a choice or for a group that does not exist", () => {
    for (const param of [undefined, "", "99"]) expect(wamGroupView(field, param).selected).toBeNull();
    expect(inGroupOnShow(field, wamGroupView(field, "99"), (p) => p.group)).toHaveLength(3);
    expect(inGroupOnShow(field, wamGroupView(field, "2"), (p) => p.group).map((p) => p.id)).toEqual(["b"]);
  });

  it("keeps the group in links beside what the address already has", () => {
    expect(hrefWithGroup("/t/1/reports?type=crosstable", "2")).toBe("/t/1/reports?type=crosstable&group=2");
    expect(hrefWithGroup("/t/1/pairings", "A & B")).toBe("/t/1/pairings?group=A+%26+B");
    expect(hrefWithGroup("/t/1/pairings", null)).toBe("/t/1/pairings");
  });
});

describe("group sheets", () => {
  const players = [player("a", "1"), player("b", "1"), player("c", "1"), player("x", "2"), player("y", "2")];
  const places = new Map([["a", 1], ["b", 2], ["c", 3], ["x", 1], ["y", 2]]);
  const games = [
    { round: 2, white: "c", black: "a", result: "DRAW" as const },
    { round: 1, white: "a", black: "b", result: "WHITE_WIN" as const },
    { round: 1, white: "c", black: null, result: "BYE" as const },
    { round: 1, white: "x", black: "y", result: "NOT_PLAYED" as const },
    { round: 3, white: "b", black: "c", result: "BLACK_WIN_FORFEIT" as const },
  ];
  const [one, two] = buildGroupSheets(players, games, places);

  it("has white first, the rounds in order and the player who is free", () => {
    expect(one.rounds.map((r) => r.number)).toEqual([1, 2, 3]);
    expect(one.rounds[0].games.map((g) => [g.white, g.black, g.result])).toEqual([["A", "B", "1 : 0"]]);
    expect(one.rounds[0].byes).toEqual(["C"]);
  });

  it("enters every result from both sides", () => {
    expect(one.cells).toEqual([["", "1", "½"], ["0", "", "−"], ["½", "+", ""]]);
  });

  it("gives places only once every game of the group is played", () => {
    expect(one.players.map((p) => p.place)).toEqual([1, 2, 3]);
    expect(two.players.map((p) => p.place)).toEqual([null, null]);
    expect(two.rounds[0].games[0].result).toBeNull();
  });
});

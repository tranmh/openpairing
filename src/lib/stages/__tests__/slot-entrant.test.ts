import { describe, test, expect } from "vitest";
import { slotEntrantId, slotEntrantIds, slotEntrantRef } from "@/lib/stages/slot-entrant";

/** The four shapes no constraint forbids: player, team, neither, both. */
const PLAYER = { playerId: "p1", teamId: null };
const TEAM = { playerId: null, teamId: "t1" };
const EMPTY = { playerId: null, teamId: null };
const BOTH = { playerId: "p2", teamId: "t2" };
const UNDEFINED_IDS = {};

describe("slotEntrantId", () => {
  test.each([
    ["player", PLAYER, "p1", null, "p1"],
    ["team", TEAM, null, "t1", "t1"],
    ["neither", EMPTY, null, null, null],
    ["both", BOTH, "p2", "t2", "p2"],
    ["ids absent", UNDEFINED_IDS, null, null, null],
  ] as const)("%s: individual / team / coalescing", (_label, slot, individual, team, coalesced) => {
    expect(slotEntrantId(slot, "individual")).toBe(individual);
    expect(slotEntrantId(slot, "team")).toBe(team);
    expect(slotEntrantId(slot)).toBe(coalesced);
  });

  test("an empty-string id is kept as it is (only null / undefined become null)", () => {
    expect(slotEntrantId({ playerId: "", teamId: "t1" })).toBe("");
    expect(slotEntrantId({ playerId: "", teamId: "t1" }, "individual")).toBe("");
  });
});

describe("slotEntrantIds", () => {
  const SLOTS = [PLAYER, TEAM, EMPTY, BOTH, { playerId: "", teamId: "" }];

  test("kind-directed, in slot order, missing (and empty-string) ids dropped", () => {
    expect(slotEntrantIds(SLOTS, "individual")).toEqual(["p1", "p2"]);
    expect(slotEntrantIds(SLOTS, "team")).toEqual(["t1", "t2"]);
    expect(slotEntrantIds([], "team")).toEqual([]);
  });
});

describe("slotEntrantRef", () => {
  test.each([
    ["player", PLAYER, { playerId: "p1" }],
    ["team", TEAM, { teamId: "t1" }],
    ["neither", EMPTY, { playerId: null }],
    ["both: the team (unlike the coalescing slotEntrantId)", BOTH, { teamId: "t2" }],
    ["ids absent: playerId undefined", UNDEFINED_IDS, { playerId: undefined }],
    ["an empty team id is falsy: the player", { playerId: "p3", teamId: "" }, { playerId: "p3" }],
  ] as const)("%s", (_label, slot, ref) => {
    expect(slotEntrantRef(slot)).toStrictEqual(ref);
  });
});

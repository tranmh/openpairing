import { describe, expect, it } from "vitest";
import { MAX_PUSH_FOLLOW_TARGETS, validatePushFollowTargets, type PushFollowTarget } from "../follows";

const tournament = {
  playerIds: new Set(Array.from({ length: 30 }, (_, i) => `p${i}`)),
  teamIds: new Set(["team-a", "team-b"]),
};

describe("validatePushFollowTargets", () => {
  it("accepts an empty set (unfollow) and a mixed set", () => {
    expect(validatePushFollowTargets([], tournament)).toBeNull();
    expect(
      validatePushFollowTargets([{ playerId: "p1" }, { teamId: "team-a" }, { tournament: true }], tournament),
    ).toBeNull();
  });

  it("accepts exactly the maximum", () => {
    const targets: PushFollowTarget[] = Array.from({ length: MAX_PUSH_FOLLOW_TARGETS }, (_, i) => ({ playerId: `p${i}` }));
    expect(validatePushFollowTargets(targets, tournament)).toBeNull();
  });

  it("refuses more than 20 targets", () => {
    const targets: PushFollowTarget[] = Array.from({ length: MAX_PUSH_FOLLOW_TARGETS + 1 }, (_, i) => ({ playerId: `p${i}` }));
    expect(MAX_PUSH_FOLLOW_TARGETS).toBe(20);
    expect(validatePushFollowTargets(targets, tournament)).toEqual({ code: "follow.tooMany", params: { max: 20 } });
  });

  it.each<[string, PushFollowTarget[]]>([
    ["player", [{ playerId: "p1" }, { playerId: "p1" }]],
    ["team", [{ teamId: "team-a" }, { teamId: "team-a" }]],
    ["tournament", [{ tournament: true }, { tournament: true }]],
  ])("refuses a duplicate %s", (_, targets) => {
    expect(validatePushFollowTargets(targets, tournament)).toEqual({ code: "follow.duplicate", params: {} });
  });

  it("does not confuse a player and a team with the same id", () => {
    const sameIds = { playerIds: new Set(["x"]), teamIds: new Set(["x"]) };
    expect(validatePushFollowTargets([{ playerId: "x" }, { teamId: "x" }], sameIds)).toBeNull();
  });

  it("refuses a player or team of another tournament", () => {
    expect(validatePushFollowTargets([{ playerId: "foreign" }], tournament)).toEqual({
      code: "follow.unknownPlayer",
      params: {},
    });
    expect(validatePushFollowTargets([{ teamId: "foreign" }], tournament)).toEqual({
      code: "follow.unknownTeam",
      params: {},
    });
  });
});

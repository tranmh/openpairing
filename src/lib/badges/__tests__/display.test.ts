import { describe, it, expect } from "vitest";
import { profileBadgesShown } from "../display";

/**
 * The badges the player page's wall shows: a claimed profile with a real
 * identity key (fide / dsb / nat) only, shipped types only.
 */
const badges = [{ type: "PERFECT_SCORE" as const }, { type: "GIANT_SLAYER" as const }];

describe("profileBadgesShown", () => {
  it("a claimed profile with a real identity: its shipped badges", () => {
    expect(profileBadgesShown({ profileKey: "fide-1", claimed: true }, badges)).toEqual([{ type: "PERFECT_SCORE" }]);
    expect(profileBadgesShown({ profileKey: "dsb-B12-5", claimed: true }, badges)).toHaveLength(1);
    expect(profileBadgesShown({ profileKey: "nat-N9", claimed: true }, badges)).toHaveLength(1);
  });

  it("an email-keyed profile shows nothing, even with rows", () => {
    expect(profileBadgesShown({ profileKey: "email-0123456789ab", claimed: true }, badges)).toEqual([]);
  });

  it("an unclaimed profile shows nothing", () => {
    expect(profileBadgesShown({ profileKey: "fide-1", claimed: false }, badges)).toEqual([]);
  });
});

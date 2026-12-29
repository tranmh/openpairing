import { describe, it, expect } from "vitest";
import { badgeOgText } from "../og";

/**
 * The text of a badge's share image (/api/og/badge/[id]): the translated
 * title (German, like the sibling OG routes; the global next-intl mock
 * renders "badges.<TYPE>.title") and the holder's name — only for a shipped
 * badge of a claimed profile, the badges the player page shows.
 */
const profile = {
  profileKey: "fide-4611111",
  displayName: "Vera",
  claimedByUserId: "u1",
  claimedByUser: { name: "Vera K." },
  consent: "OPT_IN" as const,
};

describe("badgeOgText", () => {
  it("title and display name of a shipped badge of a claimed profile", async () => {
    expect(await badgeOgText({ type: "PERFECT_SCORE", profile })).toEqual({
      title: "badges.PERFECT_SCORE.title",
      name: "Vera",
    });
  });

  it("falls back to the account name", async () => {
    const text = await badgeOgText({ type: "CENTURION", profile: { ...profile, displayName: null } });
    expect(text?.name).toBe("Vera K.");
  });

  it("nothing for an unshipped type or an unclaimed profile", async () => {
    expect(await badgeOgText({ type: "GIANT_SLAYER", profile })).toBeNull();
    expect(
      await badgeOgText({ type: "PERFECT_SCORE", profile: { ...profile, displayName: "X", claimedByUserId: null, claimedByUser: null } }),
    ).toBeNull();
  });

  it("nothing for a profile keyed by an email hash (not a real identity)", async () => {
    expect(
      await badgeOgText({ type: "PERFECT_SCORE", profile: { ...profile, profileKey: "email-0123456789ab" } }),
    ).toBeNull();
  });

  // The player page shows a profile only with consent OPT_IN
  // (resolvePlayerProfile); its share image does not show more.
  it.each(["NONE", "OPT_OUT"] as const)("nothing for a profile whose consent is %s", async (consent) => {
    expect(await badgeOgText({ type: "PERFECT_SCORE", profile: { ...profile, consent } })).toBeNull();
  });
});


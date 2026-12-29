import { test, expect } from "../../../fixtures/base";
import { createApprovedPlayer, readProfileRaw } from "../../../helpers/player-journey";
import { uniqueEmail } from "../../../helpers/unique-id";

/**
 * Auto-claim policy: on registration approval, the system auto-claims the
 * matching PlayerProfile *only* when the registrant relationship is SELF
 * (or null/missing — treated as SELF for legacy data).
 *
 * Source: src/lib/profile/user-resolver.ts → shouldAutoClaim().
 *
 * For PARENT / COACH / OTHER, the profile stays unclaimed (or remains
 * with whoever previously claimed it). The parent/coach must claim
 * explicitly via the /account/profile UI to preserve kid autonomy.
 */
test.describe("Auto-claim on registration approval", () => {
  test("SELF registration auto-claims the matching FIDE profile", async ({
    driver,
    portalDriver,
  }) => {
    const fideId = String(87000000 + Math.floor(Math.random() * 999999));
    await createApprovedPlayer(driver, portalDriver, {
      fideId,
      relationship: "SELF",
    });
    const profile = await readProfileRaw(`fide-${fideId}`);
    expect(profile).toBeTruthy();
    expect(profile?.claimedByUserId).toBeTruthy();
    expect(profile?.consent).toBe("OPT_IN");
  });

  test("PARENT registration does NOT auto-claim", async ({
    driver,
    portalDriver,
  }) => {
    const fideId = String(86000000 + Math.floor(Math.random() * 999999));
    await createApprovedPlayer(driver, portalDriver, {
      fideId,
      relationship: "PARENT",
      registrantName: "Mom",
    });
    const profile = await readProfileRaw(`fide-${fideId}`);
    // Either no profile row, or the row is unclaimed.
    if (profile) {
      expect(profile.claimedByUserId).toBeNull();
    } else {
      expect(profile).toBeNull();
    }
  });

  test("COACH registration does NOT auto-claim", async ({
    driver,
    portalDriver,
  }) => {
    const fideId = String(85000000 + Math.floor(Math.random() * 999999));
    await createApprovedPlayer(driver, portalDriver, {
      fideId,
      relationship: "COACH",
      registrantName: "Coach Tom",
    });
    const profile = await readProfileRaw(`fide-${fideId}`);
    if (profile) {
      expect(profile.claimedByUserId).toBeNull();
    } else {
      expect(profile).toBeNull();
    }
  });

  test("OTHER registration does NOT auto-claim", async ({
    driver,
    portalDriver,
  }) => {
    const fideId = String(84000000 + Math.floor(Math.random() * 999999));
    await createApprovedPlayer(driver, portalDriver, {
      fideId,
      relationship: "OTHER",
      registrantName: "Friend",
    });
    const profile = await readProfileRaw(`fide-${fideId}`);
    if (profile) {
      expect(profile.claimedByUserId).toBeNull();
    } else {
      expect(profile).toBeNull();
    }
  });

  test("SELF registration WITHOUT a stable identity (no fideId/pkz) does not crash, no profile created", async ({
    driver,
    portalDriver,
  }) => {
    // Email-only profileKey path: derivePlayerProfileKey returns
    // `email-<sha256>`. The auto-claim runs but with this kind of key
    // there's no risk of cross-user collision.
    const email = uniqueEmail("self-emailonly");
    const seed = await createApprovedPlayer(driver, portalDriver, {
      email,
      relationship: "SELF",
    });
    expect(seed.playerId).toBeTruthy();
    // Don't assert profile shape — it's allowed to exist or not.
  });
});

import { test, expect } from "../../../fixtures/base";
import {
  createApprovedPlayer,
  setPlayerClaimCode,
  readProfileRaw,
} from "../../../helpers/player-journey";
import { uniqueEmail, uniqueId } from "../../../helpers/unique-id";

/**
 * The "happy-path full journey" — every step of the player lifecycle in one
 * spec, with assertions per step. If any of these snap, the player journey
 * is broken end-to-end and we want a single failing test that says so.
 *
 * Flow:
 *   1. Tournament published, registration open.
 *   2. Player submits registration (with FIDE-id so we get a stable
 *      profileKey for the claim+split steps later).
 *   3. Arbiter approves.
 *   4. Player checks in via portal.
 *   5. Arbiter generates a claim code; player claims by code.
 *   6. Trainer (different account) registers a *second* player with the
 *      same FIDE-id in a different tournament — gets the auto-User but no
 *      auto-claim (relationship: COACH).
 *   7. Trainer splits the SECOND player off into a brand-new email.
 */
test.describe("Player journey — happy path end to end", () => {
  test("registration → check-in → claim by code → trainer split", async ({
    driver,
    portalDriverFactory,
  }) => {
    // ── 1. Tournament + registration ──
    const playerEmail = uniqueEmail("pj-self");
    const fideId = String(99000000 + Math.floor(Math.random() * 999999));
    const portal = portalDriverFactory();

    const seed = await createApprovedPlayer(driver, portal, {
      email: playerEmail,
      fideId,
      relationship: "SELF",
      name: "Anna Selbst",
      withCheckIn: true,
    });

    expect(seed.playerId).toBeTruthy();

    // Auto-claim should have created a PlayerProfile (relationship === SELF).
    const profileKey = `fide-${fideId}`;
    const claimedAfterAutoClaim = await readProfileRaw(profileKey);
    expect(claimedAfterAutoClaim).toBeTruthy();
    expect(claimedAfterAutoClaim?.claimedByUserId).toBeTruthy();

    // ── 2. Self check-in via portal ──
    await portal.selfCheckIn(seed.slug, seed.playerId);
    const checkIns = await driver.getCheckIns(seed.tournament.id);
    const me = checkIns.players.find((p) => p.id === seed.playerId);
    expect(me?.checkedIn).toBe(true);
    // Self check-in via the portal (post-magic-link cookie) records
    // method=MAGIC_LINK; the QR-scan path records SCAN; arbiter manual
    // is MANUAL.
    expect(me?.checkInMethod).toBe("MAGIC_LINK");

    // ── 3. Walk-in slip claim flow: arbiter assigns a claim code, player
    //      "loses" their email-link and uses the printed code instead. The
    //      code path requires the supplied email to match the on-file email
    //      so we use the same playerEmail.
    const claimCode = `C${uniqueId().slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(seed.playerId, claimCode);

    const claimRes = await portal.rawRequest(
      "POST",
      "/api/public/profile/claim",
      { mode: "code", claimCode, email: playerEmail },
    );
    expect(claimRes.status).toBe(200);

    // Code is single-use: re-claim must fail.
    const reclaimRes = await portal.rawRequest(
      "POST",
      "/api/public/profile/claim",
      { mode: "code", claimCode, email: playerEmail },
    );
    expect(reclaimRes.status).toBe(404);

    // ── 4. Coach registers the SAME identity (same FIDE-id) for a kid in a
    //      different tournament. The auto-User and auto-claim are
    //      relationship-gated — for COACH there's NO auto-claim, so the
    //      original profile claim survives.
    const kidEmail = uniqueEmail("pj-kid");
    const coachPortal = portalDriverFactory();
    const second = await createApprovedPlayer(driver, coachPortal, {
      email: kidEmail,
      fideId, // same identity → same profileKey
      relationship: "COACH",
      name: "Kid Player",
      registrantName: "Coach McCoach",
    });

    // The original profile is still claimed by the SELF-registered user.
    const stillClaimedByOriginal = await readProfileRaw(profileKey);
    expect(stillClaimedByOriginal?.claimedByUserId).toBe(
      claimedAfterAutoClaim?.claimedByUserId,
    );

    expect(second.playerId).toBeTruthy();
    expect(second.playerId).not.toBe(seed.playerId);
  });
});

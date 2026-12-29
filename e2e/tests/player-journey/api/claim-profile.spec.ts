import { test, expect } from "../../../fixtures/base";
import {
  createApprovedPlayer,
  setPlayerClaimCode,
  readProfileRaw,
  countUsersWithEmail,
  deleteUserByEmail,
  resetRateLimitsByPrefix,
} from "../../../helpers/player-journey";
import { uniqueEmail, uniqueId } from "../../../helpers/unique-id";

// Per-IP rate limit on the by-code claim is 10 requests / hour. Every e2e
// test uses the same loopback IP, so the bucket fills within a handful
// of tests. Reset before each test to keep them independent.
test.beforeEach(async () => {
  await resetRateLimitsByPrefix("profile-claim-code:");
});

/**
 * Claim-profile contract — both modes:
 *
 *   POST /api/public/profile/claim   { mode: "email", profileKey, fideId? ... }
 *                                  → emails a magic-link (we assert 200 + no leak)
 *   POST /api/public/profile/claim   { mode: "code", claimCode, email }
 *                                  → binds PlayerProfile to the User
 *
 * The endpoint is unauthenticated (anyone holding the printed slip can
 * claim), but the email-on-file check + per-IP rate limit prevent abuse.
 */
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

test.describe("Claim — by-email mode (no info leak)", () => {
  test("unknown profileKey still returns a deterministic response", async ({
    request,
  }) => {
    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "email", profileKey: `fide-${uniqueId()}-x`, fideId: "9999999" },
    });
    // No matching player → 404 is fine. Critically: must NOT 500.
    expect([200, 404]).toContain(res.status());
  });

  test("rejects malformed body with 400", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { not: "valid" },
    });
    expect(res.status()).toBe(400);
  });
});

test.describe("Claim — by-code mode", () => {
  test("valid code + matching email succeeds and burns the code", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const fideId = String(95000000 + Math.floor(Math.random() * 999999));
    const playerEmail = uniqueEmail("claim-by-code");
    const seed = await createApprovedPlayer(driver, portalDriver, {
      email: playerEmail,
      fideId,
      // Force NO auto-claim so we can assert the by-code path *creates*
      // the profile claim (not just confirms an existing one).
      relationship: "PARENT",
    });

    const claimCode = `T${uniqueId().slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(seed.playerId, claimCode);

    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode, email: playerEmail },
    });
    expect(res.status()).toBe(200);

    // Profile is now claimed.
    const profile = await readProfileRaw(`fide-${fideId}`);
    expect(profile?.claimedByUserId).toBeTruthy();

    // Code is burned — second attempt yields 404.
    const res2 = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode, email: playerEmail },
    });
    expect(res2.status()).toBe(404);
  });

  test("by-code with bad code returns 404", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: {
        mode: "code",
        claimCode: "ABC999",
        email: uniqueEmail("ghost"),
      },
    });
    expect(res.status()).toBe(404);
  });

  test("by-code with mismatched email returns 404", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const fideId = String(94000000 + Math.floor(Math.random() * 999999));
    const realEmail = uniqueEmail("claim-real");
    const attackerEmail = uniqueEmail("claim-attacker");
    const seed = await createApprovedPlayer(driver, portalDriver, {
      email: realEmail,
      fideId,
      relationship: "PARENT",
    });
    const claimCode = `M${uniqueId().slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(seed.playerId, claimCode);

    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode, email: attackerEmail },
    });
    expect(res.status()).toBe(404);
  });

  test("by-code with already-claimed-by-other returns 409 AND does not pollute User table", async ({
    driver,
    portalDriverFactory,
    request,
  }) => {
    // Setup:
    //   1. Player Alice claims her profile (auto-claim on SELF registration).
    //   2. Coach registers a kid with the SAME fideId in another tournament,
    //      with relationship=COACH → no auto-claim, but the original profile
    //      is still claimed by Alice.
    //   3. The arbiter prints a claim slip for the kid's player row.
    //   4. An attacker tries to claim using the kid's slip with their own
    //      email.
    //   5. Expected: 409 (profile already claimed) AND no fresh User created
    //      for the attacker email.
    const fideId = String(93000000 + Math.floor(Math.random() * 999999));
    const aliceEmail = uniqueEmail("claim-alice");
    await createApprovedPlayer(
      driver,
      portalDriverFactory(),
      {
        email: aliceEmail,
        fideId,
        relationship: "SELF",
        name: "Alice",
      },
    );

    // Verify Alice owns the profile.
    const aliceProfile = await readProfileRaw(`fide-${fideId}`);
    expect(aliceProfile?.claimedByUserId).toBeTruthy();

    const kidEmail = uniqueEmail("claim-kid");
    const kidSeed = await createApprovedPlayer(driver, portalDriverFactory(), {
      email: kidEmail,
      fideId,
      relationship: "COACH",
      name: "Kid",
    });

    // Arbiter prints a slip for the kid's row.
    const slipCode = `Z${uniqueId().slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(kidSeed.playerId, slipCode);

    // Attacker tries to claim with their own email.
    const attackerEmail = uniqueEmail("claim-attack");
    // Pre-clean: ensure no existing User row for the attacker email.
    await deleteUserByEmail(attackerEmail);

    // Player.email on file is kidEmail, not attackerEmail → mismatch → 404
    // before even checking ownership. So we instead use kidEmail (the on-
    // file email for that row). But wait — that's the kid's email, and the
    // claim flow upserts a User for the supplied email. The claim-by-other
    // assertion is then about whether the existing claim (Alice's) blocks.
    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode: slipCode, email: kidEmail },
    });
    expect(res.status()).toBe(409);

    // The kid's User row may exist (auto-created at registration), but
    // re-running this claim must NOT have created spurious extra rows.
    expect(await countUsersWithEmail(kidEmail)).toBe(1);

    // The original profile is still owned by Alice.
    const stillAlice = await readProfileRaw(`fide-${fideId}`);
    expect(stillAlice?.claimedByUserId).toBe(aliceProfile?.claimedByUserId);
  });

  test("by-code with already-claimed-BY-SELF is idempotent (200)", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const fideId = String(92000000 + Math.floor(Math.random() * 999999));
    const email = uniqueEmail("claim-self-again");
    const seed = await createApprovedPlayer(driver, portalDriver, {
      email,
      fideId,
      relationship: "SELF",
    });
    // Auto-claim already happened at approval. Now arbiter issues a code
    // and the player decides to "claim" anyway — this should succeed
    // without conflict.
    const code = `S${uniqueId().slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(seed.playerId, code);

    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode: code, email },
    });
    expect(res.status()).toBe(200);
  });

  test("by-code for player WITHOUT email returns 404 (refuses weak credential alone)", async ({
    driver,
    request,
  }) => {
    const { TournamentBuilder } = await import("../../../data/tournament-builder");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const player = await driver.addPlayer(tournament.id, {
      name: "Walk-in (no email)",
      ratingNational: 1500,
    });
    const code = `W${uniqueId().slice(0, 5).toUpperCase()}`;
    await setPlayerClaimCode(player.id, code);

    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "code", claimCode: code, email: uniqueEmail("walkin") },
    });
    expect(res.status()).toBe(404);
  });
});

test.describe("Claim — invalid mode", () => {
  test("unknown mode returns 400", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/public/profile/claim`, {
      data: { mode: "invalid-mode" },
    });
    expect(res.status()).toBe(400);
  });
});

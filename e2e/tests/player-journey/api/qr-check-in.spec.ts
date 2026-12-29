import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueSlug, uniqueEmail } from "../../../helpers/unique-id";
import { createApprovedPlayer } from "../../../helpers/player-journey";
import { generateCheckInSignature } from "../../../helpers/qr-signature";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/**
 * QR-scan check-in flow.
 *
 * The product exposes two endpoints:
 *   1. GET /api/public/tournaments/{slug}/check-in/qr?playerId=X
 *      → returns the QR SVG. Auth: portal cookie (the player's own session)
 *        AND the player's registration.email must match the cookie email.
 *   2. GET /api/public/tournaments/{slug}/check-in/qr-scan?playerId=X&sig=...
 *      → performs the check-in. Auth: HMAC signature on (playerId,tournamentId)
 *        with QR_SECRET. NO cookie required — anyone holding a printed slip
 *        can scan it on the day, which is the intended UX.
 *
 * Matrix coverage: QR-issuance is gated to the *player who owns the email*
 * (anonymous → 401, arbiter cannot issue another player's QR via this
 * endpoint, mismatched portal cookie → 404). The scan endpoint is signature-
 * gated, not cookie-gated, so the gate is forging-proof, not session-proof.
 *
 * The arbiter-side `/api/tournaments/{id}/check-ins/scan` is also covered
 * here for the "QR scan check-in" / arbiter (own) and arbiter (not-owner)
 * cells in the QA matrix.
 */
test.describe("QR check-in — issuance is auth-gated", () => {
  test("anonymous (no portal cookie) cannot fetch QR — 401", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const res = await request.get(
      `${BASE_URL}/api/public/tournaments/${seed.slug}/check-in/qr?playerId=${seed.playerId}`,
    );
    expect(res.status()).toBe(401);
  });

  test("portal-authenticated player can fetch their own QR (200 + svg)", async ({
    driver,
    portalDriver,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const res = await portalDriver.rawRequest(
      "GET",
      `/api/public/tournaments/${seed.slug}/check-in/qr?playerId=${seed.playerId}`,
    );
    expect(res.status).toBe(200);
    const body = res.body as { svg: string };
    expect(body.svg).toContain("<svg");
    // The SVG embeds the qr-scan URL with playerId + a HMAC signature.
    // Without the sig, the URL is rejected by the scan endpoint → forging-
    // proof. Just assert presence here; signature-validation logic lives
    // in src/lib/__tests__/qr.test.ts.
    expect(body.svg).toMatch(/<\/svg>/);
  });

  test("a player cannot fetch a different player's QR — 404", async ({
    driver,
    portalDriverFactory,
  }) => {
    const slug = uniqueSlug("qr-other");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withRegistration(true)
        .withCheckIn()
        .build(),
    );
    const ownerEmail = uniqueEmail("qr-owner");
    const ownerPortal = portalDriverFactory();
    await ownerPortal.authenticateAsPlayer(slug, ownerEmail, tournament.id);
    const ownerReg = await ownerPortal.submitRegistration(slug, {
      name: "Owner",
      ratingNational: 1500,
    });
    const ownerApproval = await driver.approveRegistration(
      tournament.id,
      ownerReg.id,
    );

    // Attacker authenticates as a *different* email.
    const attackerEmail = uniqueEmail("qr-attacker");
    const attackerPortal = portalDriverFactory();
    await attackerPortal.authenticateAsPlayer(
      slug,
      attackerEmail,
      tournament.id,
    );

    const res = await attackerPortal.rawRequest(
      "GET",
      `/api/public/tournaments/${slug}/check-in/qr?playerId=${ownerApproval.playerId}`,
    );
    // 404 because the route checks player.registration.email !== email and
    // refuses to leak any per-player metadata to other authenticated users.
    expect(res.status).toBe(404);
  });

  test("missing playerId returns 400", async ({ driver, portalDriver }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const res = await portalDriver.rawRequest(
      "GET",
      `/api/public/tournaments/${seed.slug}/check-in/qr`,
    );
    expect(res.status).toBe(400);
  });
});

test.describe("QR check-in — scan completes the flow", () => {
  test("public qr-scan with valid signature checks the player in", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    // Compute the same signature the QR generator would. We import the
    // production module directly so this test breaks if the signing
    // contract drifts (deliberate: forging-proofness is the gate).
    const sig = generateCheckInSignature(seed.playerId, seed.tournament.id);

    const res = await request.get(
      `${BASE_URL}/api/public/tournaments/${seed.slug}/check-in/qr-scan?playerId=${seed.playerId}&sig=${sig}`,
    );
    expect(res.ok()).toBe(true);

    // The check-in endpoint returns an HTML success page; assert the
    // CheckIn row was actually written.
    const checkIns = await driver.getCheckIns(seed.tournament.id);
    const me = checkIns.players.find((p) => p.id === seed.playerId);
    expect(me?.checkedIn).toBe(true);
    expect(me?.checkInMethod).toBe("QR_SCAN");
  });

  test("re-scanning the same QR is idempotent (upsert, not 409)", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const sig = generateCheckInSignature(seed.playerId, seed.tournament.id);

    const url = `${BASE_URL}/api/public/tournaments/${seed.slug}/check-in/qr-scan?playerId=${seed.playerId}&sig=${sig}`;
    const r1 = await request.get(url);
    expect(r1.ok()).toBe(true);
    const r2 = await request.get(url);
    expect(r2.ok()).toBe(true);

    const checkIns = await driver.getCheckIns(seed.tournament.id);
    const me = checkIns.players.find((p) => p.id === seed.playerId);
    expect(me?.checkedIn).toBe(true);
  });

  test("qr-scan with bad signature returns 403", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const res = await request.get(
      `${BASE_URL}/api/public/tournaments/${seed.slug}/check-in/qr-scan?playerId=${seed.playerId}&sig=000000`,
    );
    expect(res.status()).toBe(403);
  });

  test("qr-scan with valid sig but mismatched playerId-vs-tournament returns 403", async ({
    driver,
    portalDriverFactory,
    request,
  }) => {
    // Create two tournaments; use playerId from A but slug from B. The
    // signature is keyed on (playerId, tournamentId), so the URL fails
    // verification at the signature step. Each createApprovedPlayer call
    // re-authenticates the portal, which would invalidate a shared
    // portalDriver — use the factory to get a fresh portal per seed.
    const seedA = await createApprovedPlayer(driver, portalDriverFactory(), {
      withCheckIn: true,
    });
    const seedB = await createApprovedPlayer(driver, portalDriverFactory(), {
      withCheckIn: true,
    });
    const sigForA = generateCheckInSignature(
      seedA.playerId,
      seedA.tournament.id,
    );

    const res = await request.get(
      `${BASE_URL}/api/public/tournaments/${seedB.slug}/check-in/qr-scan?playerId=${seedA.playerId}&sig=${sigForA}`,
    );
    expect(res.status()).toBe(403);
  });

  test("qr-scan with missing sig returns 400", async ({
    driver,
    portalDriver,
    request,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const res = await request.get(
      `${BASE_URL}/api/public/tournaments/${seed.slug}/check-in/qr-scan?playerId=${seed.playerId}`,
    );
    expect(res.status()).toBe(400);
  });
});

test.describe("QR check-in — arbiter-side scan endpoint", () => {
  test("arbiter (own) can scan-check-in their tournament's player", async ({
    driver,
    portalDriver,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const sig = generateCheckInSignature(seed.playerId, seed.tournament.id);

    const res = (await driver.scanCheckIn(
      seed.tournament.id,
      seed.playerId,
      sig,
    )) as { method?: string; playerName?: string };
    expect(res.playerName).toBeTruthy();
    expect(res.method).toBe("QR_SCAN");
  });

  test("arbiter (not-owner) cannot scan-check-in someone else's tournament — 403", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    // Owner creates the tournament + player.
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const sig = generateCheckInSignature(seed.playerId, seed.tournament.id);

    // A second arbiter is created via a fresh API context.
    const apiCtx = await playwright.request.newContext();
    const { ApiDriver } = await import("../../../drivers/api-driver");
    const { promoteToArbiter } = await import("../../../helpers/db-admin");
    const otherDriver = new ApiDriver(apiCtx, BASE_URL);
    const otherEmail = uniqueEmail("qr-not-owner");
    await otherDriver.registerUser("Not Owner", otherEmail, "Test123!");
    await promoteToArbiter(otherEmail);
    await otherDriver.login(otherEmail, "Test123!");

    const res = await otherDriver.rawRequest(
      "POST",
      `/api/tournaments/${seed.tournament.id}/check-ins/scan`,
      { playerId: seed.playerId, signature: sig },
    );
    expect([401, 403]).toContain(res.status);
    await apiCtx.dispose();
  });
});

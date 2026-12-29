import { test, expect } from "../../../fixtures/base";
import { ApiDriver } from "../../../drivers/api-driver";
import { setUserRoleDirect } from "../../../helpers/db-admin";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  uniqueSlug,
  uniqueEmail,
  uniqueId,
} from "../../../helpers/unique-id";
import { createApprovedPlayer } from "../../../helpers/player-journey";
import { generateCheckInSignature } from "../../../helpers/qr-signature";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/**
 * Read-only ("viewer") role coverage for the player journey.
 *
 * The User schema enum is { ADMIN, ARBITER, PLAYER } — there is no separate
 * VIEWER role; PLAYER is the read-only tier (no tournament-mutation
 * privileges, but logged-in to NextAuth so the session JWT carries a real
 * userId). We assert two axes per public surface:
 *
 *   1. Read parity: a logged-in PLAYER can fetch the same anonymous-public
 *      pages and endpoints the public anonymous user can fetch.
 *   2. Write block: a logged-in PLAYER cannot call any of the arbiter-side
 *      mutations on a tournament they don't own (registrations approve/
 *      reject, manual check-in, mark-absent, scan check-in).
 *
 * The PLAYER session cookie is created by registering the user via the
 * public flow, demoting via setUserRoleDirect (registration auto-promotes
 * to PLAYER which is what we want here, but explicit-set is more robust),
 * and logging in. The tournament under test is owned by the `driver`
 * fixture's ARBITER user — so the PLAYER is a non-owner-non-arbiter.
 */

async function createPlayerSession(
  baseUrl: string,
  playwrightRequest: import("@playwright/test").APIRequest,
): Promise<{ driver: ApiDriver; email: string; dispose: () => Promise<void> }> {
  const ctx = await playwrightRequest.newContext();
  const driver = new ApiDriver(ctx, baseUrl);
  const email = uniqueEmail("viewer-role");
  await driver.registerUser(`Viewer ${uniqueId()}`, email, "Test123!");
  // Self-registration sets role=PLAYER already, but explicit-set guards
  // against future security policy changes.
  await setUserRoleDirect(email, "PLAYER");
  await driver.login(email, "Test123!");
  return { driver, email, dispose: () => ctx.dispose() };
}

test.describe("PLAYER role — read parity on public surfaces", () => {
  test("can GET the public claim page (200) — same as anonymous", async ({
    playwright,
  }) => {
    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest("GET", "/public/profile/claim");
      expect(res.status).toBe(200);
    } finally {
      await player.dispose();
    }
  });

  test("can GET a public tournament's registration page", async ({
    driver,
    playwright,
  }) => {
    const slug = uniqueSlug("viewer-reg");
    await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withRegistration(true)
        .build(),
    );
    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "GET",
        `/public/tournaments/${slug}/register`,
      );
      expect(res.status).toBe(200);
    } finally {
      await player.dispose();
    }
  });

  test("can GET a public tournament's tournament page (anonymous parity)", async ({
    driver,
    playwright,
  }) => {
    const slug = uniqueSlug("viewer-pub");
    await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withRegistration(true)
        .build(),
    );
    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "GET",
        `/public/tournaments/${slug}`,
      );
      expect(res.status).toBe(200);
    } finally {
      await player.dispose();
    }
  });
});

test.describe("PLAYER role — write block on arbiter mutations", () => {
  test("PLAYER cannot approve a registration on someone else's tournament — 401/403", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    const slug = uniqueSlug("viewer-approve");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withRegistration(true)
        .build(),
    );
    const playerEmail = uniqueEmail("vw-reg");
    await portalDriver.authenticateAsPlayer(slug, playerEmail, tournament.id);
    const reg = await portalDriver.submitRegistration(slug, {
      name: "Pending",
      ratingNational: 1500,
    });

    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "PATCH",
        `/api/tournaments/${tournament.id}/registrations/${reg.id}`,
        { status: "APPROVED" },
      );
      expect([401, 403]).toContain(res.status);
    } finally {
      await player.dispose();
    }
  });

  test("PLAYER cannot manual-check-in on someone else's tournament — 401/403", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "POST",
        `/api/tournaments/${seed.tournament.id}/check-ins/manual`,
        { playerId: seed.playerId },
      );
      expect([401, 403]).toContain(res.status);
    } finally {
      await player.dispose();
    }
  });

  test("PLAYER cannot mark-absent on someone else's tournament — 401/403", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "POST",
        `/api/tournaments/${seed.tournament.id}/check-ins/mark-absent`,
      );
      expect([401, 403]).toContain(res.status);
    } finally {
      await player.dispose();
    }
  });

  test("PLAYER cannot scan-check-in on someone else's tournament — 401/403", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {
      withCheckIn: true,
    });
    const sig = generateCheckInSignature(seed.playerId, seed.tournament.id);

    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "POST",
        `/api/tournaments/${seed.tournament.id}/check-ins/scan`,
        { playerId: seed.playerId, signature: sig },
      );
      expect([401, 403]).toContain(res.status);
    } finally {
      await player.dispose();
    }
  });

  test("PLAYER cannot list registrations on someone else's tournament — 401/403", async ({
    driver,
    portalDriver,
    playwright,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {});
    const player = await createPlayerSession(BASE_URL, playwright.request);
    try {
      const res = await player.driver.rawRequest(
        "GET",
        `/api/tournaments/${seed.tournament.id}/registrations`,
      );
      expect([401, 403, 404]).toContain(res.status);
    } finally {
      await player.dispose();
    }
  });
});

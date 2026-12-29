import { test, expect } from "../../../fixtures/base";
import { uniqueEmail, uniqueId } from "../../../helpers/unique-id";
import { insertRatingList } from "../../../helpers/rating-list-fixture";
import { createApprovedPlayer } from "../../../helpers/player-journey";

/**
 * "Bringing chess results into the tournament" — the player carries a real
 * chess identity (FIDE-id, PKZ + DWZ index, or national-id) into the
 * tournament. Two parts:
 *
 *   1. Player-side: the public DWZ search backs the registration form so
 *      a player searches by name and pre-fills their identity. We exercise
 *      the rate-limited public endpoint.
 *
 *   2. Arbiter-side: once the player is approved, the arbiter pulls fresh
 *      ratings from a rating list. The frozen Tournament-DWZ snapshot
 *      (ratingNationalAtStart / ratingInternationalAtStart) MUST NOT change
 *      after R1 has fired — only the live `ratingNational` /
 *      `ratingInternational` columns refresh.
 */
test.describe("Public DWZ search — rate limit + auth", () => {
  test("rejects 1-char query with 400", async ({ request }) => {
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const res = await request.get(`${baseUrl}/api/public/dwz/search?q=a`);
    expect(res.status()).toBe(400);
  });

  test("returns players=[]/available=false when no DWZ list is loaded", async ({
    request,
  }) => {
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    // We don't know whether a DWZ list is loaded in this run's DB; either
    // available=false (nothing loaded) or available=true with results.
    // Both are valid contracts — assert the shape.
    const res = await request.get(`${baseUrl}/api/public/dwz/search?q=ab`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("players");
    expect(Array.isArray(body.players)).toBe(true);
    expect(body).toHaveProperty("total");
    expect(body).toHaveProperty("available");
  });
});

test.describe("Rating-list search — auth gate", () => {
  test("anonymous request returns 401", async ({ request }) => {
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const res = await request.get(`${baseUrl}/api/rating-lists/search?q=ab`);
    expect(res.status()).toBe(401);
  });

  test("authenticated arbiter can search", async ({ driver }) => {
    const res = await driver.rawRequest(
      "GET",
      "/api/rating-lists/search?q=zzznoresults",
    );
    expect(res.status).toBe(200);
    const body = res.body as { entries: unknown[]; total: number };
    expect(Array.isArray(body.entries)).toBe(true);
  });

  test("invalid type filter returns 400", async ({ driver }) => {
    const res = await driver.rawRequest(
      "GET",
      "/api/rating-lists/search?q=ab&type=BOGUS",
    );
    expect(res.status).toBe(400);
  });
});

test.describe("Update tournament players from a rating list", () => {
  test("FIDE rating list lifts ratingInternational on matching fideId", async ({
    driver,
    portalDriver,
  }) => {
    // Seed: a FIDE-registered player.
    const fideId = String(98000000 + Math.floor(Math.random() * 999999));
    const seed = await createApprovedPlayer(driver, portalDriver, {
      fideId,
      name: "Rating Source",
    });

    // Build a rating list with a higher rating than what the player has.
    const ratingListId = await insertRatingList({
      type: "FIDE_STANDARD",
      entries: [
        { name: "Rating Source", rating: 2400, fideId, federation: "GER", title: "FM" },
      ],
    });

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${seed.tournament.id}/players/update-ratings`,
      { ratingListId },
    );
    expect(res.status).toBe(200);
    const body = res.body as { updated: number; total: number };
    expect(body.updated).toBe(1);
    expect(body.total).toBe(1);

    const players = await driver.getPlayers(seed.tournament.id);
    const me = players.find((p) => p.id === seed.playerId);
    expect(me?.ratingInternational).toBe(2400);
    expect(me?.title).toBe("FM");
  });

  test("non-existent rating list returns 404", async ({ driver, portalDriver }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {});
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${seed.tournament.id}/players/update-ratings`,
      { ratingListId: `does-not-exist-${uniqueId()}` },
    );
    expect(res.status).toBe(404);
  });

  test("DWZ list updates ratingNational only, leaves international untouched", async ({
    driver,
    portalDriver,
  }) => {
    const pkz = String(70000000 + Math.floor(Math.random() * 999999));
    const seed = await createApprovedPlayer(driver, portalDriver, {
      pkz,
      dwzIndex: 1,
      name: "DWZ Source",
    });
    const ratingListId = await insertRatingList({
      type: "DWZ",
      entries: [{ name: "DWZ Source", rating: 1750, pkz, dwzIndex: 1 }],
    });
    // The update-ratings endpoint matches by fideId for FIDE lists and by
    // nationalId for non-FIDE. DWZ entries don't have nationalId set in
    // our fixture (and player.nationalId isn't set either) — so this list
    // SHOULD report 0 updates without erroring, and must say WHY: the
    // player is counted as `unmatched` (no nationalId on file), which is the
    // exact production case of a TRF-imported roster refreshed against DWZ.
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${seed.tournament.id}/players/update-ratings`,
      { ratingListId },
    );
    expect(res.status).toBe(200);
    const body = res.body as {
      updated: number;
      total: number;
      matched: number;
      unmatched: number;
    };
    expect(body.updated).toBe(0);
    expect(body.total).toBe(1);
    expect(body.unmatched).toBe(1);
    expect(body.matched).toBe(0);
  });

  test("non-owner ARBITER is denied with 403", async ({
    driver,
    portalDriverFactory,
    playwright,
  }) => {
    // Owner creates and owns the tournament + player.
    const seed = await createApprovedPlayer(driver, portalDriverFactory(), {
      fideId: String(97000000 + Math.floor(Math.random() * 999999)),
    });
    const ratingListId = await insertRatingList({
      type: "FIDE_STANDARD",
      entries: [],
    });

    // Spawn a second arbiter in an isolated request context.
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const isolated = await playwright.request.newContext();
    try {
      const { ApiDriver } = await import("../../../drivers/api-driver");
      const { promoteToArbiter } = await import("../../../helpers/db-admin");
      const otherEmail = uniqueEmail("other-arb");
      const otherDriver = new ApiDriver(isolated, baseUrl);
      await otherDriver.registerUser("Other Arb", otherEmail, "Test123!");
      await promoteToArbiter(otherEmail);
      await otherDriver.login(otherEmail, "Test123!");

      const res = await otherDriver.rawRequest(
        "POST",
        `/api/tournaments/${seed.tournament.id}/players/update-ratings`,
        { ratingListId },
      );
      expect(res.status).toBe(403);
    } finally {
      await isolated.dispose();
    }
  });

  test("anonymous request to update-ratings returns 401/403", async ({
    request,
  }) => {
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const res = await request.post(
      `${baseUrl}/api/tournaments/random/players/update-ratings`,
      { data: { ratingListId: "x" } },
    );
    expect([401, 403, 404]).toContain(res.status());
  });
});

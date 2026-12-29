import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueSlug, uniqueEmail, uniqueId } from "../../../helpers/unique-id";
import { createApprovedPlayer } from "../../../helpers/player-journey";

/**
 * Edge cases at check-in. Happy-path is in full-journey.spec.ts and
 * existing check-in-flow.spec.ts. Here:
 *   - self-check-in without portal cookie → 401
 *   - self-check-in for a player you don't own → 401/403
 *   - manual check-in for a non-existent player → 404
 *   - mark-absent before any check-ins deactivates everyone
 */
test.describe("Check-in — auth + ownership", () => {
  test("self check-in without portal cookie returns 401", async ({
    driver,
    portalDriverFactory,
  }) => {
    const slug = uniqueSlug("ci-noauth");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withCheckIn()
        .build(),
    );
    const player = await driver.addPlayer(tournament.id, {
      name: "Test",
      ratingNational: 1500,
    });

    const portal = portalDriverFactory();
    // Don't authenticate — direct attempt.
    const res = await portal.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/check-in`,
      { playerId: player.id },
    );
    expect(res.status).toBe(401);
  });

  test("self check-in for a player whose email differs from cookie returns 403", async ({
    driver,
    portalDriverFactory,
  }) => {
    const slug = uniqueSlug("ci-mismatch");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withCheckIn()
        .build(),
    );
    const player = await driver.addPlayer(tournament.id, {
      name: "Owner Player",
      email: uniqueEmail("ci-owner"),
      ratingNational: 1500,
    });

    const attackerPortal = portalDriverFactory();
    await attackerPortal.authenticateAsPlayer(
      slug,
      uniqueEmail("ci-attacker"),
      tournament.id,
    );

    const res = await attackerPortal.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/check-in`,
      { playerId: player.id },
    );
    expect([401, 403, 404]).toContain(res.status);
  });

  test("manual check-in for non-existent player returns 404 or 400", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withCheckIn().build(),
    );
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/check-ins/manual`,
      { playerId: `nonexistent-${uniqueId()}` },
    );
    expect([400, 404]).toContain(res.status);
  });
});

test.describe("Check-in — mark-absent edge cases", () => {
  test("mark-absent with zero check-ins deactivates all players", async ({
    driver,
    portalDriver,
  }) => {
    const seed = await createApprovedPlayer(driver, portalDriver, {});

    // Two more players added by the arbiter.
    await driver.addPlayer(seed.tournament.id, {
      name: "P2",
      ratingNational: 1400,
    });
    await driver.addPlayer(seed.tournament.id, {
      name: "P3",
      ratingNational: 1300,
    });

    const before = await driver.getPlayers(seed.tournament.id);
    expect(before).toHaveLength(3);

    const result = await driver.markAbsent(seed.tournament.id);
    expect(result.markedInactive).toBe(3);

    const after = await driver.getPlayers(seed.tournament.id);
    expect(after.every((p) => p.active === false)).toBe(true);
  });
});

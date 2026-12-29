import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";
import { uniqueSlug, uniqueEmail } from "../../helpers/unique-id";

test.describe("Portal — Email Privacy", () => {
  test("portal endpoint does not leak player email", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("privacy");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);

    // Arbiter adds a player with email
    const playerEmail = uniqueEmail("private-player");
    await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(1)
        .withName("Secret Player")
        .withEmail(playerEmail)
        .build()
    );

    // Player authenticates via portal
    await portalDriver.authenticateAsPlayer(slug, playerEmail, tournament.id);
    const portalData = await portalDriver.getPortalData(slug);

    // The portal response should NOT contain the email field on player objects
    expect(portalData.players.length).toBeGreaterThan(0);
    for (const player of portalData.players) {
      expect(player).not.toHaveProperty("email");
    }
  });
});

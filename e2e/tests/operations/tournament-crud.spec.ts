import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Tournament CRUD", () => {
  test("create, read, update, delete", async ({ driver }) => {
    // Create
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(5)
      .withName("CRUD Test Tournament")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.name).toBe("CRUD Test Tournament");

    // Read
    const fetched = await driver.getTournament(tournament.id);
    expect(fetched.name).toBe("CRUD Test Tournament");
    expect(fetched.type).toBe("SWISS");

    // Update
    const updated = await driver.updateTournament(tournament.id, {
      name: "Updated Tournament",
      rounds: 7,
    });
    expect(updated.name).toBe("Updated Tournament");

    // Delete
    await driver.deleteTournament(tournament.id);
    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}`
    );
    expect(res.status).toBe(404);
  });

  test("empty tournament — standings returns empty", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    // No players added — standings should be empty, not error
    const standings = await driver.getStandings(tournament.id);
    expect(standings).toHaveLength(0);
  });

  test("generate round with 0 players fails gracefully", async ({
    driver,
  }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    // Act: try to generate round with no players
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`
    );

    // Assert: an explained 4xx block (409 NOT_ENOUGH_PARTICIPANTS), not a 500
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("NOT_ENOUGH_PARTICIPANTS");
  });

  test("generate round twice without results fails", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Generate round 1
    await driver.generateRound(tournament.id);

    // Try to generate round 2 without completing round 1: the explained
    // PREVIOUS_ROUND_INCOMPLETE block (docs/plans/arbiter-flexibility.md).
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds`
    );
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("PREVIOUS_ROUND_INCOMPLETE");
  });
});

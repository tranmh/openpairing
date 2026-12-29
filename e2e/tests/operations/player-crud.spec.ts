import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Player CRUD", () => {
  test("add player with email, read it back, update, delete", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build()
    );

    // Create player with email
    const player = await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(1)
        .withEmail("alice@example.com")
        .withName("Alice Schmidt")
        .build()
    );
    expect(player.name).toBe("Alice Schmidt");
    expect(player.email).toBe("alice@example.com");

    // Read back — email should be present in the list
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(1);
    expect(players[0].email).toBe("alice@example.com");

    // Update email
    const updated = await driver.updatePlayer(tournament.id, player.id, {
      name: "Alice Schmidt",
      ratingNational: player.ratingNational,
      ratingInternational: player.ratingInternational,
      email: "alice.updated@example.com",
    });
    expect(updated.email).toBe("alice.updated@example.com");

    // Delete
    await driver.deletePlayer(tournament.id, player.id);
    const after = await driver.getPlayers(tournament.id);
    expect(after).toHaveLength(0);
  });

  test("add player without email — email is null", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build()
    );

    const player = await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(1).build()
    );
    expect(player.email).toBeNull();
  });

  test("bulk import preserves emails", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build()
    );

    const playerData = generatePlayers(4, { withEmails: true });
    await driver.addPlayersBulk(tournament.id, playerData);

    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(4);

    // All players should have emails from the builder
    const emails = players.map((p) => p.email).sort();
    expect(emails).toEqual([
      "player1@e2e-test.local",
      "player2@e2e-test.local",
      "player3@e2e-test.local",
      "player4@e2e-test.local",
    ]);
  });

  test("bulk import without emails — all null", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build()
    );

    await driver.addPlayersBulk(tournament.id, generatePlayers(3));
    const players = await driver.getPlayers(tournament.id);

    for (const p of players) {
      expect(p.email).toBeNull();
    }
  });

  test("resort players preserves email", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build()
    );

    // Add two players with different ratings, out of order
    await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(1)
        .withName("Low Rated")
        .withRating(1500)
        .withEmail("low@example.com")
        .build()
    );
    await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(2)
        .withName("High Rated")
        .withRating(2400)
        .withEmail("high@example.com")
        .build()
    );

    // Resort by rating
    await driver.resortPlayers(tournament.id);

    const players = await driver.getPlayers(tournament.id);
    // Highest rated should be rank 1
    expect(players[0].name).toBe("High Rated");
    expect(players[0].email).toBe("high@example.com");
    expect(players[1].name).toBe("Low Rated");
    expect(players[1].email).toBe("low@example.com");
  });
});

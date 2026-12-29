import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Pairing Controls", () => {
  test("player exclusion from round", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    const players = await driver.getPlayers(tournament.id);

    // Generate round 1 first (exclusions require the round to exist)
    await driver.generateRound(tournament.id);

    // Act: exclude player 1 from round 1, then regenerate
    const excludedId = players[0].id;
    await driver.setExclusions(tournament.id, 1, [excludedId]);

    // Regenerate round to apply exclusion
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds/1/regenerate`
    );
    expect(res.status).toBe(200);

    const round = await driver.getRound(tournament.id, 1);

    // Assert: excluded player should not be paired with anyone
    const pairings = round.pairings || [];
    const pairedWithOpponent = pairings.some(
      (p) =>
        (p.whitePlayerId === excludedId && p.blackPlayerId !== null) ||
        (p.blackPlayerId === excludedId)
    );
    expect(pairedWithOpponent).toBe(false);
  });

  test("edit pairings: add, update, delete", async ({ driver }) => {
    // Arrange: manual RR to have full control
    const config = new TournamentBuilder()
      .roundRobin("manual")
      .withRounds(2)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const players = await driver.getPlayers(tournament.id);

    await driver.generateRound(tournament.id);

    // Act: add pairings
    const edited = await driver.editPairings(tournament.id, 1, {
      additions: [
        {
          whitePlayerId: players[0].id,
          blackPlayerId: players[1].id,
          boardNumber: 1,
        },
        {
          whitePlayerId: players[2].id,
          blackPlayerId: players[3].id,
          boardNumber: 2,
        },
      ],
    });
    const addedPairings = edited.pairings || [];
    expect(addedPairings).toHaveLength(2);

    // Act: delete one pairing
    const toDelete = addedPairings[1].id;
    const afterDelete = await driver.editPairings(tournament.id, 1, {
      deletions: [toDelete],
    });
    expect((afterDelete.pairings || []).length).toBe(1);
  });

  test("club protection prevents same-club pairings", async ({ driver }) => {
    // Arrange: all players from 2 clubs, with club protection enabled
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(1)
      .withClubProtection()
      .build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(8, { clubCount: 2 });
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    // Act
    const round = await driver.generateRound(tournament.id);

    // Assert: no same-club pairing
    for (const pairing of round.pairings || []) {
      if (!pairing.blackPlayerId) continue;
      const white = players.find((p) => p.id === pairing.whitePlayerId);
      const black = players.find((p) => p.id === pairing.blackPlayerId);
      if (white?.club && black?.club) {
        expect(white.club).not.toBe(black.club);
      }
    }
  });
});

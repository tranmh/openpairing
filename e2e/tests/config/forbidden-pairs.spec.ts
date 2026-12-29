import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { expectNoPairingConflict } from "../../helpers/assertions";

test.describe("Forbidden Pairs", () => {
  test("forbidden pair not matched in pairings", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    const players = await driver.getPlayers(tournament.id);

    // Set forbidden pair: player 1 and player 2
    const pair = {
      player1Id: players[0].id,
      player2Id: players[1].id,
    };
    await driver.setForbiddenPairs(tournament.id, [pair]);

    // Verify persisted
    const pairs = await driver.getForbiddenPairs(tournament.id);
    expect(pairs).toHaveLength(1);

    // Generate round and check
    const round = await driver.generateRound(tournament.id);
    expectNoPairingConflict(round.pairings || [], [pair]);
  });
});

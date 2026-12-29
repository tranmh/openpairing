import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { submitResultsForRounds } from "../../helpers/tournament-runner";
import { expectHostPlaysAll } from "../../helpers/assertions";

test.describe("Round Robin Simultaneous", () => {
  test("5 players, host plays all opponents", async ({ driver }) => {
    // Simultaneous: host plays all opponents in a single round per cycle.
    // 4 opponents × 1 cycle = 1 round with 4 boards.
    const config = new TournamentBuilder()
      .roundRobin("simultaneous")
      .withRounds(1)
      .build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(5);
    await driver.addPlayersBulk(tournament.id, playerData);

    // Get players and set host
    const players = await driver.getPlayers(tournament.id);
    const hostPlayer = players[0];
    await driver.updateTournament(tournament.id, {
      rrHostPlayerId: hostPlayer.id,
    });

    // Generate rounds (simultaneous generates 1 round with all pairings)
    await driver.generateRound(tournament.id);

    // Verify host is in every pairing
    const round = await driver.getRound(tournament.id, 1);
    const pairings = round.pairings || [];
    expect(pairings.length).toBe(4); // host vs each of the 4 opponents
    expectHostPlaysAll(pairings, hostPlayer.id);

    // Submit results
    const rounds = await submitResultsForRounds(
      driver,
      tournament.id,
      1,
      alternatingResults
    );

    for (const r of rounds) {
      expect(r.status).toBe("COMPLETED");
    }
  });
});

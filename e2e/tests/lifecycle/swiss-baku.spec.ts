import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { seededRandom } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import {
  expectStandingsOrdered,
  expectAllPlayersPresent,
} from "../../helpers/assertions";

test.describe("Swiss with Baku Acceleration", () => {
  test("16-player, 5-round Swiss with BAKU acceleration", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(5)
      .withAcceleration("BAKU")
      .build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(16);
    await driver.addPlayersBulk(tournament.id, playerData);

    const rounds = await runTournament(
      driver,
      tournament.id,
      5,
      (pairings, roundNum) => seededRandom(pairings, roundNum * 42)
    );
    expect(rounds).toHaveLength(5);

    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }

    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 16);
    expectStandingsOrdered(standings);
  });
});

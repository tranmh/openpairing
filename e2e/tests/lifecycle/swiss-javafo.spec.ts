import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import {
  expectStandingsOrdered,
  expectAllPlayersPresent,
} from "../../helpers/assertions";

test.describe("Swiss — JaVaFo Engine", () => {
  test("8-player, 3-round Swiss with JAVAFO pairing engine", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withEngine("JAVAFO")
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("SWISS");

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // Run 3 rounds
    const rounds = await runTournament(
      driver,
      tournament.id,
      3,
      alternatingResults
    );

    // All rounds completed
    expect(rounds).toHaveLength(3);
    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
      expect(round.pairings!.length).toBeGreaterThan(0);
    }

    // Standings valid
    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 8);
    expectStandingsOrdered(standings);
  });
});

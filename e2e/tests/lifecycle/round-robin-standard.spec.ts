import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { submitResultsForRounds } from "../../helpers/tournament-runner";
import {
  expectStandingsOrdered,
  expectAllPlayersPresent,
} from "../../helpers/assertions";

test.describe("Round Robin Standard — Full Lifecycle", () => {
  test("6-player standard round robin", async ({ driver }) => {
    const config = new TournamentBuilder()
      .roundRobin("standard")
      .withRounds(5)
      .build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(6);
    await driver.addPlayersBulk(tournament.id, playerData);

    // Generate all rounds at once (RR generates all rounds in one call)
    const firstRound = await driver.generateRound(tournament.id);
    expect(firstRound.roundNumber).toBe(1);

    // Submit results for all 5 rounds
    const rounds = await submitResultsForRounds(
      driver,
      tournament.id,
      5,
      alternatingResults
    );
    expect(rounds).toHaveLength(5);

    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }

    // Verify standings
    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 6);
    expectStandingsOrdered(standings);
  });

  test("4-player round robin with replays", async ({ driver }) => {
    const config = new TournamentBuilder()
      .roundRobin("standard")
      .withRounds(6) // 3 rounds × 2 replays
      .withReplays(2)
      .build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(4);
    await driver.addPlayersBulk(tournament.id, playerData);

    await driver.generateRound(tournament.id);

    const rounds = await submitResultsForRounds(
      driver,
      tournament.id,
      6,
      alternatingResults
    );
    expect(rounds).toHaveLength(6);

    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 4);
    expectStandingsOrdered(standings);
  });
});

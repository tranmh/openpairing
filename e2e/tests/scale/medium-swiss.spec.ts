import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { seededRandom } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import {
  expectStandingsOrdered,
  expectAllPlayersPresent,
} from "../../helpers/assertions";

test.describe("Scale — Medium Swiss", () => {
  test("32 players, 7 rounds", async ({ driver }) => {
    test.setTimeout(120_000);

    const config = new TournamentBuilder().swiss().withRounds(7).build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(32, { clubCount: 8 });
    const { imported } = await driver.addPlayersBulk(tournament.id, playerData);
    expect(imported).toBe(32);

    const rounds = await runTournament(
      driver,
      tournament.id,
      7,
      (pairings, roundNum) => seededRandom(pairings, roundNum * 137)
    );
    expect(rounds).toHaveLength(7);

    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }

    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 32);
    expectStandingsOrdered(standings);
  });
});

import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { seededRandom } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import {
  expectStandingsOrdered,
  expectAllPlayersPresent,
} from "../../helpers/assertions";

test.describe("Scale — Large Swiss", () => {
  test("64 players, 9 rounds", async ({ driver }) => {
    test.setTimeout(180_000);

    const config = new TournamentBuilder().swiss().withRounds(9).build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(64, { clubCount: 16 });
    const { imported } = await driver.addPlayersBulk(tournament.id, playerData);
    expect(imported).toBe(64);

    const rounds = await runTournament(
      driver,
      tournament.id,
      9,
      (pairings, roundNum) => seededRandom(pairings, roundNum * 257)
    );
    expect(rounds).toHaveLength(9);

    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }

    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 64);
    expectStandingsOrdered(standings);

    // Export TRF for large tournament
    const trf = await driver.exportTrf(tournament.id);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(64);
  });
});

import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import { expectValidTrf } from "../../helpers/assertions";

test.describe("TRF Export", () => {
  test("complete Swiss tournament exports valid TRF", async ({ driver }) => {
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withName("TRF Export Test")
      .build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    await runTournament(driver, tournament.id, 3, alternatingResults);

    const trf = await driver.exportTrf(tournament.id);
    expectValidTrf(trf, 8);

    // Verify specific TRF headers
    const lines = trf.split("\n");
    expect(lines.some((l) => l.startsWith("012"))).toBe(true); // tournament name
    // 022 (city) and 032 (federation) are optional — only present when set on tournament
    // Player lines
    const playerLines = lines.filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(8);
  });
});

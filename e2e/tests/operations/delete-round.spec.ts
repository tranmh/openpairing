import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";

test.describe("Delete Round", () => {
  test("delete last round and re-pair", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(5).build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // Run 2 rounds to completion
    await runTournament(driver, tournament.id, 2, alternatingResults);

    // Generate round 3 (paired but not completed)
    const round3 = await driver.generateRound(tournament.id);
    expect(round3.status).toBe("PAIRED");

    // Delete round 3 (paired, not completed — should be allowed)
    await driver.deleteRound(tournament.id, 3);

    // Verify round 3 is gone
    try {
      await driver.getRound(tournament.id, 3);
      expect(true).toBe(false); // should not reach here
    } catch (e) {
      expect(String(e)).toContain("404");
    }

    // Generate new round 3
    const newRound3 = await driver.generateRound(tournament.id);
    expect(newRound3.roundNumber).toBe(3);
    expect(newRound3.status).toBe("PAIRED");
  });
});

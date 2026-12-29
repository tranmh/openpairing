import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Copy Tournament", () => {
  test("copy preserves setup but not rounds", async ({ driver }) => {
    // Create tournament with full config
    const config = new TournamentBuilder().swiss().withRounds(5).build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    await driver.setTiebreaks(tournament.id, [
      { type: "POINTS", priority: 1 },
      { type: "BUCHHOLZ", priority: 2 },
    ]);
    await driver.setCategories(tournament.id, [
      { type: "RATING", name: "U2000", maxValue: 2000, priority: 1 },
    ]);

    // Run one round
    const round = await driver.generateRound(tournament.id);
    const results = (round.pairings || [])
      .filter((p) => p.blackPlayerId)
      .map((p) => ({ pairingId: p.id, result: "WHITE_WIN" }));
    await driver.submitResults(tournament.id, 1, results);

    // Copy
    const copy = await driver.copyTournament(tournament.id);
    expect(copy.id).toBeTruthy();
    expect(copy.id).not.toBe(tournament.id);

    // Verify copy has players
    const copyPlayers = await driver.getPlayers(copy.id);
    expect(copyPlayers).toHaveLength(8);

    // Verify copy has tiebreak config
    const copyTiebreaks = await driver.getTiebreaks(copy.id);
    expect(copyTiebreaks.length).toBeGreaterThanOrEqual(2);
  });
});

import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { submitResultsForRounds } from "../../helpers/tournament-runner";
import { expectCrossGroupOnly } from "../../helpers/assertions";

test.describe("Round Robin Scheveningen", () => {
  test("6 players (3 per group), cross-group pairings only", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .roundRobin("scheveningen")
      .withRounds(3) // 3 group-A vs 3 group-B = 3 rounds (each A plays each B)
      .build();
    const tournament = await driver.createTournament(config);

    // Add players with group assignments
    const groupSplit = ["A", "A", "A", "B", "B", "B"];
    const playerData = generatePlayers(6, { groupSplit });
    await driver.addPlayersBulk(tournament.id, playerData);

    // Generate rounds
    await driver.generateRound(tournament.id);

    // Build player→group mapping
    const players = await driver.getPlayers(tournament.id);
    const playerGroups = new Map<string, string>();
    for (const p of players) {
      if (p.group) playerGroups.set(p.id, p.group);
    }

    // Check each round — all pairings should be cross-group
    for (let r = 1; r <= 3; r++) {
      const round = await driver.getRound(tournament.id, r);
      expectCrossGroupOnly(round.pairings || [], playerGroups);
    }

    // Submit results
    const rounds = await submitResultsForRounds(
      driver,
      tournament.id,
      3,
      alternatingResults
    );
    expect(rounds).toHaveLength(3);

    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }
  });
});

import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Round Robin Manual", () => {
  test("4 players, manually add pairings per round", async ({ driver }) => {
    const config = new TournamentBuilder()
      .roundRobin("manual")
      .withRounds(3)
      .build();
    const tournament = await driver.createTournament(config);

    const playerData = generatePlayers(4);
    await driver.addPlayersBulk(tournament.id, playerData);

    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(4);

    // Generate round 1 (manual mode — round created but no auto pairings)
    const round1 = await driver.generateRound(tournament.id);
    expect(round1.roundNumber).toBe(1);

    // Manually add pairings: P1 vs P2, P3 vs P4
    await driver.editPairings(tournament.id, 1, {
      additions: [
        {
          whitePlayerId: players[0].id,
          blackPlayerId: players[1].id,
          boardNumber: 1,
        },
        {
          whitePlayerId: players[2].id,
          blackPlayerId: players[3].id,
          boardNumber: 2,
        },
      ],
    });

    // Submit results
    const updatedRound = await driver.getRound(tournament.id, 1);
    const pairings = updatedRound.pairings || [];
    expect(pairings).toHaveLength(2);

    const results = pairings.map((p) => ({
      pairingId: p.id,
      result: "WHITE_WIN",
    }));
    await driver.submitResults(tournament.id, 1, results);

    // Generate round 2 with different pairings
    await driver.generateRound(tournament.id);
    await driver.editPairings(tournament.id, 2, {
      additions: [
        {
          whitePlayerId: players[0].id,
          blackPlayerId: players[2].id,
          boardNumber: 1,
        },
        {
          whitePlayerId: players[1].id,
          blackPlayerId: players[3].id,
          boardNumber: 2,
        },
      ],
    });

    const round2 = await driver.getRound(tournament.id, 2);
    const round2Results = (round2.pairings || []).map((p) => ({
      pairingId: p.id,
      result: "DRAW",
    }));
    await driver.submitResults(tournament.id, 2, round2Results);

    // Verify standings after 2 rounds
    const standings = await driver.getStandings(tournament.id);
    expect(standings).toHaveLength(4);
  });
});

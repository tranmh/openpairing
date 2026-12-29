import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import {
  expectStandingsOrdered,
  expectAllPlayersPresent,
  expectValidTrf,
} from "../../helpers/assertions";

test.describe("Swiss Individual — Full Lifecycle", () => {
  test("8-player, 5-round Swiss tournament", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder().swiss().withRounds(5).build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("SWISS");

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // Act: run 5 rounds
    const rounds = await runTournament(
      driver,
      tournament.id,
      5,
      alternatingResults
    );

    // Assert: all rounds completed
    expect(rounds).toHaveLength(5);
    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
      expect(round.pairings!.length).toBeGreaterThan(0);
    }

    // Assert: final standings
    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 8);
    expectStandingsOrdered(standings);

    // Assert: intermediate standings (round 3) also work
    const standingsR3 = await driver.getStandings(tournament.id, 3);
    expectAllPlayersPresent(standingsR3, 8);
    expectStandingsOrdered(standingsR3);

    // Assert: exports
    const trf = await driver.exportTrf(tournament.id);
    expectValidTrf(trf, 8);

    const backup = await driver.exportBackup(tournament.id);
    expect(backup.version).toBe("1.1");
    expect((backup.players as unknown[]).length).toBe(8);
    expect((backup.rounds as unknown[]).length).toBe(5);
  });

  test("odd number of players — bye handling", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(7));

    // Act
    const round = await driver.generateRound(tournament.id);

    // Assert: exactly one bye pairing
    const byePairings = round.pairings!.filter((p) => !p.blackPlayerId);
    expect(byePairings).toHaveLength(1);

    // Submit results for real pairings only
    const results = round
      .pairings!.filter((p) => p.blackPlayerId)
      .map((p) => ({ pairingId: p.id, result: "WHITE_WIN" }));
    await driver.submitResults(tournament.id, 1, results);

    // Assert: standings include all 7 (including bye player)
    const standings = await driver.getStandings(tournament.id);
    expectAllPlayersPresent(standings, 7);
  });

  test("player CRUD: add, update, delete", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    // Act & Assert: add
    const player = await driver.addPlayer(tournament.id, {
      name: "Test Player",
      ratingNational: 2100,
    });
    expect(player.name).toBe("Test Player");
    expect(player.ratingNational).toBe(2100);

    // Act & Assert: update
    const updated = await driver.updatePlayer(tournament.id, player.id, {
      name: "Updated Player",
      ratingNational: 2200,
    });
    expect(updated.name).toBe("Updated Player");
    expect(updated.ratingNational).toBe(2200);

    // Act & Assert: delete
    await driver.deletePlayer(tournament.id, player.id);
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(0);
  });

  test("forfeit results are recorded correctly", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder().swiss().withRounds(1).build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const round = await driver.generateRound(tournament.id);
    const pairings = round.pairings!.filter((p) => p.blackPlayerId);

    // Act: submit forfeit results
    const results = [
      { pairingId: pairings[0].id, result: "WHITE_WIN_FORFEIT" },
      { pairingId: pairings[1].id, result: "DOUBLE_FORFEIT" },
    ];
    await driver.submitResults(tournament.id, 1, results);

    // Assert
    const completed = await driver.getRound(tournament.id, 1);
    const p1 = completed.pairings!.find((p) => p.id === pairings[0].id);
    const p2 = completed.pairings!.find((p) => p.id === pairings[1].id);
    expect(p1?.result).toBe("WHITE_WIN_FORFEIT");
    expect(p2?.result).toBe("DOUBLE_FORFEIT");
  });
});

import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { generateTeams } from "../../data/team-builder";
import { teamAlternatingResults } from "../../data/result-generators";
import { runTeamTournament } from "../../helpers/tournament-runner";

test.describe("Swiss Team — Full Lifecycle", () => {
  test("4 teams × 4 boards, 3 rounds", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder()
      .swissTeam(4)
      .withRounds(3)
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("SWISS_TEAM");

    await driver.addPlayersBulk(tournament.id, generatePlayers(16));
    const players = await driver.getPlayers(tournament.id);

    const teamSetups = generateTeams(4, 4, players);
    for (const setup of teamSetups) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(tournament.id, team.id, setup.memberAssignments);
    }

    // Act
    const rounds = await runTeamTournament(
      driver,
      tournament.id,
      3,
      teamAlternatingResults
    );

    // Assert
    expect(rounds).toHaveLength(3);
    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }

    const standings = await driver.getStandings(tournament.id);
    expect(standings.length).toBe(4);
  });

  test("odd number of teams — bye handling", async ({ driver }) => {
    // Arrange: 3 teams, one gets a bye each round
    const config = new TournamentBuilder()
      .swissTeam(2)
      .withRounds(2)
      .build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(6));
    const players = await driver.getPlayers(tournament.id);

    const teamSetups = generateTeams(3, 2, players);
    for (const setup of teamSetups) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(tournament.id, team.id, setup.memberAssignments);
    }

    // Act
    const round = await driver.generateRound(tournament.id);

    // Assert: one team pairing is a bye (awayTeam is null)
    const teamPairings = round.teamPairings || [];
    const byeTeamPairings = teamPairings.filter((tp) => !tp.awayTeam);
    expect(byeTeamPairings).toHaveLength(1);

    // Submit results for non-bye pairings
    const boardResults = teamPairings
      .filter((tp) => tp.awayTeam)
      .flatMap((tp) =>
        tp.boardPairings
          .filter((bp) => bp.blackPlayerId)
          .map((bp) => ({ boardPairingId: bp.id, result: "WHITE_WIN" }))
      );
    await driver.submitBoardResults(tournament.id, 1, boardResults);
  });

  test("team CRUD: update and delete", async ({ driver }) => {
    // Arrange
    const config = new TournamentBuilder().swissTeam(2).withRounds(1).build();
    const tournament = await driver.createTournament(config);

    const team = await driver.createTeam(tournament.id, {
      name: "Original Name",
      shortName: "ON",
    });

    // Act & Assert: update
    const updated = await driver.updateTeam(tournament.id, team.id, {
      name: "New Name",
      shortName: "NN",
    });
    expect(updated.name).toBe("New Name");

    // Act & Assert: delete
    await driver.deleteTeam(tournament.id, team.id);
    const teams = await driver.getTeams(tournament.id);
    expect(teams).toHaveLength(0);
  });
});

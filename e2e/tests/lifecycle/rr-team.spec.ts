import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { generateTeams } from "../../data/team-builder";
import { teamAlternatingResults } from "../../data/result-generators";
import { submitBoardResultsForRounds } from "../../helpers/tournament-runner";

test.describe("Round Robin Team — Full Lifecycle", () => {
  test("3 teams × 2 boards", async ({ driver }) => {
    // 1. Create RR team tournament
    const config = new TournamentBuilder()
      .rrTeam(2)
      .withRounds(2) // 3 teams => 2 rounds (RR)
      .build();
    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("RR_TEAM");

    // 2. Add 6 players
    const playerData = generatePlayers(6);
    await driver.addPlayersBulk(tournament.id, playerData);
    const players = await driver.getPlayers(tournament.id);

    // 3. Create 3 teams, 2 players each
    const teamSetups = generateTeams(3, 2, players);
    for (const setup of teamSetups) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(
        tournament.id,
        team.id,
        setup.memberAssignments
      );
    }

    // 4. Generate all rounds (RR generates all at once)
    await driver.generateRound(tournament.id);

    // 5. Submit board results for each round
    const rounds = await submitBoardResultsForRounds(
      driver,
      tournament.id,
      2,
      teamAlternatingResults
    );
    expect(rounds).toHaveLength(2);

    for (const round of rounds) {
      expect(round.status).toBe("COMPLETED");
    }

    // 6. Verify team standings
    const standings = await driver.getStandings(tournament.id);
    expect(standings.length).toBe(3);
  });
});

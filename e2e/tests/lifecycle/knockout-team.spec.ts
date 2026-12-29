import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";

test.describe("Knockout Team", () => {
  test("teams API works for KNOCKOUT_TEAM tournaments", async ({ driver }) => {
    const config = new TournamentBuilder()
      .knockout({ bracketFormat: "SINGLE_ELIMINATION" })
      .withRounds(2)
      .build();
    // Override type to KNOCKOUT_TEAM
    (config as Record<string, unknown>).type = "KNOCKOUT_TEAM";
    (config as Record<string, unknown>).boardCount = 2;

    const tournament = await driver.createTournament(config);
    expect(tournament.type).toBe("KNOCKOUT_TEAM");

    // Add players
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    // Create teams — should work for KNOCKOUT_TEAM
    const team1 = await driver.createTeam(tournament.id, {
      name: "Team Alpha",
      shortName: "ALP",
    });
    expect(team1.name).toBe("Team Alpha");

    await driver.createTeam(tournament.id, {
      name: "Team Beta",
      shortName: "BET",
    });

    // List teams
    const teams = await driver.getTeams(tournament.id);
    expect(teams).toHaveLength(2);
  });
});

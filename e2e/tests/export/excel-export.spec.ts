import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";

test.describe("Excel Export", () => {
  test("exports Excel file with standings", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    await runTournament(driver, tournament.id, 3, alternatingResults);

    // Request standings Excel export
    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/export/excel?type=standings`
    );
    expect(res.status).toBe(200);
  });

  test("exports Excel file with starting-rank list", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/export/excel?type=starting-rank`
    );
    expect(res.status).toBe(200);
  });
});

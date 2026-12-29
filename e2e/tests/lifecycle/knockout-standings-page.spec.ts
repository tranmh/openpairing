import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { allWhiteWins } from "../../data/result-generators";
import type { TournamentDriver, RoundData } from "../../drivers/tournament-driver";

async function generateKoRound(
  driver: TournamentDriver,
  tid: string
): Promise<RoundData> {
  const created = await driver.generateRound(tid);
  return driver.getRound(tid, created.roundNumber);
}

test.describe("Knockout — Dashboard Standings", () => {
  test("dashboard standings page uses KO standings (not Swiss)", async ({
    driver,
  }) => {
    const config = new TournamentBuilder()
      .knockout()
      .withRounds(2)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Play 2 rounds (semifinal + final)
    const r1 = await generateKoRound(driver, tournament.id);
    await driver.submitResults(tournament.id, 1, allWhiteWins(r1.pairings!));
    const r2 = await generateKoRound(driver, tournament.id);
    await driver.submitResults(tournament.id, 2, allWhiteWins(r2.pairings!));

    // KO API standings: every entrant, losers ranked by elimination round,
    // the player still in at rank 1 (altbach-day FINDING-30: the winner is
    // listed before the bracket is closed, too).
    const standings = await driver.getStandings(tournament.id);
    expect(standings).toBeDefined();
    expect(standings.length).toBe(4);

    // Ranks follow the KO pattern: champion=1, finalist=2, semifinalists=3
    const ranks = standings.map((s) => s.rank).sort((a, b) => a - b);
    expect(ranks).toEqual([1, 2, 3, 3]);
  });
});

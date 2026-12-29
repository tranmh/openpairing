import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";

test.describe("Prize Configuration", () => {
  test("CRUD prizes", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    // Set prizes
    await driver.setPrizes(tournament.id, [
      { place: 1, amount: 500 },
      { place: 2, amount: 300 },
      { place: 3, amount: 100 },
    ]);

    // Retrieve and verify
    const prizes = (await driver.getPrizes(tournament.id)) as {
      place: number;
      amount: number;
    }[];
    expect(prizes).toHaveLength(3);
    expect(prizes[0].amount).toBe(500);
    expect(prizes[1].amount).toBe(300);
    expect(prizes[2].amount).toBe(100);

    // Update prizes
    await driver.setPrizes(tournament.id, [
      { place: 1, amount: 1000 },
      { place: 2, amount: 500 },
    ]);

    const updated = (await driver.getPrizes(tournament.id)) as {
      place: number;
      amount: number;
    }[];
    expect(updated).toHaveLength(2);
    expect(updated[0].amount).toBe(1000);
  });
});

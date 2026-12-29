import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";

test.describe("Category Configuration", () => {
  test("AGE and RATING categories", async ({ driver }) => {
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    // Add players with different birth dates and ratings
    const players = [
      PlayerBuilder.create(1).withRating(2400).withBirthDate("2010-01-01").build(),
      PlayerBuilder.create(2).withRating(2200).withBirthDate("2008-06-15").build(),
      PlayerBuilder.create(3).withRating(1800).withBirthDate("2005-03-20").build(),
      PlayerBuilder.create(4).withRating(1500).withBirthDate("2000-11-30").build(),
    ];
    await driver.addPlayersBulk(tournament.id, players);

    // Set AGE category (U18: birth year >= 2008)
    await driver.setCategories(tournament.id, [
      { type: "AGE", name: "U18", maxValue: 2008, priority: 1 },
      { type: "RATING", name: "U2000", maxValue: 2000, priority: 2 },
    ]);

    const categories = await driver.getCategories(tournament.id);
    expect(categories).toHaveLength(2);
  });
});

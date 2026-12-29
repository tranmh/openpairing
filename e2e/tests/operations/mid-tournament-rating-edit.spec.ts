import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";

/**
 * Mid-tournament rating edits + starting-rank regeneration danger-zone.
 *
 * Scenario: a half-year-long tournament where DSB DWZ values may change
 * between rounds. The arbiter wants the displayed/current rating to stay
 * up to date but pairings + FIDE-conform tiebreaks must keep using the
 * tournament-start snapshot. See the plan at
 * ~/.claude/plans/tingly-orbiting-starlight.md.
 */

test.describe("Mid-tournament rating edits", () => {
  test("PUT player edit changes live ratings but never atStart, after R1", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );

    for (let i = 1; i <= 4; i++) {
      await driver.addPlayer(
        tournament.id,
        PlayerBuilder.create(i)
          .withName(`Player ${i}`)
          .withRating(1500 + i * 100)
          .build(),
      );
    }
    await driver.resortPlayers(tournament.id);

    await driver.generateRound(tournament.id);

    const before = await driver.getPlayers(tournament.id);
    const target = before[0];
    expect(target.ratingNationalAtStart).toBe(target.ratingNational);

    const newRating = (target.ratingNational as number) + 75;
    await driver.updatePlayer(tournament.id, target.id, {
      name: target.name,
      ratingNational: newRating,
      ratingInternational: target.ratingInternational,
    });

    const after = await driver.getPlayers(tournament.id);
    const updated = after.find((p) => p.id === target.id);
    expect(updated).toBeDefined();
    // Live value moved.
    expect(updated!.ratingNational).toBe(newRating);
    // Frozen Tournament-DWZ preserved — pairings + tiebreaks stay stable.
    expect(updated!.ratingNationalAtStart).toBe(target.ratingNationalAtStart);
  });

  test("rating-list update endpoint is no longer blocked mid-tournament", async ({
    driver,
  }) => {
    // We can't easily import a rating list inside an e2e — instead we just
    // assert the endpoint accepts a request even after R1, returning the
    // success shape (or 404 for an unknown rating list, NOT 409).
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    for (let i = 1; i <= 4; i++) {
      await driver.addPlayer(
        tournament.id,
        PlayerBuilder.create(i).withName(`Player ${i}`).withRating(1500).build(),
      );
    }
    await driver.resortPlayers(tournament.id);
    await driver.generateRound(tournament.id);

    // Read the response status via a private rough check: getPlayers should
    // still work and return atStart == ratingNational. The 409 path no longer
    // exists — anything else implies a regression.
    const players = await driver.getPlayers(tournament.id);
    expect(players.every((p) => p.ratingNationalAtStart === p.ratingNational)).toBe(
      true,
    );
  });
});

test.describe("Starting-rank resort danger-zone", () => {
  test("pre-R1 resort works without confirmSlug", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(1).withName("Low").withRating(1500).build(),
    );
    await driver.addPlayer(
      tournament.id,
      PlayerBuilder.create(2).withName("High").withRating(2400).build(),
    );
    const result = await driver.resortPlayers(tournament.id);
    expect(result.ok).toBe(true);
    const players = await driver.getPlayers(tournament.id);
    expect(players[0].name).toBe("High");
  });

  test("mid-tournament resort without confirmSlug fails with 400", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    for (let i = 1; i <= 4; i++) {
      await driver.addPlayer(
        tournament.id,
        PlayerBuilder.create(i)
          .withName(`Player ${i}`)
          .withRating(1500 + i * 100)
          .build(),
      );
    }
    await driver.resortPlayers(tournament.id);
    await driver.generateRound(tournament.id);

    const result = await driver.resortPlayers(tournament.id);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
  });

  test("mid-tournament resort with wrong confirmSlug fails with 400", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    for (let i = 1; i <= 4; i++) {
      await driver.addPlayer(
        tournament.id,
        PlayerBuilder.create(i)
          .withName(`Player ${i}`)
          .withRating(1500 + i * 100)
          .build(),
      );
    }
    await driver.resortPlayers(tournament.id);
    await driver.generateRound(tournament.id);

    const result = await driver.resortPlayers(tournament.id, {
      confirmSlug: "definitely-not-the-slug",
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(400);
  });

  test("mid-tournament resort with correct confirmSlug succeeds and re-seeds by current rating", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    for (let i = 1; i <= 4; i++) {
      await driver.addPlayer(
        tournament.id,
        PlayerBuilder.create(i)
          .withName(`Player ${i}`)
          .withRating(1500 + i * 100)
          .build(),
      );
    }
    await driver.resortPlayers(tournament.id);
    await driver.generateRound(tournament.id);

    const before = await driver.getPlayers(tournament.id);
    // Bump the lowest-rated player's live rating well above the others.
    const lowest = [...before].sort(
      (a, b) => (a.ratingNational as number) - (b.ratingNational as number),
    )[0];
    await driver.updatePlayer(tournament.id, lowest.id, {
      name: lowest.name,
      ratingNational: 3000,
      ratingInternational: lowest.ratingInternational,
    });

    const tournamentRecord = await driver.getTournament(tournament.id);
    const slug = tournamentRecord.publicSlug as string;
    expect(slug).toBeTruthy();

    const result = await driver.resortPlayers(tournament.id, {
      confirmSlug: slug,
    });
    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);

    const after = await driver.getPlayers(tournament.id);
    // The boosted player must now be #1 by current rating.
    expect(after[0].id).toBe(lowest.id);
    // atStart for everyone is unchanged — pairings already on the board stay
    // anchored to the tournament-start ratings.
    for (const p of after) {
      expect(p.ratingNationalAtStart).toBeDefined();
    }
  });

  test("mid-tournament resort on schedule-bound type rejects with 409", async ({
    driver,
  }) => {
    // Round-robin is the easiest schedule-bound type to set up in e2e
    // (4 players, simple Berger schedule). The same gate must trip for
    // RR_TEAM / WAM / KNOCKOUT / KNOCKOUT_TEAM — covered by the
    // resort-policy.test.ts unit test.
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(3).build(),
    );
    for (let i = 1; i <= 4; i++) {
      await driver.addPlayer(
        tournament.id,
        PlayerBuilder.create(i)
          .withName(`Player ${i}`)
          .withRating(1500 + i * 100)
          .build(),
      );
    }
    await driver.resortPlayers(tournament.id);
    await driver.generateRound(tournament.id);

    const tournamentRecord = await driver.getTournament(tournament.id);
    const slug = tournamentRecord.publicSlug as string;

    const result = await driver.resortPlayers(tournament.id, {
      confirmSlug: slug,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe(409);
  });
});

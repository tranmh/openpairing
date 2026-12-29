import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder, generatePlayers } from "../../../data/player-builder";

/**
 * Players B — manual add / edit / delete / list / bulk import.
 *
 * The "deactivate" + "reorder" piece in the plan maps to PUT player.active
 * and POST /players/resort respectively. We test both. KO/team-specific
 * lifecycle is exercised in lifecycle/ specs.
 */

test.describe("Arbiter players — manual add/edit/delete", () => {
  test("add player → list reflects new player", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const before = await driver.getPlayers(t.id);
    expect(before).toHaveLength(0);

    const created = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Alice").withRating(2100).build(),
    );
    expect(created.name).toBe("Alice");
    expect(created.ratingNational).toBe(2100);

    const after = await driver.getPlayers(t.id);
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(created.id);
  });

  test("update player rating", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const player = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Bob").withRating(1900).build(),
    );

    const updated = await driver.updatePlayer(t.id, player.id, {
      name: "Bob",
      ratingNational: 2050,
    });
    expect(updated.ratingNational).toBe(2050);
  });

  test("delete player removes from list", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const player = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Carol").build(),
    );
    await driver.deletePlayer(t.id, player.id);
    const after = await driver.getPlayers(t.id);
    expect(after).toHaveLength(0);
  });

  test("deactivate player via PATCH active=false", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const player = await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Dave").build(),
    );

    // The PUT route validates the full player schema (no `active` field);
    // toggling active is a separate PATCH that whitelists `active` + `group`.
    // See src/app/api/tournaments/[id]/players/[playerId]/route.ts.
    const res = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${t.id}/players/${player.id}`,
      { active: false },
    );
    expect(res.status).toBe(200);
    expect((res.body as { active: boolean }).active).toBe(false);

    const refreshed = await driver.getPlayers(t.id);
    expect(refreshed.find((p) => p.id === player.id)?.active).toBe(false);
  });

  test("resort by rating reassigns starting ranks", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    // Add deliberately out-of-rating-order — the API assigns startingRank in
    // insertion order, so we expect 1=2200, 2=1800, 3=2400 initially.
    await driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("P1").withRating(2200).build(),
    );
    await driver.addPlayer(
      t.id,
      PlayerBuilder.create(2).withName("P2").withRating(1800).build(),
    );
    await driver.addPlayer(
      t.id,
      PlayerBuilder.create(3).withName("P3").withRating(2400).build(),
    );

    const fetched = await driver.getTournament(t.id);
    const slug = fetched.publicSlug as string;

    const result = await driver.resortPlayers(t.id, { confirmSlug: slug });
    expect(result.ok).toBe(true);

    // After resort, descending rating ordering: 2400, 2200, 1800.
    const sorted = await driver.getPlayers(t.id);
    sorted.sort((a, b) => a.startingRank - b.startingRank);
    const ratings = sorted.map((p) => p.ratingNational);
    expect(ratings[0]).toBeGreaterThanOrEqual(ratings[1]);
    expect(ratings[1]).toBeGreaterThanOrEqual(ratings[2]);
  });
});

test.describe("Arbiter players — bulk import", () => {
  test("bulk import inserts N players", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );

    const result = await driver.addPlayersBulk(t.id, generatePlayers(8));
    expect(result.imported).toBe(8);

    const players = await driver.getPlayers(t.id);
    expect(players).toHaveLength(8);
  });
});

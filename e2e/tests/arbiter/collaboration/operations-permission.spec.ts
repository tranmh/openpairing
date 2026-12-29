import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder, generatePlayers } from "../../../data/player-builder";
import { getUserIdByEmail } from "../../../helpers/db-admin";

/**
 * Collaboration C — OPERATIONS permission boundary.
 *
 * OPERATIONS collaborators have day-of-event powers (run rounds, enter
 * results, manage players, approve registrations) but cannot edit the
 * tournament's structural config (settings, tiebreaks, categories,
 * forbidden pairs, prizes, copy/split, schedule, restore, layouts —
 * everything gated by requireConfigPermission).
 */

test.describe("Collaboration — OPERATIONS permission boundary", () => {
  test("OPERATIONS can manage players + generate rounds + enter results", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "OPERATIONS" },
    );

    // Players: add via OPERATIONS
    const player = await second.driver.addPlayer(
      t.id,
      PlayerBuilder.create(1).withName("Op Player").build(),
    );
    expect(player.id).toBeTruthy();

    // Players: bulk-add the rest
    const bulk = await second.driver.addPlayersBulk(t.id, generatePlayers(5));
    expect(bulk.imported).toBe(5);

    // Resort: players are added in insertion order, but pairing requires
    // them to be sorted by rating descending. The resort endpoint also
    // must work for OPERATIONS — confirm via confirmSlug ack.
    const fetched = await second.driver.getTournament(t.id);
    const slug = fetched.publicSlug as string;
    const sorted = await second.driver.resortPlayers(t.id, {
      confirmSlug: slug,
    });
    expect(sorted.ok).toBe(true);

    // Rounds: generate
    const round = await second.driver.generateRound(t.id);
    expect(round.roundNumber).toBe(1);

    // Results: submit
    const realPairings = (round.pairings || []).filter((p) => p.blackPlayerId);
    const results = realPairings.map((p) => ({
      pairingId: p.id,
      result: "WHITE_WIN" as const,
    }));
    const completed = await second.driver.submitResults(t.id, 1, results);
    expect(completed.status).toBe("COMPLETED");
  });

  test("OPERATIONS cannot edit tournament settings (403)", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "OPERATIONS" },
    );

    // Reuse the merge logic the api-driver applies internally so the body
    // includes the full schema; the OPERATIONS guard fires before validation.
    const current = await second.driver.getTournament(t.id);
    const body: Record<string, unknown> = { ...current, name: "renamed" };
    for (const k of Object.keys(body)) if (body[k] === null) delete body[k];

    const res = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}`,
      body,
    );
    expect(res.status).toBe(403);
  });

  test("OPERATIONS cannot edit tiebreaks / categories / prizes / forbidden-pairs (403)", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "OPERATIONS" },
    );

    // All four config endpoints share the requireConfigPermission guard.
    const tiebreaks = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/tiebreaks`,
      { tiebreaks: [{ type: "POINTS", priority: 1 }] },
    );
    expect(tiebreaks.status).toBe(403);

    const cats = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/categories`,
      { categories: [] },
    );
    expect(cats.status).toBe(403);

    const prizes = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/prizes`,
      { prizes: [] },
    );
    expect(prizes.status).toBe(403);

    const forbidden = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/forbidden-pairs`,
      { pairs: [] },
    );
    expect(forbidden.status).toBe(403);
  });

  test("OPERATIONS cannot manage collaborators (owner-only)", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const secondUserId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: secondUserId, permission: "OPERATIONS" },
    );

    const third = await arbiterFactory();
    const thirdUserId = await getUserIdByEmail(third.email);

    const addAttempt = await second.driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: thirdUserId, permission: "OPERATIONS" },
    );
    expect(addAttempt.status).toBe(403);
  });
});

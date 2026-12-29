import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

/**
 * Swiss subgroups — docs/plans/swiss-subgroup-pairing-preference.md.
 *
 * Subgroup CRUD + member assignment, plus the pairing behavior: point-tied
 * players prefer opponents from their own subgroup (soft post-engine pass,
 * individual Swiss + bbpPairings only).
 */

/** Create a Swiss tournament with 8 rated players, ratings descending. */
async function swissWithPlayers(
  driver: TournamentDriver,
  engine: "BBP_PAIRINGS" | "JAVAFO" = "BBP_PAIRINGS",
) {
  const tournament = await driver.createTournament(
    new TournamentBuilder().swiss().withRounds(7).withEngine(engine).build(),
  );
  await driver.addPlayersBulk(tournament.id, generatePlayers(8));
  const players = await driver.getPlayers(tournament.id);
  // startingRank ascending = rating descending (generatePlayers spreads down)
  players.sort((a, b) => (a.startingRank as number) - (b.startingRank as number));
  return { tournament, players };
}

test.describe("Subgroup CRUD API", () => {
  test("create, list, rename, delete lifecycle", async ({ driver }) => {
    const { tournament } = await swissWithPlayers(driver);

    const created = await driver.createSubgroup(tournament.id, "Gruppe Nord");
    expect(created.name).toBe("Gruppe Nord");

    await driver.createSubgroup(tournament.id, "Gruppe Süd");
    let list = await driver.getSubgroups(tournament.id);
    expect(list.map((s) => s.name)).toEqual(["Gruppe Nord", "Gruppe Süd"]);

    const renamed = await driver.renameSubgroup(
      tournament.id,
      created.id,
      "Gruppe West",
    );
    expect(renamed.name).toBe("Gruppe West");

    await driver.deleteSubgroup(tournament.id, created.id);
    list = await driver.getSubgroups(tournament.id);
    expect(list.map((s) => s.name)).toEqual(["Gruppe Süd"]);
  });

  test("duplicate name within a tournament is a 409 conflict", async ({
    driver,
    request,
  }) => {
    const { tournament } = await swissWithPlayers(driver);
    await driver.createSubgroup(tournament.id, "Gruppe A");

    const res = await request.post(
      `/api/tournaments/${tournament.id}/subgroups`,
      { data: { name: "Gruppe A" } },
    );
    expect(res.status()).toBe(409);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  test("empty name is rejected with 400 + details", async ({
    driver,
    request,
  }) => {
    const { tournament } = await swissWithPlayers(driver);
    const res = await request.post(
      `/api/tournaments/${tournament.id}/subgroups`,
      { data: { name: "   " } },
    );
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.details).toBeTruthy();
  });

  test("unauthenticated requests are rejected", async ({
    playwright,
    driver,
  }) => {
    const { tournament } = await swissWithPlayers(driver);
    const anon = await playwright.request.newContext({
      baseURL: process.env.BASE_URL || "http://localhost:3000",
      extraHTTPHeaders: { Accept: "application/json" },
    });
    const res = await anon.post(`/api/tournaments/${tournament.id}/subgroups`, {
      data: { name: "Gruppe X" },
    });
    expect(res.status()).toBe(401);
    await anon.dispose();
  });

  test("a foreign arbiter cannot create subgroups (403)", async ({
    driver,
    arbiterFactory,
  }) => {
    const { tournament } = await swissWithPlayers(driver);
    const other = await arbiterFactory();
    await expect(
      other.driver.createSubgroup(tournament.id, "Fremd"),
    ).rejects.toThrow(/HTTP 40[13]/);
  });
});

test.describe("Subgroup member assignment", () => {
  test("bulk member replace assigns and unassigns players", async ({
    driver,
  }) => {
    const { tournament, players } = await swissWithPlayers(driver);
    const subgroup = await driver.createSubgroup(tournament.id, "Gruppe A");

    const firstTwo = players.slice(0, 2).map((p) => p.id);
    let updated = await driver.setSubgroupMembers(
      tournament.id,
      subgroup.id,
      firstTwo,
    );
    expect((updated.players ?? []).map((p) => p.id).sort()).toEqual(
      [...firstTwo].sort(),
    );

    // Replace with a different set: player 3 in, player 1 out.
    const nextTwo = [players[1].id, players[2].id];
    updated = await driver.setSubgroupMembers(
      tournament.id,
      subgroup.id,
      nextTwo,
    );
    expect((updated.players ?? []).map((p) => p.id).sort()).toEqual(
      [...nextTwo].sort(),
    );

    const refreshed = await driver.getPlayers(tournament.id);
    const byId = new Map(refreshed.map((p) => [p.id, p]));
    expect((byId.get(players[0].id) as { subgroupId?: string | null }).subgroupId).toBeNull();
    expect((byId.get(players[1].id) as { subgroupId?: string | null }).subgroupId).toBe(subgroup.id);
  });

  test("a player id from another tournament is rejected with 400", async ({
    driver,
    request,
  }) => {
    const { tournament } = await swissWithPlayers(driver);
    const other = await swissWithPlayers(driver);
    const subgroup = await driver.createSubgroup(tournament.id, "Gruppe A");

    const res = await request.put(
      `/api/tournaments/${tournament.id}/subgroups/${subgroup.id}/players`,
      { data: { playerIds: [other.players[0].id] } },
    );
    expect(res.status()).toBe(400);
  });

  test("per-player PATCH assigns, moves between groups, and unassigns", async ({
    driver,
    request,
  }) => {
    const { tournament, players } = await swissWithPlayers(driver);
    const groupA = await driver.createSubgroup(tournament.id, "Gruppe A");
    const groupB = await driver.createSubgroup(tournament.id, "Gruppe B");
    const player = players[0];

    const assign = await request.patch(
      `/api/tournaments/${tournament.id}/players/${player.id}`,
      { data: { subgroupId: groupA.id } },
    );
    expect(assign.status()).toBe(200);
    expect((await assign.json()).subgroupId).toBe(groupA.id);

    const move = await request.patch(
      `/api/tournaments/${tournament.id}/players/${player.id}`,
      { data: { subgroupId: groupB.id } },
    );
    expect((await move.json()).subgroupId).toBe(groupB.id);

    const unassign = await request.patch(
      `/api/tournaments/${tournament.id}/players/${player.id}`,
      { data: { subgroupId: null } },
    );
    expect((await unassign.json()).subgroupId).toBeNull();
  });

  test("PATCH with a subgroup of another tournament is a 404", async ({
    driver,
    request,
  }) => {
    const { tournament, players } = await swissWithPlayers(driver);
    const other = await swissWithPlayers(driver);
    const foreign = await driver.createSubgroup(other.tournament.id, "Fremd");

    const res = await request.patch(
      `/api/tournaments/${tournament.id}/players/${players[0].id}`,
      { data: { subgroupId: foreign.id } },
    );
    expect(res.status()).toBe(404);
  });

  test("deleting a subgroup unassigns its members", async ({ driver }) => {
    const { tournament, players } = await swissWithPlayers(driver);
    const subgroup = await driver.createSubgroup(tournament.id, "Gruppe A");
    await driver.setSubgroupMembers(tournament.id, subgroup.id, [
      players[0].id,
      players[1].id,
    ]);

    await driver.deleteSubgroup(tournament.id, subgroup.id);

    const refreshed = await driver.getPlayers(tournament.id);
    for (const p of refreshed) {
      expect((p as { subgroupId?: string | null }).subgroupId).toBeNull();
    }
  });
});

test.describe("Subgroup pairing preference", () => {
  /**
   * Round-1 Dutch pairing splits the field into top half vs bottom half
   * (1v5, 2v6, 3v7, 4v8 for 8 players) — with subgroup A = seeds 1-4 and
   * subgroup B = seeds 5-8, EVERY engine pairing crosses the groups. The
   * soft pass must re-match all four boards into same-subgroup pairs.
   */
  test("bbpPairings: point-tied players are re-matched within their subgroup", async ({
    driver,
  }) => {
    const { tournament, players } = await swissWithPlayers(driver, "BBP_PAIRINGS");
    const groupA = await driver.createSubgroup(tournament.id, "Gruppe A");
    const groupB = await driver.createSubgroup(tournament.id, "Gruppe B");
    const topHalf = players.slice(0, 4).map((p) => p.id);
    const bottomHalf = players.slice(4).map((p) => p.id);
    await driver.setSubgroupMembers(tournament.id, groupA.id, topHalf);
    await driver.setSubgroupMembers(tournament.id, groupB.id, bottomHalf);

    const round = await driver.generateRound(tournament.id);
    expect(round.roundNumber).toBe(1);
    const pairings = await driver.getPairings(tournament.id, 1);
    const games = pairings.filter((p) => p.blackPlayerId);
    expect(games.length).toBe(4);

    const groupOf = new Map<string, string>();
    for (const id of topHalf) groupOf.set(id, "A");
    for (const id of bottomHalf) groupOf.set(id, "B");
    for (const g of games) {
      expect(groupOf.get(g.whitePlayerId)).toBe(
        groupOf.get(g.blackPlayerId as string),
      );
    }
    // Both groups actually play internally (2 boards each).
    const aBoards = games.filter((g) => groupOf.get(g.whitePlayerId) === "A");
    expect(aBoards.length).toBe(2);
  });

  test("unassigned players never block the preference for assigned ones", async ({
    driver,
  }) => {
    const { tournament, players } = await swissWithPlayers(driver, "BBP_PAIRINGS");
    const groupA = await driver.createSubgroup(tournament.id, "Gruppe A");
    // Only seeds 1 and 5 share a subgroup — round 1 pairs 1v5 anyway, but
    // the pass must not corrupt the round for the 6 unassigned players.
    await driver.setSubgroupMembers(tournament.id, groupA.id, [
      players[0].id,
      players[4].id,
    ]);

    await driver.generateRound(tournament.id);
    const pairings = await driver.getPairings(tournament.id, 1);
    const games = pairings.filter((p) => p.blackPlayerId);
    expect(games.length).toBe(4);
    const seen = new Set(
      games.flatMap((g) => [g.whitePlayerId, g.blackPlayerId as string]),
    );
    expect(seen.size).toBe(8);
    // The two assigned players meet (they were tied and pairable).
    const pairOfSeed1 = games.find(
      (g) =>
        g.whitePlayerId === players[0].id || g.blackPlayerId === players[0].id,
    );
    expect(
      [pairOfSeed1?.whitePlayerId, pairOfSeed1?.blackPlayerId].includes(
        players[4].id,
      ),
    ).toBe(true);
  });

  test("JaVaFo tournaments do not apply the preference", async ({ driver }) => {
    const { tournament, players } = await swissWithPlayers(driver, "JAVAFO");
    const groupA = await driver.createSubgroup(tournament.id, "Gruppe A");
    const groupB = await driver.createSubgroup(tournament.id, "Gruppe B");
    await driver.setSubgroupMembers(
      tournament.id,
      groupA.id,
      players.slice(0, 4).map((p) => p.id),
    );
    await driver.setSubgroupMembers(
      tournament.id,
      groupB.id,
      players.slice(4).map((p) => p.id),
    );

    await driver.generateRound(tournament.id);
    const pairings = await driver.getPairings(tournament.id, 1);
    const games = pairings.filter((p) => p.blackPlayerId);
    expect(games.length).toBe(4);

    // Pure Dutch round 1 pairs top half vs bottom half — every board
    // crosses the subgroups when they mirror the halves.
    const topHalf = new Set(players.slice(0, 4).map((p) => p.id));
    for (const g of games) {
      expect(topHalf.has(g.whitePlayerId)).not.toBe(
        topHalf.has(g.blackPlayerId as string),
      );
    }
  });
});

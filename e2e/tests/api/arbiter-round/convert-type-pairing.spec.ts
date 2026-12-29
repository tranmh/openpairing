import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import type { PairingData, TournamentDriver } from "../../../drivers/tournament-driver";

/**
 * Arbiter report: a Swiss tournament converted to round-robin before round 1
 * (the "Convert" button, `PUT {action:"convertType"}`) still produced Swiss
 * pairings. POST /api/tournaments eagerly creates the implicit Stage, round
 * generation dispatches on that stage's pairing system, and the conversion
 * never touched it. Plan: docs/plans/convert-type-stage-sync.md (Part A).
 *
 * Part B: `targetType` converts into any type of the same family (individual:
 * SWISS, ROUND_ROBIN, WAM, KNOCKOUT; team: SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM);
 * the converted tournament must pair with the target system right away.
 */

type Stage = { index: number; pairingSystem: string; rounds: number };

async function convertType(driver: TournamentDriver, tid: string, targetType?: string) {
  const res = await driver.rawRequest("PUT", `/api/tournaments/${tid}`, {
    action: "convertType",
    ...(targetType ? { targetType } : {}),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Record<string, unknown>;
}

async function generate(driver: TournamentDriver, tid: string) {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

async function roundNumbers(driver: TournamentDriver, tid: string): Promise<number[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}`);
  expect(res.status).toBe(200);
  const rounds = (res.body as { roundsList: Array<{ roundNumber: number }> }).roundsList;
  return rounds.map((r) => r.roundNumber).sort((a, b) => a - b);
}

async function stages(driver: TournamentDriver, tid: string): Promise<Stage[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/stages`);
  expect(res.status).toBe(200);
  return (res.body as { stages: Stage[] }).stages;
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

test.describe("convertType before round 1 switches the pairing system", () => {
  test("SWISS -> ROUND_ROBIN with 6 players: one generate call creates the full 5-round Berger schedule", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(7).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));

    await convertType(driver, tournament.id);
    await generate(driver, tournament.id);

    // Round-robin generates every round at once; Swiss would create only one.
    expect(await roundNumbers(driver, tournament.id)).toEqual([1, 2, 3, 4, 5]);

    // Stage 0 mirrors the converted type.
    const [stage0] = await stages(driver, tournament.id);
    expect(stage0.index).toBe(0);
    expect(stage0.pairingSystem).toBe("ROUND_ROBIN");

    // Every pair of the 6 players meets exactly once across the 5 rounds.
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(6);
    const meetings = new Map<string, number>();
    for (let round = 1; round <= 5; round++) {
      const pairings: PairingData[] = await driver.getPairings(tournament.id, round);
      const games = pairings.filter((p) => p.blackPlayerId);
      expect(games, `round ${round} board count`).toHaveLength(3);
      for (const game of games) {
        const key = pairKey(game.whitePlayerId, game.blackPlayerId!);
        meetings.set(key, (meetings.get(key) ?? 0) + 1);
      }
    }
    expect(meetings.size).toBe((6 * 5) / 2);
    expect([...meetings.values()].every((n) => n === 1)).toBe(true);
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        expect(meetings.get(pairKey(players[i].id, players[j].id))).toBe(1);
      }
    }
  });

  test("ROUND_ROBIN -> SWISS with 6 players: generating creates exactly one round", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(5).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));

    await convertType(driver, tournament.id);
    await generate(driver, tournament.id);

    expect(await roundNumbers(driver, tournament.id)).toEqual([1]);

    const [stage0] = await stages(driver, tournament.id);
    expect(stage0.index).toBe(0);
    expect(stage0.pairingSystem).toBe("SWISS");
  });
});

test.describe("convertType with targetType: any type of the same family", () => {
  test("SWISS -> KNOCKOUT with 8 players: round 1 is a seeded bracket (1 v 8), not a Swiss round", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(7).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const converted = await convertType(driver, tournament.id, "KNOCKOUT");
    expect(converted).toMatchObject({
      type: "KNOCKOUT",
      koBracketFormat: "SINGLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGamesPerMatch: 1,
    });
    await generate(driver, tournament.id);

    expect(await roundNumbers(driver, tournament.id)).toEqual([1]);
    const round = await driver.getRound(tournament.id, 1);
    expect(round.koBracketType).toBe("WINNER");

    // Bracket seeding pairs the strongest with the weakest; a Dutch Swiss
    // round 1 would pair seed 1 with seed 5.
    const players = await driver.getPlayers(tournament.id);
    const byRating = [...players].sort((a, b) => b.ratingNational - a.ratingNational);
    const pairings = await driver.getPairings(tournament.id, 1);
    const games = pairings.filter((p) => p.blackPlayerId);
    expect(games).toHaveLength(4);
    const keys = new Set(games.map((g) => pairKey(g.whitePlayerId, g.blackPlayerId!)));
    expect(keys.has(pairKey(byRating[0].id, byRating[7].id))).toBe(true);

    const after = await driver.rawRequest("GET", `/api/tournaments/${tournament.id}`);
    expect((after.body as { koTotalRounds: number }).koTotalRounds).toBe(3);

    const [stage0] = await stages(driver, tournament.id);
    expect(stage0.pairingSystem).toBe("KNOCKOUT");
  });

  test("SWISS -> WAM with 8 players: groups drawn, the whole group phase is generated at once", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(7).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const converted = await convertType(driver, tournament.id, "WAM");
    expect(converted).toMatchObject({ type: "WAM" });

    // WAM pairs inside groups; the group draw is only offered for WAM.
    const draw = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/wam-groups`, {
      method: "SERPENTINE",
    });
    expect(draw.status, JSON.stringify(draw.body)).toBe(200);
    const players = await driver.getPlayers(tournament.id);
    const groupOf = new Map(players.map((p) => [p.id, p.group]));
    const groupSizes = new Map<string, number>();
    for (const p of players) {
      expect(p.group, `${p.name} has a group`).toBeTruthy();
      groupSizes.set(p.group!, (groupSizes.get(p.group!) ?? 0) + 1);
    }
    // Default group size: 4 (the creation default boardCount falls back to it).
    expect([...groupSizes.values()]).toEqual([4, 4]);

    await generate(driver, tournament.id);

    // Two groups of four: three rounds, all generated by one call.
    expect(await roundNumbers(driver, tournament.id)).toEqual([1, 2, 3]);
    for (let round = 1; round <= 3; round++) {
      const games = (await driver.getPairings(tournament.id, round)).filter((p) => p.blackPlayerId);
      expect(games, `round ${round}`).toHaveLength(4);
      for (const g of games) {
        expect(groupOf.get(g.whitePlayerId)).toBe(groupOf.get(g.blackPlayerId!));
      }
    }

    const [stage0] = await stages(driver, tournament.id);
    expect(stage0.pairingSystem).toBe("WAM");
  });

  test("SWISS_TEAM -> KNOCKOUT_TEAM with 4 teams: round 1 is a single-elimination team bracket", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swissTeam(2).withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    const players = await driver.getPlayers(tournament.id);
    for (const setup of generateTeams(4, 2, players)) {
      const team = await driver.createTeam(tournament.id, {
        name: setup.name,
        shortName: setup.shortName,
      });
      await driver.assignMembers(tournament.id, team.id, setup.memberAssignments);
    }

    const converted = await convertType(driver, tournament.id, "KNOCKOUT_TEAM");
    expect(converted).toMatchObject({
      type: "KNOCKOUT_TEAM",
      koBracketFormat: "SINGLE_ELIMINATION",
      boardCount: 2,
    });
    await generate(driver, tournament.id);

    expect(await roundNumbers(driver, tournament.id)).toEqual([1]);
    const round = await driver.getRound(tournament.id, 1);
    expect(round.koBracketType).toBe("WINNER");
    const matches = round.teamPairings ?? [];
    expect(matches).toHaveLength(2);
    // Seeded by average rating: Team A (strongest) meets Team D (weakest).
    const pairs = new Set(
      matches.map((m) => pairKey(m.homeTeam.name, m.awayTeam?.name ?? "BYE")),
    );
    expect(pairs).toEqual(new Set([pairKey("Team A", "Team D"), pairKey("Team B", "Team C")]));
    for (const m of matches) expect(m.boardPairings).toHaveLength(2);

    const after = await driver.rawRequest("GET", `/api/tournaments/${tournament.id}`);
    expect((after.body as { koTotalRounds: number }).koTotalRounds).toBe(2);

    const [stage0] = await stages(driver, tournament.id);
    expect(stage0.pairingSystem).toBe("KNOCKOUT_TEAM");
  });

  // A Swiss tournament can carry PENDING placeholder rounds before round 1 (a
  // player's bye request, a TRF import, a restored backup). Only the Swiss
  // generators reuse them; every other system creates its own round 1 and
  // would collide on (tournamentId, roundNumber).
  for (const target of ["ROUND_ROBIN", "KNOCKOUT", "WAM"] as const) {
    test(`SWISS with a PENDING placeholder round -> ${target}: round 1 still generates`, async ({
      driver,
    }) => {
      const source = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(5).build(),
      );
      await driver.addPlayersBulk(source.id, generatePlayers(8));
      const backup = await driver.exportBackup(source.id);
      backup.rounds = [{ roundNumber: 1, status: "PENDING", pairings: [] }];
      const { id } = await driver.importBackup(backup);

      await convertType(driver, id, target);
      if (target === "WAM") {
        const draw = await driver.rawRequest("POST", `/api/tournaments/${id}/wam-groups`, {
          method: "SERPENTINE",
        });
        expect(draw.status, JSON.stringify(draw.body)).toBe(200);
      }
      await generate(driver, id);

      const [stage0] = await stages(driver, id);
      expect(stage0.pairingSystem).toBe(target);
      const round1 = await driver.getRound(id, 1);
      expect(round1.status).toBe("PAIRED");
    });
  }

  test("SWISS -> SWISS_TEAM crosses the individual/team boundary: 400, type unchanged", async ({
    driver,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );

    const res = await driver.rawRequest("PUT", `/api/tournaments/${tournament.id}`, {
      action: "convertType",
      targetType: "SWISS_TEAM",
    });
    expect(res.status).toBe(400);

    const unchanged = await driver.getTournament(tournament.id);
    expect(unchanged.type).toBe("SWISS");
    const [stage0] = await stages(driver, tournament.id);
    expect(stage0.pairingSystem).toBe("SWISS");
  });
});


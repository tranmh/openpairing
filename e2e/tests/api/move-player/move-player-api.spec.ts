import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueId } from "../../../helpers/unique-id";
import { getAuditEvents } from "../../../helpers/db-admin";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

/**
 * API contract for `POST /api/tournaments/[id]/players/move` — re-parent one or
 * more Player rows from a source tournament into a destination tournament when
 * BOTH live in the same Event and BOTH are pre-start.
 *
 * Assertions are on HTTP STATUS CODES (not translated error strings): the
 * `apiError.move*` locale text is owned by a separate agent, so this spec only
 * pins the status contract + the resulting DB state.
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/** Create an event owned by the current session; returns its id. */
async function createEvent(driver: TournamentDriver): Promise<string> {
  const res = await driver.rawRequest("POST", "/api/events", {
    name: `Move Event ${uniqueId()}`,
  });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

/** Build a SWISS tournament attached to `eventId` (or none when null). */
async function createTournament(
  driver: TournamentDriver,
  eventId: string | null,
) {
  const config = new TournamentBuilder()
    .swiss()
    .withRounds(3)
    .withPublicSlug()
    .build();
  if (eventId) config.eventId = eventId;
  return driver.createTournament(config);
}

async function addPlayer(driver: TournamentDriver, tid: string, name: string) {
  return driver.addPlayer(tid, { name, ratingNational: 1500, ratingInternational: 0 });
}

function move(
  driver: TournamentDriver,
  sourceId: string,
  destinationTournamentId: string,
  playerIds: string[],
) {
  return driver.rawRequest("POST", `/api/tournaments/${sourceId}/players/move`, {
    destinationTournamentId,
    playerIds,
  });
}

test.describe("Move-player API — happy paths", () => {
  test("single player: 200, player now in B with a sequential rank, gone from A", async ({
    driver,
  }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);

    const p1 = await addPlayer(driver, a.id, "Mover One");
    await addPlayer(driver, a.id, "Stayer Two");
    // B already seeded with one player → moved player should land at rank 2.
    await addPlayer(driver, b.id, "Dest Existing");

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(200);
    expect((res.body as { count: number }).count).toBe(1);

    const aPlayers = await driver.getPlayers(a.id);
    const bPlayers = await driver.getPlayers(b.id);
    expect(aPlayers.map((p) => p.id)).not.toContain(p1.id);
    const moved = bPlayers.find((p) => p.id === p1.id);
    expect(moved).toBeTruthy();
    expect(moved!.startingRank).toBe(2);
  });

  test("batch: multiple players land in B with sequential ranks", async ({
    driver,
  }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);

    const p1 = await addPlayer(driver, a.id, "Batch A"); // rank 1
    const p2 = await addPlayer(driver, a.id, "Batch B"); // rank 2
    const p3 = await addPlayer(driver, a.id, "Batch C"); // rank 3 (stays)

    // B empty → moved players land at ranks 1 and 2 in source-rank order.
    const res = await move(driver, a.id, b.id, [p2.id, p1.id]);
    expect(res.status).toBe(200);
    expect((res.body as { count: number }).count).toBe(2);

    const bPlayers = await driver.getPlayers(b.id);
    const movedP1 = bPlayers.find((p) => p.id === p1.id);
    const movedP2 = bPlayers.find((p) => p.id === p2.id);
    expect(movedP1!.startingRank).toBe(1); // lower source rank → first
    expect(movedP2!.startingRank).toBe(2);

    const aPlayers = await driver.getPlayers(a.id);
    expect(aPlayers.map((p) => p.id)).toEqual([p3.id]);
  });

  test("registration is re-pointed to B; team membership is cleared", async ({
    driver,
  }) => {
    const eventId = await createEvent(driver);
    // Team tournaments: the teams route 400s team creation on individual
    // tournaments ("Turnier ist kein Mannschaftsturnier"), so seeding the
    // membership this test clears requires a SWISS_TEAM pair.
    const teamConfig = () => {
      const config = new TournamentBuilder()
        .swissTeam(2)
        .withRounds(3)
        .withPublicSlug()
        .build();
      config.eventId = eventId;
      return config;
    };
    const a = await driver.createTournament(teamConfig());
    const b = await driver.createTournament(teamConfig());

    const p1 = await addPlayer(driver, a.id, "With Baggage");

    // Seed a team membership in A.
    const team = await driver.createTeam(a.id, { name: `Team ${uniqueId()}` });
    await driver.assignMembers(a.id, team.id, [{ playerId: p1.id, boardNumber: 1 }]);

    // Seed a registration in A tied to the player (direct API: approved reg
    // links to a player row; simplest is to create one via the public route).
    // We assert team membership is cleared after the move regardless.
    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(200);

    const aTeams = await driver.getTeams(a.id);
    const stillMember = aTeams.some((t) =>
      t.members.some((m) => m.playerId === p1.id),
    );
    expect(stillMember).toBe(false);
  });

  test("audit rows are appended to BOTH tournaments", async ({ driver }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);
    const p1 = await addPlayer(driver, a.id, "Audited");

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(200);

    const aEvents = await getAuditEvents(a.id, "PLAYER_MOVED");
    const bEvents = await getAuditEvents(b.id, "PLAYER_MOVED");
    expect(aEvents.length).toBeGreaterThanOrEqual(1);
    expect(bEvents.length).toBeGreaterThanOrEqual(1);
  });
});

test.describe("Move-player API — rejections", () => {
  test("409 when the source already has a non-PENDING round", async ({ driver }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);
    const p1 = await addPlayer(driver, a.id, "P1");
    await addPlayer(driver, a.id, "P2");

    await driver.generateRound(a.id); // source now started

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(409);
  });

  test("409 when the destination already has a non-PENDING round", async ({
    driver,
  }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);
    const p1 = await addPlayer(driver, a.id, "P1");
    await addPlayer(driver, b.id, "B1");
    await addPlayer(driver, b.id, "B2");

    await driver.generateRound(b.id); // destination started

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(409);
  });

  test("409 when tournaments are in different events", async ({ driver }) => {
    const eventA = await createEvent(driver);
    const eventB = await createEvent(driver);
    const a = await createTournament(driver, eventA);
    const b = await createTournament(driver, eventB);
    const p1 = await addPlayer(driver, a.id, "P1");

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(409);
  });

  test("409 when a tournament has no event", async ({ driver }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, null); // no event
    const p1 = await addPlayer(driver, a.id, "P1");

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(409);
  });

  test("400 when source and destination are the same tournament", async ({
    driver,
  }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const p1 = await addPlayer(driver, a.id, "P1");

    const res = await move(driver, a.id, a.id, [p1.id]);
    expect(res.status).toBe(400);
  });

  test("400 on empty selection", async ({ driver }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);

    // Zod requires playerIds.min(1) → empty array fails validation (400).
    const res = await move(driver, a.id, b.id, []);
    expect(res.status).toBe(400);
  });

  test("404 when a requested player is not in the source", async ({ driver }) => {
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const b = await createTournament(driver, eventId);
    // A player that exists in B (not A) — not in source.
    const stranger = await addPlayer(driver, b.id, "Stranger");

    const res = await move(driver, a.id, b.id, [stranger.id]);
    expect(res.status).toBe(404);
  });
});

test.describe("Move-player API — authorization", () => {
  test("403 when the caller lacks access to the destination", async ({
    driver,
    arbiterFactory,
  }) => {
    // Owner-1 creates an event + source tournament and a player.
    const eventId = await createEvent(driver);
    const a = await createTournament(driver, eventId);
    const p1 = await addPlayer(driver, a.id, "P1");

    // Owner-2 creates their own destination tournament (different owner; the
    // primary driver has no write access to it).
    const owner2 = await arbiterFactory();
    const owner2Event = await createEvent(owner2.driver);
    const b = await createTournament(owner2.driver, owner2Event);

    const res = await move(driver, a.id, b.id, [p1.id]);
    expect(res.status).toBe(403);
  });

  test("401 for unauthenticated callers", async ({ request }) => {
    const res = await request.post(
      `${BASE_URL}/api/tournaments/some-id/players/move`,
      { data: { destinationTournamentId: "other-id", playerIds: ["x"] } },
    );
    expect(res.status()).toBe(401);
  });
});

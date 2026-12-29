import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type { PairingData } from "../../../drivers/tournament-driver";

/**
 * Arbiter report: "In Swiss-Chess kann ich erst einige manuelle Paarungen
 * erstellen und dann auf automatisch fortsetzen klicken. Das wäre auch schön!"
 *
 * POST /rounds/:n/regenerate with `{ keepPaired: true }` keeps every board the
 * arbiter paired by hand and lets the engine pair everyone else.
 * Design: docs/qa/pair-remaining-automatically.md.
 */

type Round = { status: string; pairings: PairingData[] };

/** Start a manual round (every player on their own bye row) and return it. */
async function startManualRound(
  driver: { rawRequest: (m: string, p: string, d?: unknown) => Promise<{ status: number; body: unknown }> },
  tid: string,
): Promise<Round> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds?manual=1`);
  expect(res.status).toBe(201);
  return res.body as Round;
}

/** Pair rows[a]+rows[b] and rows[c]+rows[d] by hand (bye rows → two boards). */
function handPairTwoBoards(rows: PairingData[]) {
  const [r1, r2, r3, r4] = rows;
  return {
    updates: [
      { pairingId: r1.id, whitePlayerId: r1.whitePlayerId, blackPlayerId: r2.whitePlayerId, boardNumber: 1 },
      { pairingId: r3.id, whitePlayerId: r3.whitePlayerId, blackPlayerId: r4.whitePlayerId, boardNumber: 2 },
    ],
    deletions: [r2.id, r4.id],
    additions: [],
  };
}

function seatsOf(pairings: PairingData[]): string[] {
  return pairings.flatMap((p) => [p.whitePlayerId, ...(p.blackPlayerId ? [p.blackPlayerId] : [])]);
}

test.describe("Swiss — pair the remaining players automatically", () => {
  test("8 players: 2 hand-paired boards are kept, the other 4 are paired by the engine", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(8));

    const manual = await startManualRound(driver, tournament.id);
    expect(manual.pairings).toHaveLength(8);

    const edit = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/rounds/1/pairings`,
      handPairTwoBoards(manual.pairings),
    );
    expect(edit.status).toBe(200);
    const handBoards = (edit.body as Round).pairings
      .filter((p) => p.blackPlayerId)
      .map((p) => ({ id: p.id, white: p.whitePlayerId, black: p.blackPlayerId }));
    expect(handBoards).toHaveLength(2);

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds/1/regenerate`,
      { keepPaired: true },
    );
    expect(res.status).toBe(200);

    const round = await driver.getRound(tournament.id, 1);
    const pairings = round.pairings ?? [];
    expect(round.status).toBe("PAIRED");

    // The two hand-paired boards survive unchanged (same row, same seats, manual).
    for (const hb of handBoards) {
      const kept = pairings.find((p) => p.id === hb.id);
      expect(kept, `hand board ${hb.id} kept`).toBeDefined();
      expect(kept!.whitePlayerId).toBe(hb.white);
      expect(kept!.blackPlayerId).toBe(hb.black);
      expect(kept!.isManual).toBe(true);
      expect(kept!.result).toBe("NOT_PLAYED");
    }

    // Everyone appears exactly once; even remainder → no bye.
    const seats = seatsOf(pairings);
    expect(seats).toHaveLength(8);
    expect(new Set(seats).size).toBe(8);
    expect(pairings).toHaveLength(4);
    expect(pairings.every((p) => p.blackPlayerId !== null)).toBe(true);
    expect(pairings.every((p) => p.result === "NOT_PLAYED")).toBe(true);

    // Engine boards are not manual; boards are numbered 1..n.
    expect(pairings.filter((p) => !p.isManual)).toHaveLength(2);
    expect(pairings.map((p) => p.boardNumber).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
  });

  test("7 players: odd remainder gets exactly one engine bye", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(7));

    const manual = await startManualRound(driver, tournament.id);
    const edit = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/rounds/1/pairings`,
      handPairTwoBoards(manual.pairings),
    );
    expect(edit.status).toBe(200);

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds/1/regenerate`,
      { keepPaired: true },
    );
    expect(res.status).toBe(200);

    const pairings = (await driver.getRound(tournament.id, 1)).pairings ?? [];
    const seats = seatsOf(pairings);
    expect(seats).toHaveLength(7);
    expect(new Set(seats).size).toBe(7);
    const byes = pairings.filter((p) => p.blackPlayerId === null);
    expect(byes).toHaveLength(1);
    expect(byes[0].isManual).toBe(false);
    // The bye sits on the last board.
    expect(byes[0].boardNumber).toBe(Math.max(...pairings.map((p) => p.boardNumber)));
  });

  test("nothing left to pair → 400, round unchanged", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const manual = await startManualRound(driver, tournament.id);
    await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/rounds/1/pairings`,
      handPairTwoBoards(manual.pairings),
    );
    const before = (await driver.getRound(tournament.id, 1)).pairings ?? [];

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds/1/regenerate`,
      { keepPaired: true },
    );
    expect(res.status).toBe(400);

    const after = (await driver.getRound(tournament.id, 1)).pairings ?? [];
    expect(after.map((p) => p.id).sort()).toEqual(before.map((p) => p.id).sort());
  });

  test("round-robin rejects keepPaired", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().roundRobin().build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/rounds/1/regenerate`,
      { keepPaired: true },
    );
    expect(res.status).toBe(400);
  });
});

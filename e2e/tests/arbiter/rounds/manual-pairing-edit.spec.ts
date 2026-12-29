import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

/**
 * Rounds D — manual pairing edits and exclusions.
 *
 * Tests the PATCH /rounds/[N]/pairings endpoint (used by the manual
 * pairing editor), and PUT /rounds/[N]/exclusions which excludes a
 * player from being paired this round.
 */

test.describe("Rounds — manual pairing edit", () => {
  test("PATCH pairings can swap two players' pairings", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const round = await driver.generateRound(t.id);
    const pairings = round.pairings!.filter((p) => p.blackPlayerId);
    expect(pairings.length).toBe(2);

    // Swap white players between pairing 0 and pairing 1.
    const original0 = pairings[0];
    const original1 = pairings[1];

    const updates = [
      {
        pairingId: original0.id,
        whitePlayerId: original1.whitePlayerId,
        blackPlayerId: original0.blackPlayerId,
        boardNumber: original0.boardNumber,
      },
      {
        pairingId: original1.id,
        whitePlayerId: original0.whitePlayerId,
        blackPlayerId: original1.blackPlayerId,
        boardNumber: original1.boardNumber,
      },
    ];

    const updated = await driver.editPairings(t.id, 1, { updates });
    const p0 = updated.pairings!.find((p) => p.id === original0.id);
    const p1 = updated.pairings!.find((p) => p.id === original1.id);
    expect(p0?.whitePlayerId).toBe(original1.whitePlayerId);
    expect(p1?.whitePlayerId).toBe(original0.whitePlayerId);
  });
});

test.describe("Rounds — exclusions", () => {
  test("PUT exclusions persists the player ids on an existing round", async ({
    driver,
  }) => {
    // The exclusions feature uses a `pendingRoundForExclusions` model:
    // exclusions on a PENDING round are honoured by the engine when it
    // generates the actual pairings. Round 1 generated through the normal
    // path is PAIRED, not PENDING — so the engine won't apply the
    // exclusion on regeneration. Exercising the engine-applies-exclusion
    // path requires the placeholder mechanism (TRF import / restore) and
    // is out of scope here.
    //
    // We instead exercise the lower-level contract: PUT exclusions on an
    // existing round writes the playerIds, and GET returns them. The
    // generation-time application of exclusions is covered by unit tests
    // in src/app/api/tournaments/[id]/rounds/__tests__/.
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    await driver.generateRound(t.id);

    const allPlayers = await driver.getPlayers(t.id);
    const excluded = allPlayers[0];

    await driver.setExclusions(t.id, 1, [excluded.id]);

    const res = await driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}/rounds/1/exclusions`,
    );
    expect(res.status).toBe(200);
    const body = res.body as { playerIds: string[] };
    expect(body.playerIds).toContain(excluded.id);
  });

  test("PUT exclusions against a round that doesn't exist returns 404", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    // Round 1 hasn't been generated yet — the exclusions row can't be
    // created because the FK target Round doesn't exist.
    const players = await driver.getPlayers(t.id);
    const res = await driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/rounds/1/exclusions`,
      { playerIds: [players[0].id] },
    );
    expect(res.status).toBe(404);
  });
});

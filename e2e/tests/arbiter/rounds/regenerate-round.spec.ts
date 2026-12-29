import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

/**
 * Rounds D — generate / delete / regenerate (arbiter-driven mutations).
 *
 * Verifies:
 *  - Generate round 1, verify status PAIRED.
 *  - DELETE round 1, verify it's gone.
 *  - Re-generate, verify pairings exist.
 *  - In SWISS, deleting a COMPLETED round returns 400 (preserved history).
 */

test.describe("Rounds — generate / delete / regenerate", () => {
  test("Swiss: generate → delete → regenerate", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    const r1 = await driver.generateRound(t.id);
    expect(r1.status).toBe("PAIRED");
    expect(r1.pairings!.length).toBe(2);

    await driver.deleteRound(t.id, 1);

    // Round 1 no longer exists — fetching returns 404
    const fetchAfterDelete = await driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}/rounds/1`,
    );
    expect(fetchAfterDelete.status).toBe(404);

    // Regenerate
    const r1Again = await driver.generateRound(t.id);
    expect(r1Again.status).toBe("PAIRED");
    expect(r1Again.pairings!.length).toBe(2);
  });

  test("Swiss: cannot delete COMPLETED round (history preserved)", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const r1 = await driver.generateRound(t.id);

    const real = r1.pairings!.filter((p) => p.blackPlayerId);
    await driver.submitResults(
      t.id,
      1,
      real.map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    const completed = await driver.getRound(t.id, 1);
    expect(completed.status).toBe("COMPLETED");

    const res = await driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}/rounds/1`,
    );
    expect(res.status).toBe(400);
  });

  test("Swiss: cannot generate round 2 before round 1 is complete", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    await driver.generateRound(t.id);

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/rounds`,
    );
    // Must be a non-2xx — the API blocks generate-next when prior is open.
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});

import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { getUserIdByEmail } from "../../../helpers/db-admin";

/**
 * Collaboration C — owner removes a collaborator.
 *
 * Verifies:
 *   1. Owner can DELETE /collaborators/[collaboratorId].
 *   2. After removal, the second arbiter loses WRITE access (mutations →
 *      403). Reads stay 200 via the arbiter read-only tier.
 *   3. A collaborator can self-remove via DELETE.
 *   4. A non-owner cannot remove a different collaborator (403).
 */

test.describe("Collaboration — remove collaborator", () => {
  test("owner removes collaborator → access lost immediately", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);

    const addRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "FULL" },
    );
    expect(addRes.status).toBe(201);
    const collaboratorId = (addRes.body as { id: string }).id;

    // Pre-removal: access works
    const before = await second.driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}`,
    );
    expect(before.status).toBe(200);

    const delRes = await driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}/collaborators/${collaboratorId}`,
    );
    expect(delRes.status).toBe(200);

    // Post-removal: writes are blocked immediately (reads stay 200 via the
    // arbiter read-only tier).
    const afterGet = await second.driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}`,
    );
    expect(afterGet.status).toBe(200);
    const afterPut = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}`,
      { name: "hijacked" },
    );
    expect(afterPut.status).toBe(403);
  });

  test("collaborator can self-remove", async ({ driver, arbiterFactory }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);
    const addRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "FULL" },
    );
    const collaboratorId = (addRes.body as { id: string }).id;

    // The collaborator deletes their own row
    const selfRemove = await second.driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}/collaborators/${collaboratorId}`,
    );
    expect(selfRemove.status).toBe(200);

    // Write access is gone; read access remains (arbiter read-only tier).
    const afterPut = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}`,
      { name: "hijacked" },
    );
    expect(afterPut.status).toBe(403);
  });

  test("non-owner cannot remove a different collaborator (403)", async ({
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
      { userId: secondUserId, permission: "FULL" },
    );

    const third = await arbiterFactory();
    const thirdUserId = await getUserIdByEmail(third.email);
    const thirdRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: thirdUserId, permission: "FULL" },
    );
    const thirdCollabId = (thirdRes.body as { id: string }).id;

    // Second tries to remove third — only owner (or self) is allowed
    const attempt = await second.driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}/collaborators/${thirdCollabId}`,
    );
    expect(attempt.status).toBe(403);
  });

  test("DELETE on a non-existent collaborator id returns 404", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const res = await driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}/collaborators/cl_nonexistent_id_zzz`,
    );
    expect(res.status).toBe(404);
  });

  test("owner can change a collaborator's permission via PUT", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);
    const addRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "OPERATIONS" },
    );
    const collaboratorId = (addRes.body as { id: string }).id;

    // Promote to FULL
    const putRes = await driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/collaborators/${collaboratorId}`,
      { permission: "FULL" },
    );
    expect(putRes.status).toBe(200);
    expect((putRes.body as { permission: string }).permission).toBe("FULL");

    // The promoted collaborator can now hit a config endpoint that
    // OPERATIONS would have been blocked from.
    const tiebreaks = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}/tiebreaks`,
      { tiebreaks: [{ type: "POINTS", priority: 1 }] },
    );
    expect(tiebreaks.status).toBe(200);
  });
});

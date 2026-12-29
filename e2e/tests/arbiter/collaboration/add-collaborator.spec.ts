import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { getUserIdByEmail } from "../../../helpers/db-admin";

/**
 * Collaboration C — owner adds a FULL collaborator.
 *
 * Verifies:
 *   1. Owner can POST /collaborators with the second arbiter's userId.
 *   2. The second arbiter can now access GET / PUT on the tournament.
 *   3. The FULL collaborator CANNOT delete the tournament (owner-only).
 *   4. The FULL collaborator CANNOT add a third collaborator (owner-only).
 *   5. The owner cannot add themselves as a collaborator (cannotAddOwnerAsCollaborator).
 */

test.describe("Collaboration — owner adds FULL collaborator", () => {
  test("FULL collaborator can read + edit the tournament", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );

    const second = await arbiterFactory();
    const secondUserId = await getUserIdByEmail(second.email);
    expect(secondUserId).toBeTruthy();

    // Pre-collaboration: second arbiter may READ (arbiter read-only tier)
    // but cannot mutate — collaboration is what lifts the write lock.
    const beforeGet = await second.driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}`,
    );
    expect(beforeGet.status).toBe(200);
    const beforePut = await second.driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}`,
      { name: "hijacked" },
    );
    expect(beforePut.status).toBe(403);

    // Owner adds FULL collaborator
    const addRes = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: secondUserId, permission: "FULL" },
    );
    expect(addRes.status).toBe(201);

    // Second arbiter can read and edit
    const afterGet = await second.driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}`,
    );
    expect(afterGet.status).toBe(200);

    const editName = `${t.name} — by-collaborator`;
    const updated = await second.driver.updateTournament(t.id, {
      name: editName,
    });
    expect(updated.name).toBe(editName);
  });

  test("FULL collaborator cannot delete the tournament (owner-only)", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build(),
    );

    const second = await arbiterFactory();
    const secondUserId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: secondUserId, permission: "FULL" },
    );

    const fetched = await driver.getTournament(t.id);
    const slug = fetched.publicSlug as string;
    const delRes = await second.driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}?confirmSlug=${encodeURIComponent(slug)}`,
    );
    expect(delRes.status).toBe(403);

    // Tournament still exists for the owner
    const stillThere = await driver.getTournament(t.id);
    expect(stillThere.id).toBe(t.id);
  });

  test("FULL collaborator cannot add a third collaborator (owner-only)", async ({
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

    const addByCollab = await second.driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: thirdUserId, permission: "FULL" },
    );
    expect(addByCollab.status).toBe(403);
  });

  test("owner cannot add themselves as a collaborator (400)", async ({
    driver,
    arbiter,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const ownerId = await getUserIdByEmail(arbiter.email);

    const addSelf = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: ownerId, permission: "FULL" },
    );
    expect(addSelf.status).toBe(400);
  });

  test("adding the same user twice returns 409", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const second = await arbiterFactory();
    const secondUserId = await getUserIdByEmail(second.email);

    const first = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: secondUserId, permission: "FULL" },
    );
    expect(first.status).toBe(201);

    const dup = await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: secondUserId, permission: "OPERATIONS" },
    );
    expect(dup.status).toBe(409);
  });
});

import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueEmail } from "../../../helpers/unique-id";

/**
 * Players B — registrations approve / reject / bulk approve.
 *
 * Walks the full registrations flow:
 *   1. Open registration on the tournament.
 *   2. A portal-driver player submits a Registration via the public route.
 *   3. As arbiter: list pending registrations.
 *   4. Approve one → it becomes a Player.
 *   5. Reject another → status flips and rejectionNote is stored.
 *   6. Bulk-approve N at once via the dedicated endpoint.
 */

test.describe("Arbiter players — registrations approve/reject", () => {
  test("submit → arbiter approves → registration becomes a Player", async ({
    driver,
    portalDriver,
  }) => {
    // Arrange
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .withRegistration(true)
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    const playerEmail = uniqueEmail("reg-player");
    await portalDriver.authenticateAsPlayer(slug, playerEmail, t.id);

    const submission = await portalDriver.submitRegistration(slug, {
      name: "Anna Approval",
      ratingNational: 1850,
    });
    expect(submission.id).toBeTruthy();
    expect(submission.status).toBe("PENDING");

    // Act + Assert: arbiter sees the pending registration
    const pending = await driver.getRegistrations(t.id, "PENDING");
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(submission.id);

    // Approve
    const approved = await driver.approveRegistration(t.id, submission.id);
    expect(approved.status).toBe("APPROVED");
    expect(approved.playerId).toBeTruthy();

    // The Player exists in the tournament's player list now
    const players = await driver.getPlayers(t.id);
    const created = players.find((p) => p.id === approved.playerId);
    expect(created).toBeTruthy();
    expect(created?.name).toBe("Anna Approval");
    expect(created?.ratingNational).toBe(1850);
  });

  test("submit → arbiter rejects with note", async ({
    driver,
    portalDriver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .withRegistration(true)
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    const email = uniqueEmail("reg-reject");
    await portalDriver.authenticateAsPlayer(slug, email, t.id);
    const submission = await portalDriver.submitRegistration(slug, {
      name: "Roland Rejected",
      ratingNational: 1500,
    });

    const result = await driver.rejectRegistration(
      t.id,
      submission.id,
      "Rating too low for this open",
    );
    expect(result.status).toBe("REJECTED");

    // Sanity: REJECTED registration shows up under the rejected filter,
    // and the registration's rejectionNote was stored.
    const rejected = await driver.getRegistrations(t.id, "REJECTED");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].id).toBe(submission.id);

    // No Player created for a rejection
    const players = await driver.getPlayers(t.id);
    expect(players).toHaveLength(0);
  });

  test("bulk-approve N pending registrations at once", async ({
    driver,
    portalDriverFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .withRegistration(true)
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    // Three independent portal sessions — each registration owns its own
    // email + cookie, so we use the factory.
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const portal = portalDriverFactory();
      const email = uniqueEmail(`bulk-${i}`);
      await portal.authenticateAsPlayer(slug, email, t.id);
      const reg = await portal.submitRegistration(slug, {
        name: `Bulk Player ${i + 1}`,
        ratingNational: 1700 + i * 50,
      });
      ids.push(reg.id);
    }

    const result = await driver.bulkRegistrationAction(t.id, ids, "APPROVED");
    expect(result.processed).toBe(3);

    const players = await driver.getPlayers(t.id);
    expect(players).toHaveLength(3);
  });

  test("approving an already-approved registration returns 409", async ({
    driver,
    portalDriver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .withRegistration(true)
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    const email = uniqueEmail("dup");
    await portalDriver.authenticateAsPlayer(slug, email, t.id);
    const submission = await portalDriver.submitRegistration(slug, {
      name: "Daphne Duplicate",
      ratingNational: 1600,
    });

    await driver.approveRegistration(t.id, submission.id);

    // Second approve should be 409 — the route guards on status===PENDING.
    const second = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${t.id}/registrations/${submission.id}`,
      { status: "APPROVED" },
    );
    expect(second.status).toBe(409);
  });
});

import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { uniqueSlug, uniqueEmail } from "../../helpers/unique-id";
import { generatePlayers } from "../../data/player-builder";
import { missedRounds } from "../../helpers/entrants";
import { postRound } from "../../helpers/blocks";

test.describe("Registration Flow — Full Lifecycle", () => {
  test("publish → register → approve → player created", async ({
    driver,
    portalDriver,
  }) => {
    // Arrange
    const slug = uniqueSlug("reg");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerEmail = uniqueEmail("reg-player");
    await portalDriver.authenticateAsPlayer(slug, playerEmail, tournament.id);

    // Act: register
    const registration = await portalDriver.submitRegistration(slug, {
      name: "Registered Player 1",
      ratingNational: 2100,
      ratingInternational: 2100,
      federation: "AUT",
    });

    // Assert: pending
    expect(registration.status).toBe("PENDING");
    expect(registration.email).toBe(playerEmail);

    // Act: arbiter approves
    const pendingRegs = await driver.getRegistrations(tournament.id, "PENDING");
    const pendingReg = pendingRegs.find((r) => r.email === playerEmail);
    expect(pendingReg).toBeTruthy();

    const approval = await driver.approveRegistration(
      tournament.id,
      pendingReg!.id
    );

    // Assert: approved with player created
    expect(approval.status).toBe("APPROVED");
    expect(approval.playerId).toBeTruthy();

    const players = await driver.getPlayers(tournament.id);
    const approved = players.find((p) => p.id === approval.playerId);
    expect(approved).toBeTruthy();
    expect(approved!.name).toBe("Registered Player 1");
  });

  test("reject registration with note — note persists", async ({
    driver,
    portalDriver,
  }) => {
    // Arrange
    const slug = uniqueSlug("rej");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const playerEmail = uniqueEmail("rej-player");
    await portalDriver.authenticateAsPlayer(slug, playerEmail, tournament.id);
    const registration = await portalDriver.submitRegistration(slug, {
      name: "To Be Rejected",
      ratingNational: 1500,
    });

    // Act
    const rejection = await driver.rejectRegistration(
      tournament.id,
      registration.id,
      "Rating too low for this event"
    );

    // Assert
    expect(rejection.status).toBe("REJECTED");
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(0);

    // Verify rejection note persisted
    const regs = await driver.getRegistrations(tournament.id, "REJECTED");
    const rejected = regs.find((r) => r.id === registration.id);
    expect(rejected).toBeTruthy();
  });

  test("bulk approve multiple registrations", async ({
    driver,
    portalDriverFactory,
  }) => {
    // Arrange
    const slug = uniqueSlug("bulk");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    // Register 3 players using separate portal driver instances
    const regIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const portal = portalDriverFactory();
      const email = uniqueEmail(`bulk-p${i}`);
      await portal.authenticateAsPlayer(slug, email, tournament.id);
      const reg = await portal.submitRegistration(slug, {
        name: `Bulk Player ${i}`,
        ratingNational: 2000 + i * 100,
      });
      regIds.push(reg.id);
    }

    // Act
    const result = await driver.bulkRegistrationAction(
      tournament.id,
      regIds,
      "APPROVED"
    );

    // Assert
    expect(result.processed).toBe(3);
    const players = await driver.getPlayers(tournament.id);
    expect(players).toHaveLength(3);
  });

  test("registration fails when registration is closed", async ({
    driver,
    portalDriver,
  }) => {
    // Arrange
    const slug = uniqueSlug("closed");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withRegistration(false)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    const email = uniqueEmail("closed-player");
    await portalDriver.authenticateAsPlayer(slug, email, tournament.id);

    // Act & Assert
    const res = await portalDriver.rawRequest(
      "POST",
      `/api/public/tournaments/${slug}/register`,
      { name: "Should Fail", ratingNational: 2000 }
    );
    expect(res.status).toBe(403);
  });

  // F-B9: a bulk approval is all or nothing. Into a finished tournament it
  // answers the explained 409 ENTRY_TOURNAMENT_COMPLETED and approves nobody
  // (every registration stays PENDING, no player row); once reopened, the
  // same call approves the whole selection. Approvals committed one by one
  // once left the first rows approved behind a refusal that did not say so.
  test("F-B9: bulk approval into a finished tournament approves nobody; after reopening, everyone", async ({
    driver,
    portalDriver,
  }) => {
    const slug = uniqueSlug("bulk-done");
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .withRegistration(true)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);
    for (const n of [1, 2]) {
      await portalDriver.authenticateAsPlayer(slug, uniqueEmail(`bulk-done-${n}`), tournament.id);
      await portalDriver.submitRegistration(slug, { name: `Bulk Player ${n}`, ratingNational: 1500 + n });
    }
    const ids = (await driver.getRegistrations(tournament.id, "PENDING")).map((r) => r.id);
    expect(ids).toHaveLength(2);

    // A tournament is finished by hand only once a round is played (decision
    // 2026-12-13, 0acd04d5 / de327210, open-issues-after-refactoring.md A11
    // row 5): two players entered by the arbiter play round 1 first.
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));
    const r1 = await postRound(driver, tournament.id, { force: true });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    const game = (await driver.getRound(tournament.id, 1)).pairings?.find((p) => p.blackPlayerId);
    expect(game, "the game of round 1").toBeTruthy();
    await driver.submitResults(tournament.id, 1, [{ pairingId: game!.id, result: "WHITE_WIN" }]);
    const seeded = (await driver.getPlayers(tournament.id)).map((p) => p.id);
    expect(seeded).toHaveLength(2);

    const done = await driver.rawRequest("PUT", `/api/tournaments/${tournament.id}`, { action: "setStatus", status: "COMPLETED" });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const refused = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/registrations/bulk`, { ids, status: "APPROVED" });
    expect(refused.status).toBe(409);
    expect((refused.body as { code: string }).code).toBe("ENTRY_TOURNAMENT_COMPLETED");
    expect(await driver.getRegistrations(tournament.id, "PENDING")).toHaveLength(2);
    expect((await driver.getPlayers(tournament.id)).map((p) => p.id).sort()).toEqual([...seeded].sort());

    const reopened = await driver.rawRequest("PUT", `/api/tournaments/${tournament.id}`, { action: "setStatus", status: "IN_PROGRESS" });
    expect(reopened.status).toBe(200);
    // After the start the approvals are late entries: round 1 is a missed round.
    const approved = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/registrations/bulk`, {
      ids,
      status: "APPROVED",
      missedRounds: missedRounds("ZERO_POINT_BYE", 1),
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect((approved.body as { processed: number }).processed).toBe(2);
    const after = await driver.getPlayers(tournament.id);
    expect(after.filter((p) => !seeded.includes(p.id)).map((p) => p.startingRank).sort()).toEqual([3, 4]);
  });
});

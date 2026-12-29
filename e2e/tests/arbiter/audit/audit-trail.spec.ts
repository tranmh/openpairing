import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import {
  getAuditEvents,
  getUserIdByEmail,
} from "../../../helpers/db-admin";

/**
 * Audit H — sample 5–10 mutations and verify TournamentAuditEvent rows
 * land with the right actor + entity + type. The audit table is the
 * single source of truth for the activity feed and admin trace tools, so
 * the spec asserts:
 *   - The event rows exist for each known type
 *   - actorUserId is the acting arbiter (not null, not the wrong user)
 *   - entityType / entityId are correct where applicable
 */

test.describe("Audit — covers core mutation surfaces", () => {
  test("settings update + collaborator add + result enter all logged", async ({
    driver,
    arbiter,
    arbiterFactory,
  }) => {
    const ownerUserId = await getUserIdByEmail(arbiter.email);
    expect(ownerUserId).toBeTruthy();

    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );

    // 1. TOURNAMENT_SETTINGS_UPDATED
    await driver.updateTournament(t.id, {
      name: `${t.name} — renamed`,
    });

    // 2. COLLABORATOR_ADDED
    const second = await arbiterFactory();
    const secondUserId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId: secondUserId, permission: "OPERATIONS" },
    );

    // 3. ROUND_GENERATED + RESULT_ENTERED
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const round = await driver.generateRound(t.id);
    await driver.submitResults(
      t.id,
      1,
      round.pairings!
        .filter((p) => p.blackPlayerId)
        .map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    // Read back the audit trail
    const all = await getAuditEvents(t.id);

    // Spot check each expected type — the route may also log adjacent
    // types (PLAYER_ADDED, PLAYER_BULK_ACTIVE_TOGGLED, etc.) which we
    // don't enforce here.
    const types = all.map((e) => e.type);
    expect(types).toContain("TOURNAMENT_SETTINGS_UPDATED");
    expect(types).toContain("COLLABORATOR_ADDED");
    expect(types).toContain("ROUND_GENERATED");
    expect(types).toContain("RESULT_ENTERED");

    // Actor: the test fixture only ever signs in as one ARBITER user
    // (the owner). Every USER-actor row should belong to that user.
    const userActorRows = all.filter((e) => e.actorKind === "USER");
    expect(userActorRows.length).toBeGreaterThan(0);
    for (const row of userActorRows) {
      expect(row.actorUserId).toBe(ownerUserId);
    }
  });

  test("registration approval + result override produce dedicated audit types", async ({
    driver,
    portalDriver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(1)
        .withPublicSlug()
        .withRegistration(true)
        .build(),
    );
    const slug = (t.publicSlug as string) || t.id;

    // Open registration → portal player submits → arbiter approves
    const playerEmail = `audit-${Date.now()}@e2e-test.local`;
    await portalDriver.authenticateAsPlayer(slug, playerEmail, t.id);
    const submission = await portalDriver.submitRegistration(slug, {
      name: "Audit Player",
      ratingNational: 1700,
    });
    await driver.approveRegistration(t.id, submission.id);

    const approved = await getAuditEvents(t.id, "REGISTRATION_APPROVED");
    expect(approved.length).toBeGreaterThan(0);
    expect(approved[0].entityType).toBe("registration");
    expect(approved[0].entityId).toBe(submission.id);

    // Add 3 more players to keep the round open after one result is in
    // (4 players → 2 pairings → submitting one keeps round IN_PROGRESS).
    await driver.addPlayer(t.id, {
      name: "Audit Opponent A",
      ratingNational: 1500,
    });
    await driver.addPlayer(t.id, {
      name: "Audit Opponent B",
      ratingNational: 1450,
    });
    await driver.addPlayer(t.id, {
      name: "Audit Opponent C",
      ratingNational: 1400,
    });

    const round = await driver.generateRound(t.id);
    const realPairings = round.pairings!.filter((p) => p.blackPlayerId);
    if (realPairings.length < 2) throw new Error("expected ≥2 real pairings");

    // Submit only the first pairing → round stays IN_PROGRESS, allowing
    // a second submission for the same pairing (= RESULT_OVERRIDDEN).
    await driver.submitResults(t.id, 1, [
      { pairingId: realPairings[0].id, result: "WHITE_WIN" },
    ]);
    await driver.submitResults(t.id, 1, [
      { pairingId: realPairings[0].id, result: "BLACK_WIN" },
    ]);

    const overridden = await getAuditEvents(t.id, "RESULT_OVERRIDDEN");
    expect(overridden.length).toBeGreaterThan(0);
    expect(overridden[0].entityType).toBe("round");
  });
});

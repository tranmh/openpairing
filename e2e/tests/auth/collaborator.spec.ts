import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { PlayerBuilder } from "../../data/player-builder";
import { ApiDriver } from "../../drivers/api-driver";
import { uniqueId } from "../../helpers/unique-id";
import { promoteToArbiter } from "../../helpers/db-admin";

test.describe("Multi-Arbiter Collaboration", () => {
  test("OPERATIONS collaborator can manage players but not config", async ({
    driver,
    playwright,
  }) => {
    // Owner creates tournament
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build()
    );

    // Create second user (collaborator). Collaborators must be ARBITER+
    // (PLAYER is rejected with 400 onlyArbitersAsCollaborators).
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const collab = new ApiDriver(ctx, baseUrl);
      const uid = uniqueId();
      const collabEmail = `${uid}@test.local`;
      await collab.registerUser(`Collab ${uid}`, collabEmail, "Test123!");
      await promoteToArbiter(collabEmail);
      await collab.login(collabEmail, "Test123!");

      // Get collaborator's user ID
      const collabSession = await collab.rawRequest("GET", "/api/auth/session");
      const collabUserId = (collabSession.body as { user: { id: string } }).user.id;

      // Owner adds collaborator as OPERATIONS
      const addRes = await driver.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/collaborators`,
        { userId: collabUserId, permission: "OPERATIONS" }
      );
      expect(addRes.status).toBe(201);
      const collabRecord = addRes.body as { id: string };

      // Collaborator CAN add a player
      const playerRes = await collab.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/players`,
        PlayerBuilder.create(1).build()
      );
      expect(playerRes.status).toBe(201);

      // Collaborator CANNOT change tiebreak config (OPERATIONS blocked from config)
      const configRes = await collab.rawRequest(
        "PUT",
        `/api/tournaments/${tournament.id}/tiebreaks`,
        { tiebreaks: [{ type: "POINTS", priority: 1 }] }
      );
      expect(configRes.status).toBe(403);

      // Owner upgrades to FULL
      const upgradeRes = await driver.rawRequest(
        "PUT",
        `/api/tournaments/${tournament.id}/collaborators/${collabRecord.id}`,
        { permission: "FULL" }
      );
      expect(upgradeRes.status).toBe(200);

      // Collaborator CAN now change config
      const configRes2 = await collab.rawRequest(
        "PUT",
        `/api/tournaments/${tournament.id}/tiebreaks`,
        { tiebreaks: [{ type: "POINTS", priority: 1 }] }
      );
      expect(configRes2.status).toBe(200);
    } finally {
      await ctx.dispose();
    }
  });

  test("collaborator can remove themselves", async ({
    driver,
    playwright,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build()
    );

    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const collab = new ApiDriver(ctx, baseUrl);
      const uid = uniqueId();
      const collabEmail = `${uid}@test.local`;
      await collab.registerUser(`Collab ${uid}`, collabEmail, "Test123!");
      // Collaborators must be ARBITER+ (PLAYER is rejected at POST /collaborators).
      await promoteToArbiter(collabEmail);
      await collab.login(collabEmail, "Test123!");

      const collabSession = await collab.rawRequest("GET", "/api/auth/session");
      const collabUserId = (collabSession.body as { user: { id: string } }).user.id;

      // Owner adds collaborator
      const addRes = await driver.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/collaborators`,
        { userId: collabUserId, permission: "OPERATIONS" }
      );
      expect(addRes.status).toBe(201);
      const collabRecord = addRes.body as { id: string };

      // Collaborator removes themselves
      const removeRes = await collab.rawRequest(
        "DELETE",
        `/api/tournaments/${tournament.id}/collaborators/${collabRecord.id}`
      );
      expect(removeRes.status).toBe(200);

      // Collaborator can no longer access the tournament
      const playerRes = await collab.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/players`,
        PlayerBuilder.create(1).build()
      );
      expect(playerRes.status).toBe(403);
    } finally {
      await ctx.dispose();
    }
  });

  test("non-owner cannot add collaborators", async ({
    driver,
    playwright,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build()
    );

    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const stranger = new ApiDriver(ctx, baseUrl);
      const uid = uniqueId();
      await stranger.registerUser(`Stranger ${uid}`, `${uid}@test.local`, "Test123!");
      await stranger.login(`${uid}@test.local`, "Test123!");

      // Stranger tries to add themselves as collaborator → 403
      const res = await stranger.rawRequest(
        "POST",
        `/api/tournaments/${tournament.id}/collaborators`,
        { userId: "some-user-id", permission: "FULL" }
      );
      expect(res.status).toBe(403);
    } finally {
      await ctx.dispose();
    }
  });
});

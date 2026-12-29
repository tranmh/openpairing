import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { ApiDriver } from "../../drivers/api-driver";
import { uniqueId } from "../../helpers/unique-id";

test.describe("Auth & Permissions", () => {
  test("different user cannot modify another's tournament", async ({
    driver,
    playwright,
  }) => {
    // Arrange: User A creates tournament
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    // Arrange: Create User B with isolated request context
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const isolatedContext = await playwright.request.newContext();
    try {
      const userB = new ApiDriver(isolatedContext, baseUrl);
      const uniqueB = uniqueId();
      await userB.registerUser(`User B ${uniqueB}`, `${uniqueB}@test.local`, "Test123!");
      await userB.login(`${uniqueB}@test.local`, "Test123!");

      // Act: User B tries to modify User A's tournament
      const res = await userB.rawRequest(
        "PUT",
        `/api/tournaments/${tournament.id}`,
        { name: "Hacked Tournament" }
      );

      // Assert
      expect(res.status).toBe(403);
    } finally {
      await isolatedContext.dispose();
    }
  });

  test("unauthenticated request returns 401", async ({ playwright }) => {
    // Arrange: fresh context with no cookies
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const unauthed = new ApiDriver(ctx, baseUrl);

      // Act
      const res = await unauthed.rawRequest("POST", "/api/tournaments", {
        name: "Should Fail",
        type: "SWISS",
        rounds: 3,
      });

      // Assert
      expect(res.status).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });
});

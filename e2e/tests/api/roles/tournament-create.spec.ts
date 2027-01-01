/**
 * Every account may create a tournament and then leads it, also one still
 * stored with a former role (docs/plans/one-account.md). Anonymous → 401 is
 * covered in auth/permissions.spec.ts.
 */
import { test, expect } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { deleteUserCascade } from "../../../helpers/db-admin";

test.describe("POST /api/tournaments — every account", () => {
  for (const role of ["PLAYER", "VIEWER", "ARBITER", "ADMIN", "SUPER_ADMIN"] as const) {
    test(`${role} → 201, and leads the tournament`, async ({ roleFactory }) => {
      const account = await roleFactory(role);
      try {
        const config = new TournamentBuilder().swiss().withRounds(3).build();
        const res = await account.driver.rawRequest("POST", "/api/tournaments", config);
        expect(res.status).toBe(201);
        const id = (res.body as { id: string }).id;
        const player = await account.driver.rawRequest("POST", `/api/tournaments/${id}/players`, { name: "First" });
        expect(player.status).toBe(201);
      } finally {
        await deleteUserCascade(account.email);
      }
    });
  }
});

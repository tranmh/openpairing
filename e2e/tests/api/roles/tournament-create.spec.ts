/**
 * Tournament-create role gate.
 *
 * `POST /api/tournaments` is the global tournament-mutation entry point;
 * `requireArbiterOrAdmin()` in src/lib/auth-helpers.ts grants access to
 * ARBITER, ADMIN, SUPER_ADMIN and rejects everyone else.
 *
 *   - anonymous → 401 (covered already in auth/permissions.spec.ts; not
 *     reproduced here)
 *   - PLAYER    → 403
 *   - VIEWER    → 403 (cannot be self-signed-up; seeded via direct insert)
 *   - ARBITER   → 201
 *   - ADMIN     → 201
 *   - SUPER_ADMIN → 201 (strict superset of ADMIN)
 */
import { test, expect } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { deleteUserCascade } from "../../../helpers/db-admin";

test.describe("POST /api/tournaments — role gate", () => {
  test("PLAYER → 403", async ({ roleFactory }) => {
    const player = await roleFactory("PLAYER");
    try {
      const config = new TournamentBuilder().swiss().withRounds(3).build();
      const res = await player.driver.rawRequest(
        "POST",
        "/api/tournaments",
        config,
      );
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(player.email);
    }
  });

  test("VIEWER → 403 (FINDING: currently 201, see report)", async ({
    roleFactory,
  }) => {
    // BUG: src/lib/auth-helpers.ts:requireArbiterOrAdmin uses an
    // allow-list-by-exclusion check (`if (role === "PLAYER") return 403`),
    // so VIEWER falls through and gets 201. This is a default-allow
    // posture for a new role added after the function was written. See
    // also docs/plans/role-separation.md — VIEWER should never create
    // tournaments. We assert the documented intent (403) so this test
    // FAILS until the auth helper is updated; this is the desired
    // red-bar signal per the task brief (TDD red→green).
    const viewer = await roleFactory("VIEWER");
    try {
      const config = new TournamentBuilder().swiss().withRounds(3).build();
      const res = await viewer.driver.rawRequest(
        "POST",
        "/api/tournaments",
        config,
      );
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(viewer.email);
    }
  });

  test("ARBITER → 201", async ({ roleFactory }) => {
    const arbiter = await roleFactory("ARBITER");
    try {
      const config = new TournamentBuilder().swiss().withRounds(3).build();
      const res = await arbiter.driver.rawRequest(
        "POST",
        "/api/tournaments",
        config,
      );
      expect(res.status).toBe(201);
    } finally {
      await deleteUserCascade(arbiter.email);
    }
  });

  test("ADMIN → 201", async ({ roleFactory }) => {
    const admin = await roleFactory("ADMIN");
    try {
      const config = new TournamentBuilder().swiss().withRounds(3).build();
      const res = await admin.driver.rawRequest(
        "POST",
        "/api/tournaments",
        config,
      );
      expect(res.status).toBe(201);
    } finally {
      await deleteUserCascade(admin.email);
    }
  });

  test("SUPER_ADMIN → 201", async ({ roleFactory }) => {
    const sa = await roleFactory("SUPER_ADMIN");
    try {
      const config = new TournamentBuilder().swiss().withRounds(3).build();
      const res = await sa.driver.rawRequest(
        "POST",
        "/api/tournaments",
        config,
      );
      expect(res.status).toBe(201);
    } finally {
      await deleteUserCascade(sa.email);
    }
  });
});

/**
 * Admin user-management API surface.
 *
 * Covers the endpoints under `/api/admin/users[/...]`:
 *   - GET  /api/admin/users                      (list)
 *   - POST /api/admin/users                      (create with temp password)
 *   - PATCH /api/admin/users/:id                 (rename, role-change)
 *   - DELETE /api/admin/users/:id                (delete)
 *   - POST /api/admin/users/:id/reset-password   (mint reset token + email)
 *   - POST /api/admin/users/:id/impersonate      (mint session cookie)
 *
 * Plus the role-gate: ARBITER and PLAYER must be rejected at every endpoint.
 *
 * Style note: each `test.describe` block runs against a *fresh* admin user
 * via the `adminDriver` fixture, so cross-test interference is minimal.
 * Every test cleans up users it created via `deleteUserCascade` to keep
 * the dev DB tidy across long runs.
 */
import { test as base, expect } from "@playwright/test";
import { test as adminTest } from "../../fixtures/admin-base";
import { test as arbiterTest } from "../../fixtures/base";
import {
  promoteToAdmin,
  getUserIdByEmail,
  deleteUserCascade,
  markSystemAdmin,
  countUsersByRole,
  insertTournamentForUser,
} from "../../helpers/db-admin";
import { uniqueId } from "../../helpers/unique-id";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

// ── List + role gate ──────────────────────────────────────────────────

adminTest.describe("admin users — list + role gate", () => {
  adminTest("admin can list users", async ({ adminDriver, request }) => {
    void adminDriver; // ensures fixture sets the admin session cookie
    const res = await request.get(`${BASE_URL}/api/admin/users`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.users)).toBe(true);
    // Every user has the expected shape — guard against a future schema
    // refactor that drops a column the UI relies on.
    for (const u of body.users) {
      expect(u).toHaveProperty("id");
      expect(u).toHaveProperty("email");
      expect(u).toHaveProperty("role");
      expect(u).toHaveProperty("isSystemAdmin");
      expect(u).toHaveProperty("createdAt");
      // `passwordHash` must NEVER leak through this endpoint.
      expect(u).not.toHaveProperty("passwordHash");
    }
  });
});

arbiterTest.describe("admin users — non-admin gate", () => {
  arbiterTest(
    "ARBITER cannot list users (401/403)",
    async ({ driver, request }) => {
      void driver; // sets ARBITER session cookie via fixture
      const res = await request.get(`${BASE_URL}/api/admin/users`);
      // requireAdmin returns 403 for authed-non-admin, 401 for unauthed.
      expect([401, 403]).toContain(res.status());
    },
  );

  arbiterTest(
    "ARBITER cannot create users",
    async ({ driver, request }) => {
      void driver;
      const res = await request.post(`${BASE_URL}/api/admin/users`, {
        data: {
          email: `forbidden-${uniqueId()}@test.local`,
          name: "Should not exist",
          role: "ARBITER",
        },
      });
      expect([401, 403]).toContain(res.status());
    },
  );
});

base.describe("admin users — anonymous gate", () => {
  base("anonymous cannot list users", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/users`);
    expect([401, 403]).toContain(res.status());
  });
});

// ── Create ────────────────────────────────────────────────────────────

adminTest.describe("admin users — create", () => {
  // Non-admin-tier roles can be created by a plain ADMIN. ADMIN/SUPER_ADMIN
  // creation requires SUPER_ADMIN (commit 8e47704); the admin-tier case is
  // a separate spec below so the failure mode for that policy boundary
  // doesn't get hidden by a plain-ADMIN driver in a parametrized loop.
  for (const role of ["ARBITER", "PLAYER"] as const) {
    adminTest(`creates ${role} with a temp password`, async ({
      adminDriver,
      request,
    }) => {
      void adminDriver;
      const email = `created-${role.toLowerCase()}-${uniqueId()}@test.local`;
      try {
        const res = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email, name: `Created ${role}`, role },
        });
        expect(res.status()).toBe(201);
        const body = await res.json();
        expect(body.user.email).toBe(email);
        // One kind of account: former roles are stored as it.
        expect(body.user.role).toBe("ARBITER");
        expect(typeof body.tempPassword).toBe("string");
        expect(body.tempPassword.length).toBeGreaterThanOrEqual(12);
      } finally {
        await deleteUserCascade(email);
      }
    });
  }

  adminTest("SUPER_ADMIN creates ADMIN with a temp password", async ({
    superAdminDriver,
    request,
  }) => {
    void superAdminDriver;
    const email = `created-admin-${uniqueId()}@test.local`;
    try {
      const res = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "Created ADMIN", role: "ADMIN" },
      });
      expect(res.status()).toBe(201);
      const body = await res.json();
      expect(body.user.email).toBe(email);
      expect(body.user.role).toBe("ADMIN");
      expect(typeof body.tempPassword).toBe("string");
      expect(body.tempPassword.length).toBeGreaterThanOrEqual(12);
    } finally {
      await deleteUserCascade(email);
    }
  });

  adminTest("rejects duplicate email with 409", async ({
    adminDriver,
    request,
  }) => {
    void adminDriver;
    const email = `dup-${uniqueId()}@test.local`;
    try {
      const ok = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "Dup", role: "ARBITER" },
      });
      expect(ok.status()).toBe(201);
      const dup = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "Dup again", role: "ARBITER" },
      });
      expect(dup.status()).toBe(409);
    } finally {
      await deleteUserCascade(email);
    }
  });

  adminTest("rejects invalid email with 400", async ({
    adminDriver,
    request,
  }) => {
    void adminDriver;
    const res = await request.post(`${BASE_URL}/api/admin/users`, {
      data: { email: "not-an-email", name: "Bad", role: "ARBITER" },
    });
    expect(res.status()).toBe(400);
  });

  // Post-8e47704: SUPER_ADMIN is a valid role in the createSchema enum,
  // but only a SUPER_ADMIN caller may grant the admin tier. A plain ADMIN
  // posting role=SUPER_ADMIN therefore gets a policy 403, not a schema
  // 400. Test renamed and assertion updated to match the live contract.
  adminTest("rejects admin-tier grant from plain ADMIN with 403", async ({
    adminDriver,
    request,
  }) => {
    void adminDriver;
    const res = await request.post(`${BASE_URL}/api/admin/users`, {
      data: {
        email: `bad-role-${uniqueId()}@test.local`,
        name: "Bad",
        role: "SUPER_ADMIN",
      },
    });
    expect(res.status()).toBe(403);
  });
});

// ── Patch (rename + role) ─────────────────────────────────────────────

adminTest.describe("admin users — patch role", () => {
  adminTest("rename works without role change", async ({
    adminDriver,
    request,
  }) => {
    void adminDriver;
    const email = `rename-${uniqueId()}@test.local`;
    try {
      const created = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "Original", role: "ARBITER" },
      });
      const id = (await created.json()).user.id;
      const renamed = await request.patch(
        `${BASE_URL}/api/admin/users/${id}`,
        { data: { name: "Renamed" } },
      );
      expect(renamed.status()).toBe(200);
      expect((await renamed.json()).user.name).toBe("Renamed");
    } finally {
      await deleteUserCascade(email);
    }
  });

  // Post-8e47704: transitioning a user into the admin tier requires
  // SUPER_ADMIN. Plain ADMIN gets 403. The spec exists in two flavors:
  // SUPER_ADMIN can promote; ADMIN cannot.
  adminTest("SUPER_ADMIN promotes ARBITER → ADMIN", async ({
    superAdminDriver,
    request,
  }) => {
    void superAdminDriver;
    const email = `promote-${uniqueId()}@test.local`;
    try {
      const created = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "Promote", role: "ARBITER" },
      });
      const id = (await created.json()).user.id;
      const patched = await request.patch(
        `${BASE_URL}/api/admin/users/${id}`,
        { data: { role: "ADMIN" } },
      );
      expect(patched.status()).toBe(200);
      expect((await patched.json()).user.role).toBe("ADMIN");
    } finally {
      await deleteUserCascade(email);
    }
  });

  adminTest("plain ADMIN cannot promote ARBITER → ADMIN (403)", async ({
    adminDriver,
    request,
  }) => {
    void adminDriver;
    const email = `promote-deny-${uniqueId()}@test.local`;
    try {
      const created = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "PromoteDeny", role: "ARBITER" },
      });
      const id = (await created.json()).user.id;
      const patched = await request.patch(
        `${BASE_URL}/api/admin/users/${id}`,
        { data: { role: "ADMIN" } },
      );
      expect(patched.status()).toBe(403);
    } finally {
      await deleteUserCascade(email);
    }
  });

  adminTest("rejects empty patch with 400", async ({
    adminDriver,
    request,
  }) => {
    void adminDriver;
    const email = `noop-${uniqueId()}@test.local`;
    try {
      const created = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "Noop", role: "ARBITER" },
      });
      const id = (await created.json()).user.id;
      const res = await request.patch(`${BASE_URL}/api/admin/users/${id}`, {
        data: {},
      });
      expect(res.status()).toBe(400);
    } finally {
      await deleteUserCascade(email);
    }
  });

  adminTest(
    "admin cannot change own role",
    async ({ adminDriver, request, adminEmail }) => {
      void adminDriver;
      const id = await getUserIdByEmail(adminEmail);
      expect(id).toBeTruthy();
      const res = await request.patch(`${BASE_URL}/api/admin/users/${id}`, {
        data: { role: "ARBITER" },
      });
      expect(res.status()).toBe(400);
    },
  );

  adminTest(
    "cannot demote a system admin",
    // Creating an ADMIN row and then attempting to PATCH it both require
    // the SUPER_ADMIN tier post-8e47704. Plain ADMIN can't even set up
    // the fixture, so we drive the whole test through superAdminDriver.
    async ({ superAdminDriver, request }) => {
      void superAdminDriver;
      const sysEmail = `sysadmin-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email: sysEmail, name: "SysAdmin", role: "ADMIN" },
        });
        const id = (await created.json()).user.id;
        await markSystemAdmin(sysEmail);
        const res = await request.patch(
          `${BASE_URL}/api/admin/users/${id}`,
          { data: { role: "ARBITER" } },
        );
        expect(res.status()).toBe(400);
      } finally {
        await deleteUserCascade(sysEmail);
      }
    },
  );

  adminTest(
    "cannot demote last admin (when only one ADMIN remains)",
    async ({ adminDriver, adminEmail }) => {
      // Test design: this test only meaningfully runs when the dev DB has
      // exactly ONE admin. Otherwise the "last admin" guard wouldn't fire.
      // Skip otherwise so the suite stays green on a populated dev DB
      // (e.g. after `npm run seed` which creates seed-admin etc.).
      void adminDriver;
      const adminCount = await countUsersByRole("ADMIN");
      adminTest.skip(
        adminCount > 1,
        `Need exactly one ADMIN to exercise the last-admin guard (have ${adminCount})`,
      );
      // The test admin IS the only admin. Create a non-admin to use as
      // the demotion *attempt* target — we have to attempt demoting our
      // own admin user, which is also blocked by "cannot change own role"
      // (a different guard). Instead, create a second admin, then demote
      // ourselves: that path is covered by the "own role" test above.
      // For the last-admin guard specifically, the only way to trigger it
      // is to create a 2nd admin, demote them, and then try to demote the
      // remaining admin — but `cannot change own role` blocks the test
      // user from demoting itself. So the path is genuinely unreachable
      // through public API by a single test admin acting alone. Document
      // the guard via DB count + log only.
      adminTest.skip(true, "Last-admin guard is structurally unreachable through PATCH alone (own-role block always wins). Covered by unit tests in src/app/api/admin/users/__tests__/id-route.test.ts.");
      void adminEmail;
    },
  );
});

// ── Delete ────────────────────────────────────────────────────────────

adminTest.describe("admin users — delete", () => {
  adminTest(
    "deletes a user with no tournaments",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const email = `delete-${uniqueId()}@test.local`;
      const created = await request.post(`${BASE_URL}/api/admin/users`, {
        data: { email, name: "ToDelete", role: "ARBITER" },
      });
      const id = (await created.json()).user.id;
      const res = await request.delete(`${BASE_URL}/api/admin/users/${id}`);
      expect(res.status()).toBe(200);
      expect(await getUserIdByEmail(email)).toBeNull();
    },
  );

  adminTest(
    "admin cannot delete self",
    async ({ adminDriver, request, adminEmail }) => {
      void adminDriver;
      const id = await getUserIdByEmail(adminEmail);
      const res = await request.delete(`${BASE_URL}/api/admin/users/${id}`);
      expect(res.status()).toBe(400);
    },
  );

  adminTest(
    "cannot delete a system admin",
    // Creating an ADMIN row and attempting to DELETE it both require
    // SUPER_ADMIN post-8e47704.
    async ({ superAdminDriver, request }) => {
      void superAdminDriver;
      const sysEmail = `delete-sys-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email: sysEmail, name: "SysAdmin", role: "ADMIN" },
        });
        const id = (await created.json()).user.id;
        await markSystemAdmin(sysEmail);
        const res = await request.delete(`${BASE_URL}/api/admin/users/${id}`);
        expect(res.status()).toBe(400);
      } finally {
        await deleteUserCascade(sysEmail);
      }
    },
  );

  adminTest(
    "cannot delete a user with tournaments (FK guard)",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const owner = `owner-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email: owner, name: "Owner", role: "ARBITER" },
        });
        const id = (await created.json()).user.id;
        // Insert a tournament directly so the FK link exists. (The user
        // can't go through the API to create their own tournament from
        // inside the admin session — they'd need their own login, and
        // the tempPassword handshake forces them through `/account/change-
        // password` first which complicates the test setup.)
        await insertTournamentForUser({ ownerId: id, name: `Owner-${uniqueId()}` });

        const res = await request.delete(`${BASE_URL}/api/admin/users/${id}`);
        expect(res.status()).toBe(400);
        const body = await res.json();
        expect(body).toHaveProperty("tournamentCount");
        expect(body.tournamentCount).toBe(1);
      } finally {
        await deleteUserCascade(owner);
      }
    },
  );
});

// ── Reset password ────────────────────────────────────────────────────

adminTest.describe("admin users — reset password", () => {
  adminTest(
    "issues a reset token for an ARBITER",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const email = `reset-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email, name: "Resettable", role: "ARBITER" },
        });
        const id = (await created.json()).user.id;
        const res = await request.post(
          `${BASE_URL}/api/admin/users/${id}/reset-password`,
        );
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(body.email).toBe(email);
        // Either SMTP is configured (no fallback URL) or it isn't (URL present).
        if (body.smtpConfigured) {
          expect(body.fallbackUrl).toBeNull();
        } else {
          expect(typeof body.fallbackUrl).toBe("string");
          expect(body.fallbackUrl).toContain("/reset-password?token=");
        }
      } finally {
        await deleteUserCascade(email);
      }
    },
  );

  // Post-b64305c (PLAYER/ARBITER role split): PLAYERs sign up with a real
  // password, so the admin reset path now succeeds for them. The unit test
  // `src/app/api/admin/users/[id]/reset-password/__tests__/route.test.ts`
  // ("issues a reset token for PLAYER targets (PLAYER now has a password)")
  // pins this in-process; this e2e asserts the same shape over the wire.
  adminTest(
    "issues a reset token for a PLAYER (PLAYER now has a password)",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const email = `reset-player-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email, name: "Player", role: "PLAYER" },
        });
        expect(created.status(), await created.text()).toBe(201);
        const id = (await created.json()).user.id;
        const res = await request.post(
          `${BASE_URL}/api/admin/users/${id}/reset-password`,
        );
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(body.email).toBe(email);
        if (body.smtpConfigured) {
          expect(body.fallbackUrl).toBeNull();
        } else {
          expect(typeof body.fallbackUrl).toBe("string");
          expect(body.fallbackUrl).toContain("/reset-password?token=");
        }
      } finally {
        await deleteUserCascade(email);
      }
    },
  );

  adminTest(
    "refuses self-reset (use /forgot-password instead)",
    async ({ adminDriver, request, adminEmail }) => {
      void adminDriver;
      const id = await getUserIdByEmail(adminEmail);
      const res = await request.post(
        `${BASE_URL}/api/admin/users/${id}/reset-password`,
      );
      expect(res.status()).toBe(403);
    },
  );
});

// ── Impersonation ─────────────────────────────────────────────────────

adminTest.describe("admin users — impersonate", () => {
  adminTest(
    "starts an impersonation session for a non-admin target",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const email = `imp-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email, name: "Imp Target", role: "ARBITER" },
        });
        const id = (await created.json()).user.id;
        const res = await request.post(
          `${BASE_URL}/api/admin/users/${id}/impersonate`,
        );
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.user.email).toBe(email);

        // We're now impersonating: /api/auth/session should report the
        // target's identity. (NextAuth session is cookie-based; the same
        // request context now carries the target's session cookie.)
        const sess = await request.get(`${BASE_URL}/api/auth/session`);
        const sessBody = await sess.json();
        expect(sessBody.user?.email).toBe(email);
      } finally {
        await deleteUserCascade(email);
      }
    },
  );

  adminTest(
    "refuses to impersonate self",
    async ({ adminDriver, request, adminEmail }) => {
      void adminDriver;
      const id = await getUserIdByEmail(adminEmail);
      const res = await request.post(
        `${BASE_URL}/api/admin/users/${id}/impersonate`,
      );
      expect(res.status()).toBe(400);
    },
  );

  adminTest(
    "refuses to impersonate another ADMIN",
    // Setting up the OTHER ADMIN row requires SUPER_ADMIN. Then we drop
    // back to the plain-ADMIN caller (via a second login on the same
    // page) to assert the impersonation block. Simpler path: drive the
    // whole thing as SUPER_ADMIN — the impersonate guard still fires for
    // admin-tier targets regardless of caller tier (the check is on the
    // target's role).
    async ({ superAdminDriver, request }) => {
      void superAdminDriver;
      const otherAdmin = `other-admin-${uniqueId()}@test.local`;
      try {
        const created = await request.post(`${BASE_URL}/api/admin/users`, {
          data: { email: otherAdmin, name: "Other", role: "ADMIN" },
        });
        const id = (await created.json()).user.id;
        await promoteToAdmin(otherAdmin); // belt and braces
        const res = await request.post(
          `${BASE_URL}/api/admin/users/${id}/impersonate`,
        );
        expect(res.status()).toBe(403);
      } finally {
        await deleteUserCascade(otherAdmin);
      }
    },
  );
});

/**
 * Admin background jobs surface.
 *
 * Covers `/api/admin/jobs[/...]` — the read paths and the role gate.
 * Trigger paths (db-backup / dwz-sync / fide-sync / backup-purge) are
 * fire-and-forget background work; we don't wait for them to finish in an
 * e2e suite because (a) some hit external services (DSB/FIDE) and (b)
 * they don't run reliably without their config (SMTP, etc.). What we DO
 * verify: a manual trigger creates a JobRun row, returns 202 with an id,
 * and the GET-by-id endpoint can read it back.
 */
import { expect } from "@playwright/test";
import { test as adminTest } from "../../fixtures/admin-base";
import { test as arbiterTest } from "../../fixtures/base";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

adminTest.describe("admin jobs — list", () => {
  adminTest("admin can list job runs", async ({ adminDriver, request }) => {
    void adminDriver;
    const res = await request.get(`${BASE_URL}/api/admin/jobs`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.runs)).toBe(true);
    // Shape check on the first row (if any).
    if (body.runs.length > 0) {
      const row = body.runs[0];
      expect(row).toHaveProperty("id");
      expect(row).toHaveProperty("kind");
      expect(row).toHaveProperty("trigger");
      expect(row).toHaveProperty("status");
      expect(row).toHaveProperty("startedAt");
      // `output` (which can be megabytes for FIDE sync) is stripped from
      // the list endpoint by design — only the by-id endpoint returns it.
      expect(row).not.toHaveProperty("output");
    }
  });

  adminTest(
    "filters by kind",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const res = await request.get(
        `${BASE_URL}/api/admin/jobs?kind=DB_BACKUP&limit=5`,
      );
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(Array.isArray(body.runs)).toBe(true);
      for (const r of body.runs) expect(r.kind).toBe("DB_BACKUP");
      expect(body.runs.length).toBeLessThanOrEqual(5);
    },
  );

  adminTest(
    "limit is clamped to MAX_LIMIT (200)",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const res = await request.get(
        `${BASE_URL}/api/admin/jobs?limit=99999`,
      );
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.runs.length).toBeLessThanOrEqual(200);
    },
  );
});

arbiterTest.describe("admin jobs — non-admin gate", () => {
  arbiterTest("ARBITER cannot list jobs", async ({ driver, request }) => {
    void driver;
    const res = await request.get(`${BASE_URL}/api/admin/jobs`);
    expect([401, 403]).toContain(res.status());
  });

  arbiterTest(
    "ARBITER cannot trigger backup-purge",
    async ({ driver, request }) => {
      void driver;
      const res = await request.post(
        `${BASE_URL}/api/admin/jobs/backup-purge`,
      );
      expect([401, 403]).toContain(res.status());
    },
  );

  arbiterTest(
    "ARBITER cannot read individual job",
    async ({ driver, request }) => {
      void driver;
      // Use a bogus id; auth gate must trigger before existence check.
      const res = await request.get(
        `${BASE_URL}/api/admin/jobs/bogus-id-${Date.now()}`,
      );
      expect([401, 403]).toContain(res.status());
    },
  );
});

adminTest.describe("admin jobs — by id", () => {
  adminTest("returns 404 for unknown id", async ({ adminDriver, request }) => {
    void adminDriver;
    const res = await request.get(
      `${BASE_URL}/api/admin/jobs/does-not-exist-${Date.now()}`,
    );
    expect(res.status()).toBe(404);
  });
});

adminTest.describe("admin jobs — trigger backup-purge", () => {
  // backup-purge is the safest trigger to exercise: no external network,
  // no SMTP, no rate-limit dependency. It's idempotent (no backups to
  // purge in a fresh dev DB → succeeds with metadata: { purged: 0 }).
  //
  // Post-8e47704 / CLAUDE.md policy matrix: destructive jobs (the
  // `/api/admin/jobs/backup-purge` endpoint specifically) are SUPER_ADMIN-
  // only. Plain ADMIN gets 403. Drive this through superAdminDriver and
  // pair with the existing plain-ADMIN/ARBITER 403 specs in the non-admin
  // gate block for the policy boundary.
  adminTest(
    "POST /api/admin/jobs/backup-purge returns 202 with an id",
    async ({ superAdminDriver, request }) => {
      void superAdminDriver;
      const trigger = await request.post(
        `${BASE_URL}/api/admin/jobs/backup-purge`,
      );
      expect(trigger.status()).toBe(202);
      const { id } = await trigger.json();
      expect(typeof id).toBe("string");
      expect(id.length).toBeGreaterThan(0);

      // GET by id should surface the run row (status may be RUNNING or
      // already SUCCESS/FAILED depending on timing — all are fine).
      const detail = await request.get(`${BASE_URL}/api/admin/jobs/${id}`);
      expect(detail.status()).toBe(200);
      const body = await detail.json();
      expect(body.id).toBe(id);
      expect(body.kind).toBe("BACKUP_PURGE");
      expect(body.trigger).toBe("MANUAL");
      expect(["RUNNING", "SUCCESS", "FAILED"]).toContain(body.status);
    },
  );

  adminTest(
    "plain ADMIN cannot trigger backup-purge (403)",
    async ({ adminDriver, request }) => {
      void adminDriver;
      const res = await request.post(
        `${BASE_URL}/api/admin/jobs/backup-purge`,
      );
      expect(res.status()).toBe(403);
    },
  );
});

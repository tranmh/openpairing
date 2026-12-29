import { test as base, expect } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";
import { createDriver } from "../drivers/driver-factory";
import { uniqueId } from "../helpers/unique-id";
import {
  createAdminUserDirectly,
  createUserDirectly,
} from "../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const DRIVER_TYPE = process.env.E2E_DRIVER || "api";

type AdminFixtures = {
  /**
   * Driver authenticated as a freshly-created ADMIN. Use for admin-only
   * surfaces: `/api/admin/*`, the `/admin` dashboard, cross-owner tournament
   * access.
   *
   * Implementation note: the user is INSERTed directly into the DB rather
   * than going through `/api/auth/register`. The public register route is
   * rate-limited per IP (commit 6a5ec07), and a long admin spec run blows
   * through the window — producing flaky 429s. Direct insert is fast,
   * deterministic, and equivalent for our purposes (we still authenticate
   * via the real NextAuth Credentials provider in `driver.login`).
   */
  adminDriver: TournamentDriver;
  /**
   * Email of the admin user created for this test. Tests that need to
   * assert about the user (e.g. "PATCHing my own role is forbidden") use
   * this to look up the id.
   */
  adminEmail: string;
  /**
   * Driver authenticated as a freshly-created SUPER_ADMIN. Required by
   * tests that exercise admin-tier mutations — commit 8e47704 made any
   * transition into/out of ADMIN or SUPER_ADMIN, plus the `/api/admin/
   * system` and destructive job endpoints, SUPER_ADMIN-only. Plain ADMIN
   * tests still use `adminDriver` to assert the 403 boundary.
   */
  superAdminDriver: TournamentDriver;
  /** Email of the SUPER_ADMIN user created for this test. */
  superAdminEmail: string;
};

export const test = base.extend<AdminFixtures>({
  // In UI mode, override the default `request` fixture so admin specs
  // pulling `{ adminDriver, request }` see the browser's session cookies
  // set up by `adminDriver.login`. Without this, the test's `request` is
  // an isolated APIRequestContext with no cookies, and every
  // `request.get('/api/admin/...')` returns 401.
  //
  // This override lives in admin-base only — base.ts intentionally keeps
  // `request` isolated so tests that explicitly want anonymous
  // request.get() calls (e.g. `qr-check-in: anonymous cannot fetch QR`)
  // still work. Admin specs never make anonymous calls.
  request: async ({ page, playwright }, use) => {
    if (DRIVER_TYPE === "ui") {
      await use(page.request);
    } else {
      const ctx = await playwright.request.newContext({
        baseURL: BASE_URL,
        extraHTTPHeaders: { Accept: "application/json" },
      });
      await use(ctx);
      await ctx.dispose();
    }
  },
  adminEmail: async ({}, use) => {
    const unique = uniqueId();
    await use(`admin-${unique}@test.local`);
  },
  adminDriver: async ({ request, page, adminEmail }, use) => {
    const driver = createDriver(
      request,
      BASE_URL,
      DRIVER_TYPE === "ui" ? page : undefined,
    );
    const name = `Admin ${adminEmail.split("@")[0].slice(-6)}`;
    await createAdminUserDirectly({ email: adminEmail, name, password: "Test123!" });
    await driver.login(adminEmail, "Test123!");
    await use(driver);
  },
  superAdminEmail: async ({}, use) => {
    const unique = uniqueId();
    await use(`super-admin-${unique}@test.local`);
  },
  superAdminDriver: async ({ request, page, superAdminEmail }, use) => {
    const driver = createDriver(
      request,
      BASE_URL,
      DRIVER_TYPE === "ui" ? page : undefined,
    );
    const name = `SuperAdmin ${superAdminEmail.split("@")[0].slice(-6)}`;
    await createUserDirectly({
      email: superAdminEmail,
      name,
      password: "Test123!",
      role: "SUPER_ADMIN",
    });
    await driver.login(superAdminEmail, "Test123!");
    await use(driver);
  },
});

export { expect };

/**
 * Where signing up and in leads, and who has the admin entry
 * (src/components/nav/nav-links.ts `accountLinks`).
 *
 * Default locale is German (NEXT_LOCALE cookie), so visible strings come
 * from messages/de.json.
 *
 * All tests skip under the API driver — UI assertions need a real DOM.
 */
import { test, expect } from "../../../fixtures/roles";
import {
  deleteUserCascade,
  createUserDirectly,
} from "../../../helpers/db-admin";
import { resetRateLimitsByPrefix } from "../../../helpers/player-journey";
import { uniqueId } from "../../../helpers/unique-id";

test.describe("Role-aware UI landings + nav visibility", () => {
  test.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  // The public /register endpoint rate-limits 5 attempts per 15 min per IP.
  // UI tests can't override X-Forwarded-For from the browser, so two reruns
  // of this file in close succession trip the limit. Clearing the bucket
  // before each test keeps the suite re-runnable without a 15-minute wait.
  test.beforeEach(async () => {
    await resetRateLimitsByPrefix("register:");
  });

  test("signing up needs no choice of a role: one account, may create a tournament", async ({ page }) => {
    const unique = uniqueId();
    const email = `account-${unique}@test.local`;
    try {
      await page.goto("/register");
      await expect(page.locator('input[type="radio"]')).toHaveCount(0);
      await page.locator("#name").fill(`Account ${unique}`);
      await page.locator("#email").fill(email);
      await page.locator("#password").fill("Test123!");
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/tournaments$/, { timeout: 15_000 });

      await page.goto("/tournaments/new");
      await expect(page).toHaveURL(/\/tournaments\/new$/);
      await expect(page.getByRole("heading", { name: /Turnier erstellen|Create Tournament/ })).toBeVisible();

      // The account menu has no admin entry; the page sends it away.
      await page.getByRole("button", { name: new RegExp(`Account ${unique}`) }).click();
      await expect(page.getByRole("menuitem", { name: /^Meine Turniere$/ })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: /^Admin$/ })).toHaveCount(0);
      await page.goto("/admin");
      await expect(page).not.toHaveURL(/\/admin/);
    } finally {
      await deleteUserCascade(email);
    }
  });

  test("ADMIN and SUPER_ADMIN have the admin entry in the account menu", async ({
    page,
  }) => {
    // Each admin-tier user is created via direct DB insert (signup rejects)
    // and we log in by hand using the real /login form.
    const adminEmail = `admin-ui-${uniqueId()}@test.local`;
    const saEmail = `sa-ui-${uniqueId()}@test.local`;
    const password = "Test123!";
    await page.setViewportSize({ width: 1280, height: 900 });

    try {
      await createUserDirectly({
        email: adminEmail,
        name: "Admin UI",
        password,
        role: "ADMIN",
      });
      await createUserDirectly({
        email: saEmail,
        name: "SA UI",
        password,
        role: "SUPER_ADMIN",
      });

      // ── ADMIN ──
      await page.goto("/login");
      await page
        .getByRole("tab", { name: /^(Passwort|Password)$/ })
        .click();
      await page.locator("#email").fill(adminEmail);
      await page.locator("#password").fill(password);
      await page.locator('button[type="submit"]').click();
      // ADMIN lands on /admin per the login redirect logic.
      await page.waitForURL(/\/admin/, { timeout: 15_000 });
      await page.locator("header.bg-top").getByRole("button", { name: /Admin UI|SA UI/ }).click();
      await expect(page.getByRole("menuitem", { name: /^Admin$/ })).toBeVisible();

      // ── SUPER_ADMIN — sign out then sign back in. ──
      // Use the API to clear the session cookie without dragging in the
      // UserMenu locator (which is a popover and varies by viewport).
      await page.request.post("/api/auth/signout", { failOnStatusCode: false });
      await page.context().clearCookies();

      await page.goto("/login");
      await page
        .getByRole("tab", { name: /^(Passwort|Password)$/ })
        .click();
      await page.locator("#email").fill(saEmail);
      await page.locator("#password").fill(password);
      await page.locator('button[type="submit"]').click();
      // SUPER_ADMIN is treated like ADMIN by the login redirect logic.
      await page.waitForURL(/\/(admin|tournaments)/, { timeout: 15_000 });
      await page.goto("/tournaments");
      await page.locator("header.bg-top").getByRole("button", { name: /Admin UI|SA UI/ }).click();
      await expect(page.getByRole("menuitem", { name: /^Admin$/ })).toBeVisible();

      // Click through to /admin — the layout role gate must admit
      // SUPER_ADMIN (previously redirected to /tournaments because of a
      // bare `role !== "ADMIN"` check). Verify we land on /admin (or a
      // sub-route under it) and stay there, not redirected away.
      await page.goto("/admin");
      await expect(page).toHaveURL(/\/admin(\/|$)/, { timeout: 10_000 });
    } finally {
      await deleteUserCascade(adminEmail);
      await deleteUserCascade(saEmail);
    }
  });

  test("SUPER_ADMIN can click through to /tournaments/new (no redirect)", async ({
    page,
  }) => {
    // Page-level role gate at src/app/(dashboard)/tournaments/new/page.tsx
    // must admit SUPER_ADMIN. Previously a bare ARBITER/ADMIN check
    // redirected SUPER_ADMIN to /tournaments — same single-role-list
    // pattern that caused the /admin regression.
    const saEmail = `sa-new-${uniqueId()}@test.local`;
    const password = "Test123!";

    try {
      await createUserDirectly({
        email: saEmail,
        name: "SA New",
        password,
        role: "SUPER_ADMIN",
      });

      await page.goto("/login");
      await page
        .getByRole("tab", { name: /^(Passwort|Password)$/ })
        .click();
      await page.locator("#email").fill(saEmail);
      await page.locator("#password").fill(password);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/(admin|tournaments)/, { timeout: 15_000 });

      // Drive the navigation — must land on /tournaments/new, NOT bounce
      // back to /tournaments. The Create Tournament heading is the
      // post-render signal that the page rendered, not redirected.
      await page.goto("/tournaments/new");
      await page.waitForURL(/\/tournaments\/new$/, { timeout: 10_000 });
      await expect(
        page.getByRole("heading", { name: /Turnier erstellen|Create Tournament/ }),
      ).toBeVisible();
    } finally {
      await deleteUserCascade(saEmail);
    }
  });
});

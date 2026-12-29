/**
 * Role-aware UI landing pages and nav visibility.
 *
 * Source-of-truth for the role→destination mapping:
 *   - src/app/login/page.tsx:55-68   (login redirect by role)
 *   - src/app/register/page.tsx:58-77 (signup redirect by role)
 *   - src/components/nav/nav-links.ts (nav-link visibility)
 *   - src/app/(dashboard)/tournaments/new/page.tsx (URL-direct gate)
 *
 * Default locale is German (NEXT_LOCALE cookie), so visible strings come
 * from messages/de.json:
 *   - "Turniere" (Tournaments)
 *   - "Veranstaltungen" (Events)
 *   - "Wertungslisten" (Rating Lists)
 *   - "Admin"
 *   - "Neues Turnier" (New Tournament)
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

  test("PLAYER signs up → lands on /me, no arbiter nav, no New Tournament", async ({
    page,
  }) => {
    const unique = uniqueId();
    const email = `player-${unique}@test.local`;
    const name = `Player ${unique}`;
    const password = "Test123!";

    try {
      // ── Sign up via UI ──
      await page.goto("/register");
      await page.locator("#name").fill(name);
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      // PLAYER is the default-selected radio; no need to click.
      await page.locator('button[type="submit"]').click();

      // ── PLAYER post-signup landing — should be /me, NOT /tournaments. ──
      await page.waitForURL(/\/me$/, { timeout: 15_000 });
      expect(page.url()).toMatch(/\/me$/);

      // Nav must NOT contain Events / Rating Lists / Admin.
      // Use exact-match role=link queries to avoid matching badges or other
      // controls that happen to share the same text.
      await expect(
        page.getByRole("link", { name: /^Veranstaltungen$/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: /^Wertungslisten$/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: /^Admin$/ }),
      ).toHaveCount(0);

      // Tournaments page must NOT show "Neues Turnier" (New Tournament).
      await page.goto("/tournaments");
      await expect(
        page.getByRole("button", { name: /^(Neues Turnier|New Tournament)$/ }),
      ).toHaveCount(0);
    } finally {
      await deleteUserCascade(email);
    }
  });

  test("ARBITER signs up → lands on /tournaments, has New Tournament button", async ({
    page,
  }) => {
    const unique = uniqueId();
    const email = `arbiter-ui-${unique}@test.local`;
    const name = `Arbiter ${unique}`;
    const password = "Test123!";

    try {
      await page.goto("/register");
      await page.locator("#name").fill(name);
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      // Click ARBITER radio — the only non-default choice.
      await page.locator('input[value="ARBITER"]').click();
      await page.locator('button[type="submit"]').click();

      await page.waitForURL(/\/tournaments$/, { timeout: 15_000 });
      expect(page.url()).toMatch(/\/tournaments$/);

      // New Tournament button (link with button child).
      await expect(
        page.getByRole("button", { name: /^(Neues Turnier|New Tournament)$/ }),
      ).toBeVisible();

      // /tournaments/new should render the form (no redirect).
      await page.goto("/tournaments/new");
      await page.waitForURL(/\/tournaments\/new$/, { timeout: 10_000 });
      // Heading "Turnier erstellen" (Create Tournament).
      await expect(
        page.getByRole("heading", { name: /Turnier erstellen|Create Tournament/ }),
      ).toBeVisible();
    } finally {
      await deleteUserCascade(email);
    }
  });

  test("PLAYER navigating to /tournaments/new is redirected to /tournaments", async ({
    page,
  }) => {
    // Seed the PLAYER directly. The previous two specs in this file
    // already cover signup-via-form (with the rate-limit spoof inside
    // the ApiDriver); here we only care about the page-level role gate,
    // so a direct DB insert + real /login form is the lowest-flake path.
    // Public /register from a browser doesn't carry X-Forwarded-For
    // overrides, so chaining several UI signups against the same dev
    // server can trip the 5-per-15min per-IP rate limit.
    const unique = uniqueId();
    const email = `player-redir-${unique}@test.local`;
    const name = `Player ${unique}`;
    const password = "Test123!";

    try {
      await createUserDirectly({ email, name, password, role: "PLAYER" });

      await page.goto("/login");
      await page
        .getByRole("tab", { name: /^(Passwort|Password)$/ })
        .click();
      await page.locator("#email").fill(email);
      await page.locator("#password").fill(password);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/me$/, { timeout: 15_000 });

      // Drive the redirect: a fresh GET to /tournaments/new must land us
      // on /tournaments per the page-level role gate.
      await page.goto("/tournaments/new");
      await page.waitForURL(/\/tournaments$/, { timeout: 10_000 });
      expect(page.url()).toMatch(/\/tournaments$/);
    } finally {
      await deleteUserCascade(email);
    }
  });

  test("plain ADMIN sees /admin link; SUPER_ADMIN sees it too", async ({
    page,
  }) => {
    // Each admin-tier user is created via direct DB insert (signup rejects)
    // and we log in by hand using the real /login form.
    const adminEmail = `admin-ui-${uniqueId()}@test.local`;
    const saEmail = `sa-ui-${uniqueId()}@test.local`;
    const password = "Test123!";
    // A 1280 px laptop: the admin dashboard header keeps its work links
    // (incl. Admin) inline and the secondary ones under "More"
    // (src/components/nav/nav-links.ts, inline-nav.ts).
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
      await expect(
        page.getByRole("link", { name: /^Admin$/ }).first(),
      ).toBeVisible();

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
      // The Admin link must still be visible — getDashboardLinks treats
      // SUPER_ADMIN like ADMIN for nav purposes.
      await page.goto("/tournaments");
      await expect(
        page.getByRole("link", { name: /^Admin$/ }).first(),
      ).toBeVisible();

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

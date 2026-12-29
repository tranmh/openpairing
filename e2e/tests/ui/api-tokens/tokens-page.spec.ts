/**
 * UI flow for personal API tokens (docs/plans/mcp-full-surface.md A7,
 * checklist docs/qa/api-tokens.md):
 *
 *   /account/tokens: create (READ_WRITE + destructive) → one-time plaintext
 *   dialog (copy + MCP snippet) → dismiss → revoke with confirm → status pill.
 *   Admin: user table "API tokens" action → dialog lists the user's tokens
 *   → revoke with confirm.
 *
 * Each surface runs an axe WCAG 2 A/AA gate and saves screenshots at
 * 375 / 768 / 1280 px under test-results/qa-api-tokens/. Every test deletes
 * the users it created (`deleteUserCascade` in `finally`), like the API specs.
 *
 * Run: ./e2e/run.sh --driver ui -- tests/ui/api-tokens/
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { mintApiToken } from "../../../helpers/api-token";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";

const PASSWORD = "Test123!";

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

type Role = "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN" | "VIEWER";

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

/**
 * Run `body` with a role factory that records every user it creates, then
 * delete those users whatever the outcome (also when a later factory call
 * throws half-way through the setup).
 */
async function withUsers(
  roleFactory: (role: Role) => Promise<RoleIdentity>,
  body: (make: (role: Role) => Promise<RoleIdentity>) => Promise<void>,
): Promise<void> {
  const emails: string[] = [];
  try {
    await body(async (role) => {
      const user = await roleFactory(role);
      emails.push(user.email);
      return user;
    });
  } finally {
    for (const email of emails) await deleteUserCascade(email);
  }
}

async function loginUI(page: Page, email: string, password: string) {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  // Default tab is magic-link; switch to the password form once hydrated.
  for (let i = 0; i < 10; i++) {
    const passwordInput = page.locator("input#password");
    if (await passwordInput.isVisible().catch(() => false)) break;
    await page
      .getByRole("tab", { name: /^(Passwort|Password)$/ })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await page.waitForTimeout(300);
  }
  await page.locator("input#password").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator("input#email").fill(email);
  await page.locator("input#password").fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45_000 }),
    page.locator('form button[type="submit"]').click(),
  ]);
}

async function axeCheck(page: Page, label: string) {
  // A stacked toast fading out mid-scan reads as low contrast (see helper).
  await waitForAnimationsToSettle(page);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  if (axe.violations.length > 0) {
    console.error(`Axe violations on ${label}:`, JSON.stringify(axe.violations, null, 2));
  }
  expect(axe.violations, `axe must report zero WCAG 2 A/AA violations on ${label}`).toHaveLength(0);
}

async function snapViewports(page: Page, slug: string) {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    // No horizontal page scroll at any width (the token table scrolls inside its wrapper).
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${slug} @ ${vp.width}px must not scroll horizontally`).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/qa-api-tokens/${slug}-${vp.name}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

test.describe("/account/tokens", () => {
  test("anonymous visitors are sent to login with next=/account/tokens", async ({ page }) => {
    await page.goto("/account/tokens");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Ftokens|\/login\?next=\/account\/tokens/);
  });

  test("ARBITER: create → copy dialog → revoke", async ({ roleFactory, page, context }) => {
    // Chromium (the ui project) supports both permissions; a failed grant must fail the test.
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await withUsers(roleFactory, async (make) => {
      const arbiter = await make("ARBITER");
      await loginUI(page, arbiter.email, PASSWORD);

      await page.goto("/account/tokens", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("api-token-form")).toBeVisible();
      await expect(page.getByTestId("api-tokens-empty")).toBeVisible();
      await axeCheck(page, "/account/tokens (empty)");
      await snapViewports(page, "tokens-empty");

      // Destructive is gated on READ_WRITE.
      const destructive = page.getByTestId("api-token-destructive");
      await expect(destructive).toBeDisabled();
      await page.locator("#api-token-scope-READ_WRITE").check();
      await expect(destructive).toBeEnabled();
      await destructive.check();
      await page.locator("#api-token-scope-READ").check();
      await expect(destructive).toBeDisabled();
      await expect(destructive).not.toBeChecked();
      await page.locator("#api-token-scope-READ_WRITE").check();
      await destructive.check();

      // Empty name → inline validation, no request.
      await page.getByTestId("api-token-create").click();
      await expect(page.locator("#api-token-name")).toHaveAttribute("aria-invalid", "true");

      await page.locator("#api-token-name").fill("E2E Claude Desktop");
      await page.locator("#api-token-expiry").selectOption("30");
      await page.getByTestId("api-token-create").click();

      // One-time plaintext dialog.
      const dialog = page.getByTestId("api-token-plaintext-dialog");
      await expect(dialog).toBeVisible();
      const plaintext = (await page.getByTestId("api-token-plaintext").textContent())?.trim() ?? "";
      expect(plaintext).toMatch(/^opk_[0-9a-f]{64}$/);
      const snippet = (await dialog.getByTestId("mcp-config-snippet").textContent()) ?? "";
      const parsed = JSON.parse(snippet);
      expect(parsed.mcpServers.openpairing2.url).toMatch(/\/api\/mcp$/);
      expect(parsed.mcpServers.openpairing2.headers.Authorization).toBe(`Bearer ${plaintext}`);

      // Clipboard permission is granted, so only the success toast is acceptable.
      await dialog.getByRole("button", { name: /Token kopieren|Copy token/ }).click();
      await expect(page.getByText(/^(In die Zwischenablage kopiert|Copied to clipboard)$/).first()).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(plaintext);

      await axeCheck(page, "/account/tokens (plaintext dialog)");
      await snapViewports(page, "tokens-plaintext-dialog");

      await page.getByTestId("api-token-plaintext-done").click();
      await expect(dialog).toBeHidden();

      // The plaintext is gone for good; the table only shows the prefix.
      const row = page.getByTestId("api-token-row").filter({ hasText: "E2E Claude Desktop" });
      await expect(row).toBeVisible();
      await expect(row).toContainText(plaintext.slice(0, 10));
      await expect(page.getByText(plaintext)).toHaveCount(0);
      await expect(row).toHaveAttribute("data-status", "active");
      await axeCheck(page, "/account/tokens (one token)");
      await snapViewports(page, "tokens-list");

      // Revoke with confirm.
      await row.getByRole("button", { name: /E2E Claude Desktop/ }).click();
      await page.getByTestId("api-token-revoke-confirm").click();
      await expect(page.getByText(/Token widerrufen|Token revoked/).first()).toBeVisible();
      await expect(row).toHaveAttribute("data-status", "revoked");
      await expect(row.getByRole("button")).toHaveCount(0);

      // Survives a reload (server-rendered list).
      await page.reload();
      await expect(
        page.getByTestId("api-token-row").filter({ hasText: "E2E Claude Desktop" }),
      ).toHaveAttribute("data-status", "revoked");
    });
  });

  test("PLAYER sees the page and the user-menu entry", async ({ roleFactory, page }) => {
    await withUsers(roleFactory, async (make) => {
      const player = await make("PLAYER");
      await loginUI(page, player.email, PASSWORD);
      await page.goto("/account/profile", { waitUntil: "domcontentloaded" });
      await page.locator('a[href="/account/tokens"]').first().click();
      await expect(page).toHaveURL(/\/account\/tokens$/);
      await expect(page.getByTestId("api-token-form")).toBeVisible();
      await axeCheck(page, "/account/tokens (PLAYER)");
    });
  });

  test("EN + ar (RTL) + zh render without overflow", async ({ roleFactory, page, context }) => {
    await withUsers(roleFactory, async (make) => {
      const arbiter = await make("ARBITER");
      await loginUI(page, arbiter.email, PASSWORD);
      for (const locale of ["en", "ar", "zh"]) {
        await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: page.url() }]);
        await page.goto("/account/tokens", { waitUntil: "domcontentloaded" });
        await expect(page.getByTestId("api-token-form")).toBeVisible();
        await axeCheck(page, `/account/tokens (${locale})`);
        await snapViewports(page, `tokens-${locale}`);
      }
    });
  });
});

test.describe("admin tokens dialog", () => {
  test("ADMIN lists and revokes an ARBITER's token", async ({ roleFactory, page }) => {
    await withUsers(roleFactory, async (make) => {
      const target = await make("ARBITER");
      const minted = await mintApiToken(target.driver, { name: "Target token" });
      const admin = await make("ADMIN");
      await loginUI(page, admin.email, PASSWORD);

      await page.goto("/admin/users", { waitUntil: "domcontentloaded" });
      await page
        .getByRole("button", { name: new RegExp(`API-Tokens: ${target.name}|API tokens: ${target.name}`) })
        .click();
      const dialog = page.getByTestId("admin-user-tokens-dialog");
      await expect(dialog).toBeVisible();
      const row = dialog.getByTestId("api-token-row").filter({ hasText: "Target token" });
      await expect(row).toHaveAttribute("data-status", "active");
      await expect(row).toContainText(minted.apiToken.prefix);
      await axeCheck(page, "/admin/users (tokens dialog)");
      await snapViewports(page, "admin-tokens-dialog");

      await row.getByRole("button").click();
      await page.getByTestId("api-token-revoke-confirm").click();
      await expect(row).toHaveAttribute("data-status", "revoked");
    });
  });

  test("plain ADMIN cannot open tokens of an admin-tier user", async ({ roleFactory, page }) => {
    await withUsers(roleFactory, async (make) => {
      const otherAdmin = await make("ADMIN");
      const admin = await make("ADMIN");
      await loginUI(page, admin.email, PASSWORD);
      await page.goto("/admin/users", { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("button", {
          name: new RegExp(`API-Tokens: ${otherAdmin.name}|API tokens: ${otherAdmin.name}`),
        }),
      ).toBeDisabled();
    });
  });
});

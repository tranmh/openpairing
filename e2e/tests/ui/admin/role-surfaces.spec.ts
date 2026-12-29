/**
 * UI QA pass for the SUPER_ADMIN-only admin surfaces + user-table
 * permission sweep (docs/qa/admin-super-admin-surfaces.md).
 *
 * Matrix driven here: role (ADMIN, SUPER_ADMIN) × page (jobs, system,
 * users, audit) × viewport (375/768/1280) × locale (DE default + EN
 * spot-check; FR/RO key existence is guaranteed by the i18n parity vitest).
 *
 * Each cell asserts the role-dependent affordances, runs an axe WCAG 2 A/AA
 * scan, and saves a screenshot artifact under test-results/qa-admin/.
 *
 * Run: ./e2e/run.sh --driver ui -- tests/ui/admin/
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/roles";
import { UiDriver } from "../../../drivers/ui-driver";
import { deleteJobRunDirect, insertJobRunDirect } from "../../../helpers/db-admin";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const PASSWORD = "Test123!";

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

async function axeCheck(page: Page, label: string) {
  // Toasts (e.g. after the role change) fade in/out; scan the settled page.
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
    // The header and table wrappers change shape per breakpoint (hamburger,
    // icon-only user menu, horizontally scrolling tables), so the WCAG gate
    // runs in every cell, not just at the default 1280 px.
    await axeCheck(page, `${slug} @ ${vp.width}px`);
    await page.screenshot({
      path: `test-results/qa-admin/${slug}-${vp.name}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

test.describe("plain ADMIN — admin surfaces", () => {
  test("system/audit hidden + redirected; backup-purge absent; user-table affordances locked", async ({
    roleFactory,
    page,
  }) => {
    const admin = await roleFactory("ADMIN");
    // An admin-tier row the table must render as locked for a plain ADMIN.
    const otherSuper = await roleFactory("SUPER_ADMIN");
    await new UiDriver(page, BASE_URL).login(admin.email, PASSWORD);

    // /admin/jobs — tabs filtered, destructive trigger hidden.
    await page.goto("/admin/jobs");
    const tablist = page.getByRole("tablist");
    await expect(tablist.getByRole("tab", { name: /^(Benutzer|Users)$/ })).toBeVisible();
    await expect(tablist.getByRole("tab", { name: "System" })).toHaveCount(0);
    await expect(tablist.getByRole("tab", { name: /Audit/ })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Backup-Aufräumung starten|Run backup purge/ }),
    ).toHaveCount(0);
    // Non-destructive triggers stay available.
    await expect(
      page.getByRole("button", { name: /Datenbank-Backup erstellen|Run DB backup/ }),
    ).toBeVisible();
    await axeCheck(page, "ADMIN /admin/jobs");
    await snapViewports(page, "admin-jobs");

    // Direct URLs to SUPER_ADMIN-only pages bounce back to /admin/jobs.
    await page.goto("/admin/system");
    await page.waitForURL(/\/admin\/jobs$/);
    await page.goto("/admin/audit");
    await page.waitForURL(/\/admin\/jobs$/);

    // /admin/users — admin-tier rows are fully locked for a plain ADMIN.
    await page.goto("/admin/users");
    const superRow = page.getByRole("row").filter({ hasText: otherSuper.email });
    await expect(superRow).toHaveCount(1);
    // Static role tag instead of a select.
    await expect(superRow.locator("select")).toHaveCount(0);
    // exact: the row also contains the user's display name "SUPER_ADMIN <id>".
    await expect(superRow.getByText("SUPER_ADMIN", { exact: true })).toBeVisible();
    // Impersonate / reset / delete disabled.
    const superRowButtons = superRow.getByRole("button");
    const buttonCount = await superRowButtons.count();
    expect(buttonCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < buttonCount; i++) {
      await expect(superRowButtons.nth(i)).toBeDisabled();
    }
    // The create dialog must not offer the admin tier to a plain ADMIN.
    await page
      .getByRole("button", { name: /Benutzer hinzufügen|Add user/ })
      .click();
    const dialogSelect = page.locator(".bg-form-card select");
    await expect(dialogSelect.locator("option")).toHaveText(["ARBITER", "PLAYER"]);
    await axeCheck(page, "ADMIN /admin/users (create dialog open)");
    await page.getByRole("button", { name: /Abbrechen|Cancel/ }).click();
    await snapViewports(page, "admin-users");
  });
});

test.describe("SUPER_ADMIN — admin surfaces", () => {
  test("system + audit reachable; backup-purge present; role change lands in the audit log", async ({
    roleFactory,
    page,
  }) => {
    const su = await roleFactory("SUPER_ADMIN");
    const target = await roleFactory("PLAYER");
    await new UiDriver(page, BASE_URL).login(su.email, PASSWORD);

    // /admin/jobs — full tab set + destructive trigger.
    await page.goto("/admin/jobs");
    const tablist = page.getByRole("tablist");
    await expect(tablist.getByRole("tab", { name: "System" })).toBeVisible();
    await expect(tablist.getByRole("tab", { name: /^(Audit-Log|Audit log)$/ })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Backup-Aufräumung starten|Run backup purge/ }),
    ).toBeVisible();
    await snapViewports(page, "super-admin-jobs");

    // /admin/system renders its sections.
    await page.goto("/admin/system");
    await expect(page.getByRole("heading", { name: /^(Datenbank|Database)$/ })).toBeVisible();
    await axeCheck(page, "SUPER_ADMIN /admin/system");
    await snapViewports(page, "super-admin-system");

    // Change the PLAYER's role via the table select…
    await page.goto("/admin/users");
    const targetRow = page.getByRole("row").filter({ hasText: target.email });
    await targetRow.locator("select").selectOption("ARBITER");
    await expect(targetRow.locator("select")).toHaveValue("ARBITER", { timeout: 15_000 });
    await axeCheck(page, "SUPER_ADMIN /admin/users");

    // …and verify the USER_ROLE_CHANGED row shows up in the audit log.
    await page.goto("/admin/audit");
    const auditRow = page
      .getByRole("row")
      .filter({ hasText: target.email })
      .filter({ hasText: /Rolle geändert|Role changed/ });
    await expect(auditRow.first()).toBeVisible();
    await expect(auditRow.first().getByText("PLAYER → ARBITER")).toBeVisible();
    await axeCheck(page, "SUPER_ADMIN /admin/audit");
    await snapViewports(page, "super-admin-audit");

    // EN locale spot-check (FR/RO key parity is covered by vitest).
    await page.context().addCookies([
      { name: "NEXT_LOCALE", value: "en", url: page.url() },
    ]);
    await page.reload();
    await expect(
      page.getByRole("tablist").getByRole("tab", { name: "Audit log" }),
    ).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Actor" })).toBeVisible();
  });
});

test.describe("SUPER_ADMIN — job output", () => {
  test("an expanded long job output is a named, focusable scroll region", async ({
    roleFactory,
    page,
  }) => {
    const su = await roleFactory("SUPER_ADMIN");
    // 400 lines: far taller than the <pre>'s 60vh cap, so it scrolls.
    const output = Array.from({ length: 400 }, (_, i) => `line ${i + 1}: synced`).join("\n");
    const runId = await insertJobRunDirect({ kind: "DB_BACKUP", output });
    try {
      await new UiDriver(page, BASE_URL).login(su.email, PASSWORD);
      await page.goto("/admin/jobs");
      // The run starts in 2099, so it is the newest (first) row.
      const firstRow = page.locator("table.bg-table tbody tr").first();
      await firstRow.getByRole("button", { name: /^(Ausgabe anzeigen|Show output)$/ }).click();
      const pre = page.locator("table.bg-table pre");
      await expect(pre).toContainText("line 400: synced");
      const scrolls = await pre.evaluate((el) => el.scrollHeight > el.clientHeight);
      expect(scrolls, "the job output must overflow its <pre> for this check").toBe(true);
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await axeCheck(page, `SUPER_ADMIN /admin/jobs (long output open) @ ${width}px`);
      }
    } finally {
      await deleteJobRunDirect(runId);
    }
  });
});

test.describe("SUPER_ADMIN — running job badge", () => {
  // The "Läuft" / "Running" tag (.bg-tag.live) shows only while a JobRun is
  // RUNNING. A freshly seeded DB has one (the seeded broadcast source's
  // poller), an older DB usually not, so the contrast gate above passed or
  // failed depending on the DB. This cell pins the RUNNING state itself.
  test("a RUNNING job's status tag passes the WCAG 2 AA contrast gate", async ({
    roleFactory,
    page,
  }) => {
    const su = await roleFactory("SUPER_ADMIN");
    const runId = await insertJobRunDirect({
      kind: "BROADCAST_POLL",
      output: "",
      status: "RUNNING",
    });
    try {
      await new UiDriver(page, BASE_URL).login(su.email, PASSWORD);
      await page.goto("/admin/jobs");
      // The run starts in 2099, so it is the newest (first) row.
      const firstRow = page.locator("table.bg-table tbody tr").first();
      await expect(firstRow.locator(".bg-tag.live")).toHaveText(/^(Läuft|Running)$/);
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await axeCheck(page, `SUPER_ADMIN /admin/jobs (RUNNING run) @ ${width}px`);
      }
    } finally {
      await deleteJobRunDirect(runId);
    }
  });
});

/**
 * Runtime settings — `GET/PUT /api/admin/settings` and the "Runtime settings"
 * card on Admin → System (src/lib/app-settings.ts).
 *
 * One setting so far: `notify.adminEnabled`, the admin alerts (5xx / job
 * failures / new users / daily digest), which overrides the
 * ADMIN_NOTIFICATION_ENABLED environment variable. SUPER_ADMIN only; a change
 * is audited as SYSTEM_SETTING_CHANGED with before / after.
 *
 * The setting is global state on the shared test DB, so the specs run
 * serially, snapshot the stored value first and restore it exactly afterwards
 * (row or no row). They never switch real alerting ON: they only switch it off
 * and back to what was stored.
 *
 * Run (API part): npx playwright test --config e2e/playwright.config.ts \
 *   e2e/tests/admin/app-settings.spec.ts
 * The UI part needs E2E_DRIVER=ui.
 */
import { expect } from "@playwright/test";
import { test as adminTest } from "../../fixtures/admin-base";
import { test as arbiterTest } from "../../fixtures/base";
import {
  getAppSettingDirect,
  getLatestAdminAuditEvent,
  restoreAppSettingDirect,
} from "../../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const KEY = "notify.adminEnabled";
const ENDPOINT = `${BASE_URL}/api/admin/settings`;

interface SettingState {
  key: string;
  value: boolean;
  source: "database" | "environment";
  environmentValue: boolean;
}

adminTest.describe("runtime settings — API", () => {
  adminTest.describe.configure({ mode: "serial" });
  let snapshot: string | null = null;

  adminTest.beforeAll(async () => {
    snapshot = await getAppSettingDirect(KEY);
  });
  adminTest.afterAll(async () => {
    await restoreAppSettingDirect(KEY, snapshot);
  });

  adminTest("a SUPER_ADMIN reads every setting with its source", async ({ superAdminDriver, request }) => {
    void superAdminDriver;
    const res = await request.get(ENDPOINT);
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { settings: SettingState[] };
    const setting = body.settings.find((s) => s.key === KEY);
    expect(setting).toBeDefined();
    expect(typeof setting!.value).toBe("boolean");
    expect(["database", "environment"]).toContain(setting!.source);
    expect(typeof setting!.environmentValue).toBe("boolean");
  });

  adminTest(
    "PUT stores the value, the GET reflects it, and the change is audited; a repeat is a no-op",
    async ({ superAdminDriver, superAdminEmail, request }) => {
      void superAdminDriver;
      // Only ever switch alerts OFF on a shared server; afterAll restores the stored value.
      const off = await request.put(ENDPOINT, { data: { key: KEY, value: false } });
      expect(off.status()).toBe(200);
      expect(((await off.json()) as { setting: SettingState }).setting).toMatchObject({
        key: KEY,
        value: false,
        source: "database",
      });
      expect(await getAppSettingDirect(KEY)).toBe("false");

      const audit = await getLatestAdminAuditEvent("SYSTEM_SETTING_CHANGED");
      expect(audit).not.toBeNull();
      expect(audit!.actorEmail).toBe(superAdminEmail);
      expect(audit!.payload).toMatchObject({ key: KEY, after: "false" });

      const again = await request.put(ENDPOINT, { data: { key: KEY, value: false } });
      expect(((await again.json()) as { changed: boolean }).changed).toBe(false);

      // Back to the server default: the row is gone, the environment decides.
      const reset = await request.put(ENDPOINT, { data: { key: KEY, value: null } });
      expect(reset.status()).toBe(200);
      expect(await getAppSettingDirect(KEY)).toBeNull();
      const after = (await (await request.get(ENDPOINT)).json()) as { settings: SettingState[] };
      expect(after.settings.find((s) => s.key === KEY)).toMatchObject({ source: "environment" });
      const resetAudit = await getLatestAdminAuditEvent("SYSTEM_SETTING_CHANGED");
      expect(resetAudit!.payload).toMatchObject({ key: KEY, before: "false", after: "environment" });
    },
  );

  adminTest("PUT refuses an unknown key and a value of the wrong type (400)", async ({ superAdminDriver, request }) => {
    void superAdminDriver;
    expect((await request.put(ENDPOINT, { data: { key: "dwz.syncSource", value: true } })).status()).toBe(400);
    expect((await request.put(ENDPOINT, { data: { key: KEY, value: "false" } })).status()).toBe(400);
  });

  adminTest("a plain ADMIN can neither read nor change the settings (403)", async ({ adminDriver, request }) => {
    void adminDriver;
    expect((await request.get(ENDPOINT)).status()).toBe(403);
    expect((await request.put(ENDPOINT, { data: { key: KEY, value: false } })).status()).toBe(403);
  });
});

arbiterTest.describe("runtime settings — non-admin gate", () => {
  arbiterTest("an arbiter is refused", async ({ driver, request }) => {
    void driver;
    expect([401, 403]).toContain((await request.get(ENDPOINT)).status());
    expect([401, 403]).toContain(
      (await request.put(ENDPOINT, { data: { key: KEY, value: false } })).status(),
    );
  });
});

adminTest.describe("runtime settings — Admin → System card and the alerts-off banner", () => {
  adminTest.describe.configure({ mode: "serial" });
  let snapshot: string | null = null;

  adminTest.beforeAll(async () => {
    snapshot = await getAppSettingDirect(KEY);
  });
  adminTest.afterAll(async () => {
    await restoreAppSettingDirect(KEY, snapshot);
  });

  adminTest(
    "switching alerts off asks first and the banner appears without a reload; switching back restores the state",
    async ({ superAdminDriver, page }) => {
      adminTest.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
      void superAdminDriver;
      // Start from whatever is stored (never switch real alerting ON for a
      // shared server); off is reached from either state.
      await page.goto(`${BASE_URL}/admin/system`);
      await expect(page.getByRole("heading", { name: "Laufzeiteinstellungen" })).toBeVisible();
      const toggle = page.getByTestId("admin-alerts-toggle");
      const banner = page.getByTestId("admin-alerts-off-banner");
      const startedOn = (await toggle.textContent())?.includes("Ausschalten") ?? false;

      if (startedOn) {
        await expect(banner).toHaveCount(0);
        await toggle.click();
        // Nothing is saved before the confirmation.
        await expect(page.getByRole("alertdialog")).toBeVisible();
        expect(await getAppSettingDirect(KEY)).toBe(snapshot);
        await page.getByTestId("admin-alerts-confirm-off").click();
        await expect(toggle).toHaveText("Einschalten");
        expect(await getAppSettingDirect(KEY)).toBe("false");
        // The layout's banner follows the save — no page.goto in between.
        await expect(banner).toBeVisible();

        // And back on: the banner leaves, again without a reload.
        await toggle.click();
        await expect(toggle).toHaveText("Ausschalten");
        await expect(banner).toHaveCount(0);
      } else {
        // Alerts are off already (stored or by the environment): the banner shows.
        await expect(banner).toBeVisible();
      }
      // afterAll restores the stored value exactly (row or no row).
    },
  );
});

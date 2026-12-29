/**
 * Arbiter read-only access — UI surface.
 *
 * Arbiter A owns a tournament; arbiter B (foreign) browses it read-only:
 *   - /tournaments shows the My/All segmented control; B's "My" list is
 *     empty, "All" contains A's tournament with the read-only badge
 *   - opening it renders the dashboard with the read-only hero pill
 *   - operational tabs (Aktivität/Backups/Anmeldungen/Check-in) are absent
 *   - overview shows no edit toolbar buttons, no invite panel
 *   - direct URL to /activity redirects back to the overview
 *   - axe scan on the list (All scope) and the read-only overview
 *
 * Default locale is German (NEXT_LOCALE cookie):
 *   tabMyTournaments  = "Meine Turniere"
 *   tabAllTournaments = "Alle Turniere"
 *   readOnlyBadge     = "Nur Lesen"
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../../../fixtures/roles";
import { deleteUserCascade } from "../../../helpers/db-admin";
import { TournamentBuilder } from "../../../data/tournament-builder";

test.describe("Arbiter read-only access (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("foreign arbiter browses another arbiter's tournament read-only", async ({
    page,
    roleFactory,
  }) => {
    // ── Setup via API: A owns a tournament, B is unrelated. ──
    const a = await roleFactory("ARBITER");
    const b = await roleFactory("ARBITER");
    try {
      const t = await a.driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).build(),
      );
      const id = t.id as string;
      const name = t.name as string;

      // ── B logs in through the real form (password tab, not magic link). ──
      await page.goto("/login");
      await page.getByRole("tab", { name: /^(Passwort|Password)$/ }).click();
      await page.locator("#email").fill(b.email);
      await page.locator("#password").fill("Test123!");
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/tournaments/, { timeout: 15_000 });

      // ── List: segmented control present, My empty, All shows A's card. ──
      const myTab = page.getByRole("link", { name: /Meine Turniere/ });
      const allTab = page.getByRole("link", { name: /Alle Turniere/ });
      await expect(myTab).toBeVisible();
      await expect(allTab).toBeVisible();
      await expect(page.getByText(name)).toHaveCount(0);

      await allTab.click();
      await page.waitForURL(/scope=all/);
      const card = page.getByText(name).first();
      await expect(card).toBeVisible();
      await expect(page.getByText("Nur Lesen").first()).toBeVisible();

      // ── Axe scan on the All-scope list. ──
      const listScan = await new AxeBuilder({ page }).analyze();
      expect(
        listScan.violations.filter((v) => v.impact === "critical"),
      ).toEqual([]);

      // ── Detail: read-only pill, no operational tabs, no edit toolbar. ──
      await page.goto(`/tournaments/${id}`);
      await expect(page.getByText("Nur Lesen").first()).toBeVisible();

      const tablist = page.getByRole("tablist", {
        name: "Tournament sections",
      });
      await expect(tablist).toBeVisible();
      // A tab's accessible name is "<label> — <help text>" since d3910d6b
      // (per-section help tooltips): match the label at its start, or the
      // Overview tab's help ("… letzten Aktivitäten") counts as the Activity tab.
      for (const hidden of [/^Aktivität/, /^Backups/, /^Anmeldungen/, /^Check-in/i]) {
        await expect(
          tablist.getByRole("tab", { name: hidden }),
        ).toHaveCount(0);
      }
      // Settings stays reachable as a view-only surface.
      await expect(
        tablist.getByRole("tab", { name: /^Einstellungen/ }),
      ).toBeVisible();

      // No mutating toolbar buttons / invite panel on the overview.
      for (const gone of [
        /Duplizieren|Duplicate/,
        /Setup bearbeiten|Edit Setup/,
        /Backup wiederherstellen|Restore/,
      ]) {
        await expect(page.getByRole("button", { name: gone })).toHaveCount(0);
      }
      // Data exports stay available read-only.
      await expect(
        page.getByRole("button", { name: /DWZ/ }).first(),
      ).toBeVisible();

      // ── Axe scan on the read-only overview. ──
      const detailScan = await new AxeBuilder({ page }).analyze();
      expect(
        detailScan.violations.filter((v) => v.impact === "critical"),
      ).toEqual([]);

      // ── Direct URL to a hidden operational page bounces to overview. ──
      await page.goto(`/tournaments/${id}/activity`);
      await page.waitForURL(new RegExp(`/tournaments/${id}$`), {
        timeout: 15_000,
      });
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(b.email);
    }
  });
});

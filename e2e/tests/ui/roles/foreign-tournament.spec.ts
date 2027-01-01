/**
 * "Meine Turniere" and someone else's tournament (docs/plans/one-account.md):
 * the page separates "Ich spiele mit" and "Ich leite" and never lists other
 * accounts' tournaments; the dashboard of one leads to its public page.
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../../../fixtures/roles";
import { deleteUserCascade } from "../../../helpers/db-admin";
import { TournamentBuilder } from "../../../data/tournament-builder";

test.describe("My tournaments and someone else's (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("tabs, no foreign tournament, its dashboard leads to the public page", async ({ page, roleFactory }) => {
    const a = await roleFactory("ARBITER");
    const b = await roleFactory("ARBITER");
    try {
      const t = await a.driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build());
      await page.goto("/login");
      await page.getByRole("tab", { name: /^(Passwort|Password)$/ }).click();
      await page.locator("#email").fill(b.email);
      await page.locator("#password").fill("Test123!");
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/tournaments/, { timeout: 15_000 });

      await expect(page.getByRole("link", { name: /Alle Turniere/ })).toHaveCount(0);
      for (const tab of [/Ich spiele mit/, /Ich leite/]) {
        await page.getByRole("link", { name: tab }).click();
        await expect(page.getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
        await expect(page.getByText(t.name as string)).toHaveCount(0);
      }
      const scan = await new AxeBuilder({ page }).analyze();
      expect(scan.violations.filter((v) => v.impact === "critical")).toEqual([]);

      for (const path of ["", "/activity", "/pairings", "/edit"]) {
        await page.goto(`/tournaments/${t.id}${path}`);
        await expect(page).toHaveURL(/\/public\/tournaments\//);
      }
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(b.email);
    }
  });
});

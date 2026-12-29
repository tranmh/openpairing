/**
 * Player remarks + age classes in the browser
 * (docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase B).
 *
 *   - the age-class column is shown by default once the tournament has
 *     classes, with the youngest class each player fits ("–" for none)
 *   - remarks entered in the player form; the staff remark column switched
 *     on in the column picker survives a reload (localStorage)
 *   - the public players page shows the public remark, never the staff one
 *   - the settings' chip picker reflects the stored classes and toggles
 *
 * Run: E2E_DRIVER=ui BASE_URL=http://localhost:<port> npx playwright test \
 *      --config e2e/playwright.config.ts player-remarks
 */
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { PlayerBuilder } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const PUBLIC_NOTE = "Kommt erst zur 2. Runde";
const STAFF_NOTE = "Startgeld offen QWERTZ";

test.describe("player remarks and age classes (UI)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("age-class column, remarks via the form, persisted column choice, public page", async ({
    driver,
    page,
  }) => {
    const slug = uniqueSlug("remarks-ui");
    const t = await driver.createTournament({
      ...new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
      ageGroups: "U18,U12",
      cutoffDate: "2026-01-01",
    });
    await driver.addPlayersBulk(t.id, [
      PlayerBuilder.create(1).withName("Kind, Karla").withRating(1300).withBirthDate("2015-03-01").build(),
      PlayerBuilder.create(2).withName("Jugend, Jan").withRating(1500).withBirthDate("2008-01-01").build(),
      PlayerBuilder.create(3).withName("Erwachsen, Ede").withRating(1900).withBirthDate("2007-12-31").build(),
    ]);

    await page.goto(`/tournaments/${t.id}/players`);
    const row = (name: string) => page.locator("tbody tr", { hasText: name });
    await expect(row("Kind, Karla")).toBeVisible();

    // ── age-class column shown by default (classes configured)
    await expect(page.locator("thead")).toContainText("Altersklasse");
    await expect(row("Kind, Karla")).toContainText("U12");
    await expect(row("Jugend, Jan")).toContainText("U18");
    await expect(row("Erwachsen, Ede")).not.toContainText(/U1[28]/);

    // ── remarks via the player form
    await row("Kind, Karla").getByRole("button", { name: "Bearbeiten" }).click();
    await page.locator("#publicRemark").fill(PUBLIC_NOTE);
    await page.locator("#staffRemark").fill(STAFF_NOTE);
    await page.getByRole("button", { name: "Speichern & Schließen" }).click();
    await expect(page.locator("#staffRemark")).toBeHidden();

    // ── switch the staff remark column on; it survives a reload
    await page.getByRole("button", { name: "Spalten" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Interne Bemerkung" }).click();
    await page.keyboard.press("Escape");
    await expect(row("Kind, Karla")).toContainText(STAFF_NOTE);
    await page.reload();
    await expect(page.locator("thead")).toContainText("Interne Bemerkung");
    await expect(row("Kind, Karla")).toContainText(STAFF_NOTE);

    // ── public players page: the public remark only
    await page.goto(`/public/tournaments/${slug}/players`);
    await expect(page.getByTestId("players-remark-header")).toBeVisible();
    await expect(page.getByText(PUBLIC_NOTE)).toBeVisible();
    expect(await page.content()).not.toContain(STAFF_NOTE);

    // ── settings: the chip picker reflects and toggles the stored classes
    await page.goto(`/tournaments/${t.id}/edit`);
    const presets = page.getByTestId("age-class-presets");
    await expect(presets.getByRole("button", { name: "U18" })).toHaveAttribute("aria-pressed", "true");
    await expect(presets.getByRole("button", { name: "U12" })).toHaveAttribute("aria-pressed", "true");
    const u14 = presets.getByRole("button", { name: "U14" });
    await expect(u14).toHaveAttribute("aria-pressed", "false");
    await u14.click();
    await expect(u14).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#cutoffDate")).toHaveValue("2026-01-01");
  });
});

import {
  test as base,
  expect,
  type PlaywrightWorkerArgs,
} from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueSlug, uniqueId, uniqueEmail } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { UiPortalDriver } from "../../../drivers/ui-portal-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";
import AxeBuilder from "@axe-core/playwright";

/**
 * UI smoke + flow for the team-captain registration mode of the public
 * register page (docs/plans/team-captain-registration.md).
 *
 * Mirrors player-journey/ui/registration-form.spec.ts: the tournament is
 * seeded through an isolated API driver, the browser only drives the
 * register page. The captain's portal auth is a signed cookie (set via
 * UiPortalDriver.authenticateAsPlayer) — the magic-link email round-trip is
 * not what this spec exercises.
 */
const test = base.extend<Record<string, never>>({});

const BASE = process.env.BASE_URL || "http://localhost:3000";

async function seedTeamTournament(
  playwright: PlaywrightWorkerArgs["playwright"],
  slug: string,
): Promise<{ id: string }> {
  const apiCtx = await playwright.request.newContext();
  const apiDriver = new ApiDriver(apiCtx, BASE);
  const arbEmail = `treg-ui-${uniqueId()}@e2e-test.local`;
  await apiDriver.registerUser("Team Reg UI", arbEmail, "Test123!");
  await promoteToArbiter(arbEmail);
  await apiDriver.login(arbEmail, "Test123!");

  const tournament = await apiDriver.createTournament(
    new TournamentBuilder()
      .swissTeam(4)
      .withRounds(5)
      .withPublicSlug(slug)
      .withRegistration(true)
      .withTeamRegistration(true)
      .build(),
  );
  await apiCtx.dispose();
  return tournament;
}

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 900 },
];
const LOCALES = ["de", "en"] as const;

test.describe("Team registration form — UI smoke", () => {
  for (const vp of VIEWPORTS) {
    for (const locale of LOCALES) {
      test(`renders at ${vp.name} (${vp.width}px) in ${locale}`, async ({
        page,
        playwright,
      }) => {
        const slug = uniqueSlug(`treg-ui-${locale}`);
        const tournament = await seedTeamTournament(playwright, slug);

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.context().addCookies([
          { name: "NEXT_LOCALE", value: locale, url: BASE },
        ]);

        // Authenticated captain — the signed portal cookie skips the
        // magic-link gate so the team form itself renders.
        const portal = new UiPortalDriver(page, BASE);
        await portal.authenticateAsPlayer(
          slug,
          uniqueEmail(`treg-ui-${locale}`),
          tournament.id,
        );

        const response = await page.goto(`/public/tournaments/${slug}/register`);
        expect(response?.ok()).toBe(true);

        // Team mode is the default on team tournaments with the flag on:
        // the mode switch and the team-name field must be visible.
        // Named: the public chrome's tab row (`public-nav`) is a tablist too.
        // Unnamed, the locator matched whichever had rendered first and
        // failed strict mode once both were on the page.
        const tablist = page.getByRole("tablist", { name: /anmeldemodus|registration mode/i });
        await expect(tablist).toBeVisible();
        await expect(page.locator("#teamName")).toBeVisible();
        // Four default roster rows (board 1..4).
        await expect(page.locator('[id^="players."][id$=".name"]')).toHaveCount(4);

        await page.waitForLoadState("networkidle");

        await expect(page).toHaveScreenshot(
          `register-team-${vp.name}-${locale}.png`,
          { maxDiffPixelRatio: 0.04, fullPage: true },
        );

        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        const seriousOrCritical = axeResults.violations.filter(
          (v) => v.impact === "serious" || v.impact === "critical",
        );
        if (seriousOrCritical.length > 0) {
          console.error(
            "Axe violations on team registration form:",
            JSON.stringify(seriousOrCritical, null, 2),
          );
        }
        expect(seriousOrCritical).toHaveLength(0);
      });
    }
  }
});

test.describe("Team registration form — submit flow", () => {
  test("captain fills the roster and submits; status card appears", async ({
    page,
    playwright,
  }) => {
    const slug = uniqueSlug("treg-ui-flow");
    const tournament = await seedTeamTournament(playwright, slug);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.context().addCookies([
      { name: "NEXT_LOCALE", value: "de", url: BASE },
    ]);

    const portal = new UiPortalDriver(page, BASE);
    await portal.authenticateAsPlayer(
      slug,
      uniqueEmail("treg-ui-flow"),
      tournament.id,
    );

    await page.goto(`/public/tournaments/${slug}/register`);
    await expect(page.locator("#teamName")).toBeVisible();

    // Team identity
    await page.locator("#teamName").fill("SC E2E München I");
    await page.locator("#teamShortName").fill("SCE I");
    await page.locator("#captainName").fill("Erika Musterfrau");

    // Roster (board order = row order; the form starts with 4 rows)
    const boardNames = [
      "Anna Erste",
      "Bernd Zweiter",
      "Clara Dritte",
      "Dora Vierte",
    ];
    for (let i = 0; i < boardNames.length; i++) {
      await page.locator(`[id="players.${i}.name"]`).fill(boardNames[i]);
      await page
        .locator(`[id="players.${i}.ratingNational"]`)
        .fill(String(2000 - i * 100));
    }

    // One more board via "add player", then remove it again — exercises the
    // dynamic rows without changing the submitted roster.
    await page.getByRole("button", { name: "Spieler hinzufügen" }).click();
    await expect(page.locator('[id^="players."][id$=".name"]')).toHaveCount(5);
    await page.getByRole("button", { name: "Spieler entfernen" }).last().click();
    await expect(page.locator('[id^="players."][id$=".name"]')).toHaveCount(4);

    // Privacy consent gates the submit button.
    const submit = page.getByRole("button", { name: "Mannschaft anmelden" });
    await expect(submit).toBeDisabled();
    await page
      .getByRole("checkbox", { name: "Datenschutzerklärung akzeptieren" })
      .check();
    await expect(submit).toBeEnabled();

    await submit.click();

    // The submission lands in the captain's status list with a PENDING tag
    // and the roster names.
    await expect(page.getByText("Ihre Mannschaftsmeldungen")).toBeVisible();
    await expect(page.getByText("SC E2E München I")).toBeVisible();
    await expect(page.getByText(boardNames.join(", "))).toBeVisible();
  });
});

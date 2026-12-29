import path from "path";
import { test as base, expect } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueSlug, uniqueId } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";
import AxeBuilder from "@axe-core/playwright";

/**
 * UI smoke for the public registration page.
 *
 * The page is /public/tournaments/[slug]/register and is public, but it
 * does require an active tournament with publicSlug+registrationOpen.
 *
 * We don't use the `driver` fixture from base.ts because under E2E_DRIVER=ui
 * its register flow drives the browser through /register → /login redirect,
 * which is brittle and not what this spec is exercising. Instead we create
 * the tournament with an isolated API driver, then drive only the
 * registration page itself in the browser.
 */
const test = base.extend<Record<string, never>>({});

const BASE = process.env.BASE_URL || "http://localhost:3000";

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 900 },
];
const LOCALES = ["de", "en"] as const;

test.describe("Registration form — UI smoke", () => {
  for (const vp of VIEWPORTS) {
    for (const locale of LOCALES) {
      test(`renders at ${vp.name} (${vp.width}px) in ${locale}`, async ({
        page,
        playwright,
      }) => {
        // Spin up a one-off arbiter via the API to seed the tournament.
        const apiCtx = await playwright.request.newContext();
        const apiDriver = new ApiDriver(apiCtx, BASE);
        const arbEmail = `reg-ui-${uniqueId()}@e2e-test.local`;
        await apiDriver.registerUser("Reg UI", arbEmail, "Test123!");
        await promoteToArbiter(arbEmail);
        await apiDriver.login(arbEmail, "Test123!");

        const slug = uniqueSlug(`reg-ui-${locale}`);
        await apiDriver.createTournament(
          new TournamentBuilder()
            .swiss()
            .withRounds(3)
            .withPublicSlug(slug)
            .withRegistration(true)
            .build(),
        );
        await apiCtx.dispose();

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.context().addCookies([
          {
            name: "NEXT_LOCALE",
            value: locale,
            url: process.env.BASE_URL || "http://localhost:3000",
          },
        ]);

        const response = await page.goto(
          `/public/tournaments/${slug}/register`,
        );
        expect(response?.ok()).toBe(true);

        // Heading or main landmark visible.
        const main = page.getByRole("main").or(page.locator("h1, h2").first());
        await expect(main.first()).toBeVisible();

        // Wait for the form itself to render before the fullPage snapshot.
        // Without this, the first attempt can fire while the form section
        // is still being hydrated by React below the static hero — the page
        // is then shorter than its settled height (observed: 851px vs the
        // recorded 1019px snapshot), producing an intermittent fullPage
        // mismatch that retries away. Anchor on a stable form element so
        // the snapshot only happens once the form layout is final.
        await expect(
          page.getByRole("textbox").or(page.getByRole("button", { name: /[A-Za-z]/ })).first(),
        ).toBeVisible();
        await page.waitForLoadState("networkidle");

        // A tablet gets the hamburger: the inline link row is far wider
        // than 768 px (e2e/tests/ui/layout/no-horizontal-overflow.spec.ts).
        if (vp.width === 768) {
          await expect(page.locator('header.bg-top [data-slot="sheet-trigger"]')).toBeVisible();
          await expect(page.locator("header.bg-top > nav")).toBeHidden();
        }

        // Snapshot — fullPage to catch overflow issues at narrow widths.
        await expect(page).toHaveScreenshot(
          `register-${vp.name}-${locale}.png`,
          {
            maxDiffPixelRatio: 0.04,
            fullPage: true,
            // The Next.js dev-tools badge is not app UI (see the CSS file).
            stylePath: path.join(__dirname, "../../../helpers/screenshot-hide-dev-overlay.css"),
          },
        );

        // a11y.
        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        const seriousOrCritical = axeResults.violations.filter(
          (v) => v.impact === "serious" || v.impact === "critical",
        );
        if (seriousOrCritical.length > 0) {
          console.error(
            "Axe violations on registration form:",
            JSON.stringify(seriousOrCritical, null, 2),
          );
        }
        expect(seriousOrCritical).toHaveLength(0);
      });
    }
  }
});

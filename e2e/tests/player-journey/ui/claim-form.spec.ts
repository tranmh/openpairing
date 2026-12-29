import path from "path";
import { test, expect } from "../../../fixtures/base";
import AxeBuilder from "@axe-core/playwright";

/**
 * UI smoke for /public/profile/claim — no auth, public-facing.
 *
 * Matrix: 3 viewports × 2 locales = 6 cells. Each cell asserts:
 *   1. Page loads (200).
 *   2. Heading is visible AND renders the locale-specific text — the
 *      heading is the single most-visible signal that the i18n wiring
 *      reaches the form's enclosing page; if it ever falls back to a
 *      key path or the wrong locale, every screenshot in this matrix
 *      goes red and we get a clear bisect.
 *   3. Mode tabs (email + code) are reachable.
 *   4. zero serious/critical axe violations.
 */
const VIEWPORTS = [
  { name: "mobile", width: 375, height: 667 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];

const LOCALES = ["de", "en"] as const;

const LOCALE_COPY = {
  de: {
    pageTitle: "Profil beanspruchen",
    modeEmail: "Per E-Mail",
    modeCode: "Mit Code",
    submit: "Absenden",
  },
  en: {
    pageTitle: "Claim profile",
    modeEmail: "Email-based",
    modeCode: "Claim code",
    submit: "Submit",
  },
} as const;

test.describe("Claim form — UI smoke", () => {
  for (const vp of VIEWPORTS) {
    for (const locale of LOCALES) {
      test(`renders at ${vp.name} (${vp.width}px) in ${locale}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        // next-intl reads the NEXT_LOCALE cookie; set it before navigating.
        await page.context().addCookies([
          {
            name: "NEXT_LOCALE",
            value: locale,
            url: process.env.BASE_URL || "http://localhost:3000",
          },
        ]);

        const response = await page.goto("/public/profile/claim");
        expect(response?.ok()).toBe(true);

        // Heading must render the locale-specific copy. This is the
        // assertion that catches "page loaded but i18n didn't wire up";
        // the previous shape (just toBeVisible) silently green'd when the
        // form shipped with hardcoded English under NEXT_LOCALE=de.
        const expected = LOCALE_COPY[locale];
        const heading = page.locator("h1").first();
        await expect(heading).toBeVisible();
        await expect(heading).toHaveText(expected.pageTitle);

        // Mode-tab labels are also locale-specific. Assert both so a
        // half-translated form (heading translated, controls hardcoded)
        // is caught here.
        await expect(
          page.getByRole("tab", { name: expected.modeEmail }),
        ).toBeVisible();
        await expect(
          page.getByRole("tab", { name: expected.modeCode }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: expected.submit }),
        ).toBeVisible();

        // The form has both modes — email and code.
        const inputs = page.locator("input");
        await expect(inputs.first()).toBeVisible();

        // A tablet gets the hamburger: the inline link row is far wider
        // than 768 px (e2e/tests/ui/layout/no-horizontal-overflow.spec.ts).
        if (vp.width === 768) {
          await expect(page.locator('header.bg-top [data-slot="sheet-trigger"]')).toBeVisible();
          await expect(page.locator("header.bg-top > nav")).toBeHidden();
        }

        // Snapshot.
        await expect(page).toHaveScreenshot(
          `claim-form-${vp.name}-${locale}.png`,
          {
            maxDiffPixelRatio: 0.04,
            fullPage: true,
            // The Next.js dev-tools badge is not app UI (see the CSS file).
            stylePath: path.join(__dirname, "../../../helpers/screenshot-hide-dev-overlay.css"),
          },
        );

        // a11y: zero serious / critical WCAG violations.
        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();
        const seriousOrCritical = axeResults.violations.filter(
          (v) => v.impact === "serious" || v.impact === "critical",
        );
        if (seriousOrCritical.length > 0) {
          // Surface the violations in the test failure for triage.
          console.error(
            "Axe violations:",
            JSON.stringify(seriousOrCritical, null, 2),
          );
        }
        expect(seriousOrCritical).toHaveLength(0);
      });
    }
  }
});

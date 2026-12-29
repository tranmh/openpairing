/**
 * E2E for the dependent Verband → Bezirk filter pair (OrgFilterSelects)
 * shared by all eight public org-filter surfaces.
 *
 * Regression context: for a Landesverband without Bezirke (real example:
 * Berlin, code 300 — its clubs hang directly under the LV) the Bezirk select
 * used to vanish entirely, which reads as a broken filter. It must now stay
 * visible, disabled, with a "keine Bezirke" hint.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/rankings/org-filters.spec.ts
 */
import { test, expect } from "../../../fixtures/base";
import {
  insertVerbandFixture,
  deleteVerbandFixture,
} from "../../../helpers/verband-fixture";

const LV_WITH_BEZIRKE = "ZZE2EL1"; // → Bezirke Eins + Zwei
const LV_WITHOUT_BEZIRKE = "ZZE2EL2"; // Berlin shape
const BEZIRK_ONE = "ZZE2EB1";

/** Every surface that mounts OrgFilterSelects. */
const ORG_FILTER_PAGES = [
  "/public/players/rankings",
  "/public/players/talents",
  "/public/players/talent-index",
  "/public/players/percentile-map",
  "/public/players/perf-gap",
  "/public/players/milestones",
  "/public/clubs/talent-pipeline",
  "/public/stats",
];

test.describe("Public org filters — Verband → Bezirk dependent selects", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    await insertVerbandFixture();
  });

  // The label assertions are German; pin the locale — otherwise the app
  // negotiates the browser's Accept-Language (en-US in headless chromium).
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "de", url: baseURL! },
    ]);
  });

  test.afterAll(async () => {
    await deleteVerbandFixture();
  });

  test("selecting a Verband reveals the Bezirk select and filters via URL", async ({
    page,
  }) => {
    await page.goto("/public/players/talent-index");

    const verband = page.getByRole("combobox", { name: "Verband", exact: true });
    await expect(verband).toBeVisible();
    // Without a Verband selection there is no Bezirk facet.
    await expect(page.getByRole("combobox", { name: "Bezirk", exact: true })).toHaveCount(0);

    await verband.selectOption(LV_WITH_BEZIRKE);
    await expect(page).toHaveURL(new RegExp(`lv=${LV_WITH_BEZIRKE}`));

    const bezirk = page.getByRole("combobox", { name: "Bezirk", exact: true });
    await expect(bezirk).toBeVisible();
    await expect(bezirk).toBeEnabled();
    await expect(
      bezirk.locator("option", { hasText: "ZZ E2E Bezirk Eins" }),
    ).toHaveCount(1);

    await bezirk.selectOption(BEZIRK_ONE);
    await expect(page).toHaveURL(new RegExp(`bezirk=${BEZIRK_ONE}`));
  });

  test("a Verband without Bezirke shows a disabled select, not nothing", async ({
    page,
  }) => {
    await page.goto(`/public/players/talent-index?lv=${LV_WITHOUT_BEZIRKE}`);

    const bezirk = page.getByRole("combobox", { name: "Bezirk", exact: true });
    await expect(bezirk).toBeVisible();
    await expect(bezirk).toBeDisabled();
    // DE is the default locale.
    await expect(bezirk.locator("option")).toHaveText(["keine Bezirke"]);
  });

  test("switching to a Bezirk-less Verband clears the Bezirk selection", async ({
    page,
  }) => {
    await page.goto(
      `/public/players/talent-index?lv=${LV_WITH_BEZIRKE}&bezirk=${BEZIRK_ONE}`,
    );

    const verband = page.getByRole("combobox", { name: "Verband", exact: true });
    await verband.selectOption(LV_WITHOUT_BEZIRKE);

    await expect(page).toHaveURL(new RegExp(`lv=${LV_WITHOUT_BEZIRKE}`));
    await expect(page).not.toHaveURL(/bezirk=/);
    await expect(page.getByRole("combobox", { name: "Bezirk", exact: true })).toBeDisabled();
  });

  test("all eight org-filter surfaces render the dependent pair", async ({
    page,
  }) => {
    // Eight page loads; dev-server cold compiles can be slow on the first hit.
    test.setTimeout(360_000);

    for (const path of ORG_FILTER_PAGES) {
      await page.goto(`${path}?lv=${LV_WITH_BEZIRKE}`);
      const bezirk = page.getByRole("combobox", { name: "Bezirk", exact: true });
      await expect(bezirk, `${path}: Bezirk select with options`).toBeEnabled();
      await expect(
        bezirk.locator("option", { hasText: "ZZ E2E Bezirk Zwei" }),
        `${path}: Bezirk options populated`,
      ).toHaveCount(1);

      await page.goto(`${path}?lv=${LV_WITHOUT_BEZIRKE}`);
      await expect(
        page.getByRole("combobox", { name: "Bezirk", exact: true }),
        `${path}: disabled Bezirk select for a Bezirk-less Verband`,
      ).toBeDisabled();
    }
  });
});

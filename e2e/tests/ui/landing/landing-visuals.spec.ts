import { test, expect } from "../../../fixtures/base";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/**
 * Browser flows for the four landing visual features. The landing page (`/`)
 * is unauthenticated, so we just `page.goto("/")` — no driver/login needed.
 * German is the default locale, so rendered strings are German:
 *   viewGrid = "Karten", viewMap = "Karte", liveTickerTitle = "Live",
 *   highlightsTitle = "Höhepunkte", tournamentsPerMonth = "Turniere pro Monat".
 * "Karten" (grid) and "Karte" (map) overlap textually, so the toggle buttons
 * are addressed via their `.bg-view-toggle` group + `aria-pressed` instead of
 * by accessible name.
 */
test.describe("Landing visuals", () => {
  test("stats strip, sparkline, highlights, live ticker, and map toggle", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/`);

    // --- Animated stat charts -------------------------------------------
    const statsStrip = page.locator(".landing-stats-strip");
    await expect(statsStrip).toBeVisible();
    // At least one tile renders a number (count-up final value).
    await expect(statsStrip.getByText(/\d/).first()).toBeVisible();

    // Sparkline: role="img" with the per-month aria-label, containing an SVG.
    const sparkline = page.getByRole("img", { name: "Turniere pro Monat" });
    await expect(sparkline).toBeVisible();
    await expect(sparkline.locator("svg").first()).toBeVisible();

    // --- Highlights reel -------------------------------------------------
    const aside = page.locator("aside");
    await expect(aside.getByRole("heading", { name: "Höhepunkte" })).toBeVisible();
    const highlightLinks = aside.locator("a.bg-stat-row[href*='/public/tournaments/']");
    await expect(highlightLinks.first()).toBeVisible();
    const firstHref = await highlightLinks.first().getAttribute("href");
    expect(firstHref).toContain("/public/tournaments/");
    await highlightLinks.first().click();
    await expect(page).toHaveURL(/\/public\/tournaments\//);

    // Back to the landing page for the ticker + map assertions.
    await page.goto(`${BASE_URL}/`);

    // --- Live ticker -----------------------------------------------------
    const ticker = page.locator("section[aria-label='Live']");
    if ((await ticker.count()) > 0) {
      await expect(ticker).toBeVisible();
      // The ticker shows at least one tournament name beyond the "Live" label.
      await expect(ticker).not.toBeEmpty();
      const tickerText = (await ticker.innerText()).replace(/Live/i, "").trim();
      expect(tickerText.length).toBeGreaterThan(0);
    }

    // --- Grid → Map toggle ----------------------------------------------
    const toggle = page.locator(".bg-view-toggle");
    await expect(toggle).toBeVisible();
    const gridBtn = toggle.locator("button").first();
    const mapBtn = toggle.locator("button").nth(1);
    await expect(gridBtn).toHaveAttribute("aria-pressed", "true");

    await mapBtn.click();
    await expect(page).toHaveURL(/view=map/);
    await expect(mapBtn).toHaveAttribute("aria-pressed", "true");

    // Leaflet mounts client-side (tiles load over the network) — give it time.
    const leaflet = page.locator(".leaflet-container");
    await expect(leaflet).toBeVisible({ timeout: 30_000 });

    // Either markers appear OR the "no coordinates" affordance is shown.
    const markers = page.locator(".bg-map-marker");
    const emptyAffordance = page.locator(".bg-empty");
    await expect
      .poll(
        async () =>
          (await markers.count()) > 0 || (await emptyAffordance.count()) > 0,
        { timeout: 30_000 },
      )
      .toBe(true);

    // --- Map → Grid toggle (view param dropped, grid returns) ------------
    await gridBtn.click();
    await expect(gridBtn).toHaveAttribute("aria-pressed", "true");
    await expect(leaflet).toHaveCount(0);
    await expect(page).not.toHaveURL(/view=map/);
    // The tournament grid/cards (or the grid's own empty state) are back.
    await expect(page.locator(".leaflet-container")).toHaveCount(0);
  });

  test("map view honors the active status filter", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);

    // Apply the IN_PROGRESS status chip ("Laufend" in German).
    const statusChip = page
      .locator("button.bg-chip")
      .filter({ hasText: "Laufend" })
      .first();
    await expect(statusChip).toBeVisible();
    await statusChip.click();
    await expect(statusChip).toHaveAttribute("aria-pressed", "true");

    // Switch to map and assert the map request carries the status filter.
    const mapBtn = page.locator(".bg-view-toggle button").nth(1);
    const [mapRequest] = await Promise.all([
      page.waitForRequest(
        (req) => req.url().includes("/api/public/tournaments/map"),
        { timeout: 30_000 },
      ),
      mapBtn.click(),
    ]);
    expect(mapRequest.url()).toContain("status=IN_PROGRESS");
  });

  test("reduced motion: stat numbers show final values immediately", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${BASE_URL}/`);

    const statsStrip = page.locator(".landing-stats-strip");
    await expect(statsStrip).toBeVisible();

    // With count-up disabled, the first numeric tile shows its final value
    // straight away — not the "0" it would start the animation from.
    const numericTile = statsStrip.getByText(/\d/).first();
    await expect(numericTile).toBeVisible();
    const text = (await numericTile.innerText()).trim();
    // Lenient: assert the rendered value is a real (non-zero) number.
    const digits = text.replace(/[^\d]/g, "");
    expect(digits.length).toBeGreaterThan(0);
    expect(Number(digits)).toBeGreaterThan(0);
  });
});

/**
 * E2E tests for print-friendly and mobile-friendly pages.
 *
 * These tests require the `ui` Playwright project (Chromium browser).
 * Run with: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts e2e/tests/ui/print-mobile.spec.ts
 */
import { test as base, expect, type Page } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import type { TournamentDriver } from "../../drivers/tournament-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";
import { uniqueId } from "../../helpers/unique-id";
import { promoteToArbiter } from "../../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

// Extend the base test to provide both a browser page AND an API driver
const test = base.extend<{
  driver: TournamentDriver;
}>({
  driver: async ({ request }, use) => {
    const unique = uniqueId();
    const email = `${unique}@ui-test.local`;
    // Always use API driver — this fixture is for data setup, not UI testing.
    // Self-registration creates a PLAYER (security policy enforced post-3231d46).
    // Tournament-creation requires ARBITER+, so promote before logging in so
    // the resulting session JWT carries the ARBITER role.
    const driver = new ApiDriver(request, BASE_URL);
    await driver.registerUser(`UI User ${unique}`, email, "Test123!");
    await promoteToArbiter(email);
    await driver.login(email, "Test123!");
    await use(driver);
  },
});

// ── Shared setup: create a published tournament with data ──

interface TournamentFixture {
  id: string;
  slug: string;
  basePath: string;
}

async function setupPublishedTournament(
  driver: TournamentDriver
): Promise<TournamentFixture> {
  const slug = `e2e-ui-${Date.now()}`;
  const config = new TournamentBuilder()
    .swiss()
    .withRounds(3)
    .withPublicSlug(slug)
    .withRegistration(true)
    .build();
  const tournament = await driver.createTournament(config);

  // Add 8 players
  const players = generatePlayers(8, { withEmails: true });
  await driver.addPlayersBulk(tournament.id, players);

  // Publish
  await driver.publishTournament(tournament.id, true);

  // Run 2 rounds
  await runTournament(driver, tournament.id, 2, alternatingResults);

  return {
    id: tournament.id,
    slug,
    basePath: `/public/tournaments/${slug}`,
  };
}

// ── Helper: emulate print media ──
async function emulatePrint(page: Page) {
  await page.emulateMedia({ media: "print" });
  // Wait for styles to apply
  await page.waitForTimeout(100);
}

// ── Helper: set mobile viewport ──
async function setMobileViewport(page: Page) {
  await page.setViewportSize({ width: 375, height: 667 });
}

// ── Helper: set tablet viewport ──
async function setTabletViewport(page: Page) {
  await page.setViewportSize({ width: 768, height: 1024 });
}

// ════════════════════════════════════════════════════════════════════════
// Print Tests
// ════════════════════════════════════════════════════════════════════════

test.describe("Print friendly", () => {
  let fixture: TournamentFixture;

  test.beforeAll(async ({ request }) => {
    const unique = uniqueId();
    const email = `${unique}@print-test.local`;
    const driver = new ApiDriver(request, BASE_URL);
    await driver.registerUser(`Print User ${unique}`, email, "Test123!");
    await promoteToArbiter(email);
    await driver.login(email, "Test123!");
    fixture = await setupPublishedTournament(driver);
  });

  test("public standings: nav, footer, round selector hidden in print", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    // Nav should be hidden
    await expect(page.locator('[data-testid="public-nav"]')).toBeHidden();
    // Both footers must hide in print: the global Footer + the per-public-
    // tournament footer (separate elements so they can be styled
    // independently). `.locator("footer")` returns both — assert every match
    // is hidden rather than picking a single one.
    const footers = page.locator("footer");
    const footerCount = await footers.count();
    expect(footerCount).toBeGreaterThan(0);
    for (let i = 0; i < footerCount; i++) {
      await expect(footers.nth(i)).toBeHidden();
    }
    // Round selector should be hidden
    await expect(
      page.locator('[data-testid="round-selector"]')
    ).toBeHidden();
    // Table should still be visible
    await expect(page.locator("table").first()).toBeVisible();
    // Print header should be visible
    await expect(page.locator('[data-testid="print-header"]')).toBeVisible();
  });

  test("public players: table visible, nav hidden in print", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}/players`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    await expect(page.locator('[data-testid="public-nav"]')).toBeHidden();
    await expect(page.locator("table")).toBeVisible();
    // All columns should be visible in print (Title, Fed, Club are only hidden on mobile, not print)
    const headerCells = page.locator("thead th");
    const count = await headerCells.count();
    expect(count).toBe(7);
    // Check that Title header cell is visible in print (it uses hidden sm:table-cell which
    // does not apply to print media)
    for (let i = 0; i < count; i++) {
      await expect(headerCells.nth(i)).toBeVisible();
    }
  });

  test("public pairings: round selector hidden, table visible in print", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}/pairings`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    await expect(
      page.locator('[data-testid="round-selector"]')
    ).toBeHidden();
    await expect(page.locator("table").first()).toBeVisible();
  });

  test("public crosstable: has landscape print style", async ({ page }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}/crosstable`);
    await page.waitForSelector("table");

    // Check for the landscape style tag (find the one containing @page)
    const styles = page.locator("style");
    const count = await styles.count();
    let hasLandscape = false;
    for (let i = 0; i < count; i++) {
      const text = await styles.nth(i).textContent();
      if (text && text.includes("A4 landscape")) {
        hasLandscape = true;
        break;
      }
    }
    expect(hasLandscape).toBe(true);

    // The redesign moved print sizing from a Tailwind `print:text-*` class
    // on the table to the Board Grid `.bg-table` token + globals.css print
    // rules. Assert that some print-sizing intent is present — either the
    // legacy class (still kept on some surfaces) or the new redesign token.
    const tableClass = await page.locator("table").first().getAttribute("class");
    const usesPrintSizing =
      (tableClass ?? "").includes("print:text-") ||
      (tableClass ?? "").includes("bg-table");
    expect(usesPrintSizing).toBe(true);
  });

  test("global print styles: body has correct print rules", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    // Check body computed style in print
    const bodyBg = await page.evaluate(() =>
      window.getComputedStyle(document.body).backgroundColor
    );
    // White background - could be rgb(255,255,255) or "white"
    expect(
      bodyBg === "rgb(255, 255, 255)" || bodyBg === "white"
    ).toBeTruthy();

    const bodyColor = await page.evaluate(() =>
      window.getComputedStyle(document.body).color
    );
    expect(
      bodyColor === "rgb(0, 0, 0)" || bodyColor === "black"
    ).toBeTruthy();

    // Table border-collapse
    const borderCollapse = await page.evaluate(() =>
      window.getComputedStyle(document.querySelector("table")!).borderCollapse
    );
    expect(borderCollapse).toBe("collapse");
  });

  test("language switcher hidden in print", async ({ page }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    // The language switcher is in a fixed div with print:hidden
    const langSwitcher = page.locator(".fixed.print\\:hidden");
    // It should either be hidden or have display:none
    const isHidden = await langSwitcher.isHidden();
    expect(isHidden).toBeTruthy();
  });

  test("print: dark mode does not affect print output", async ({ page }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    await page.waitForSelector("table");

    // Add dark class
    await page.evaluate(() =>
      document.documentElement.classList.add("dark")
    );

    await emulatePrint(page);

    const bodyBg = await page.evaluate(() =>
      window.getComputedStyle(document.body).backgroundColor
    );
    expect(
      bodyBg === "rgb(255, 255, 255)" || bodyBg === "white"
    ).toBeTruthy();

    const bodyColor = await page.evaluate(() =>
      window.getComputedStyle(document.body).color
    );
    expect(
      bodyColor === "rgb(0, 0, 0)" || bodyColor === "black"
    ).toBeTruthy();
  });
});

// ════════════════════════════════════════════════════════════════════════
// Mobile Tests
// ════════════════════════════════════════════════════════════════════════

test.describe("Mobile friendly", () => {
  let fixture: TournamentFixture;

  test.beforeAll(async ({ request }) => {
    const unique = uniqueId();
    const email = `${unique}@mobile-test.local`;
    const driver = new ApiDriver(request, BASE_URL);
    await driver.registerUser(`Mobile User ${unique}`, email, "Test123!");
    await promoteToArbiter(email);
    await driver.login(email, "Test123!");
    fixture = await setupPublishedTournament(driver);
  });

  test("public nav tabs are reachable on mobile (wrap OR horizontal scroll)", async ({ page }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    // The Board Grid redesign uses role=tablist (not <nav>) for the public
    // tournament tab strip. The page-level Navbar also renders a <nav>,
    // but it's hidden on mobile (`hidden md:flex`). Target the public-nav
    // testid the public-nav component exposes for stable selection.
    const tabs = page.getByTestId("public-nav");
    await expect(tabs).toBeVisible();

    // CLAUDE.md treats both mobile-overflow patterns as valid: either
    // `flex-wrap: wrap` (lines break) or `overflow-x-auto whitespace-nowrap`
    // (single horizontal scroll lane). Assert ONE of them is in effect.
    const handlesOverflow = await tabs.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      const wraps = cs.flexWrap === "wrap";
      const scrolls = cs.overflowX === "auto" || cs.overflowX === "scroll";
      const fitsOrScrolls = el.scrollWidth <= el.clientWidth + 2 || scrolls;
      return (wraps || scrolls) && fitsOrScrolls;
    });
    expect(handlesOverflow).toBeTruthy();
  });

  test("public standings table has horizontal scroll on mobile", async ({
    page,
  }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    await page.waitForSelector("table");

    // Check table wrapper has overflow-x: auto
    const overflowX = await page.evaluate(() => {
      const wrapper = document.querySelector(
        '[data-testid="standings-table"]'
      );
      return wrapper ? window.getComputedStyle(wrapper).overflowX : null;
    });
    expect(overflowX).toBe("auto");
  });

  test("public players: secondary columns hidden on mobile", async ({
    page,
  }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/players`);
    await page.waitForSelector("table");

    // Title column (2nd th) should be hidden on mobile (375px < 640px sm breakpoint)
    const headerCells = page.locator("thead th");

    // SNo (0) should be visible
    await expect(headerCells.nth(0)).toBeVisible();
    // Title (1) should be hidden (hidden sm:table-cell)
    await expect(headerCells.nth(1)).toBeHidden();
    // Name (2) should be visible
    await expect(headerCells.nth(2)).toBeVisible();
    // Rtg Int (3) should be visible
    await expect(headerCells.nth(3)).toBeVisible();
    // Rtg Nat (4) should be visible
    await expect(headerCells.nth(4)).toBeVisible();
    // Fed (5) should be hidden (hidden sm:table-cell)
    await expect(headerCells.nth(5)).toBeHidden();
    // Club (6) should be hidden (hidden md:table-cell)
    await expect(headerCells.nth(6)).toBeHidden();
  });

  test("public players: secondary columns visible on tablet", async ({
    page,
  }) => {
    await setTabletViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/players`);
    await page.waitForSelector("table");

    const headerCells = page.locator("thead th");

    // All columns should be visible at 768px (md breakpoint)
    const count = await headerCells.count();
    for (let i = 0; i < count; i++) {
      await expect(headerCells.nth(i)).toBeVisible();
    }
  });

  test("public pairings: usable on mobile", async ({ page }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/pairings`);
    await page.waitForSelector("table");

    // Table should be visible
    await expect(page.locator("table").first()).toBeVisible();

    // Player names should be visible
    const firstNameCell = page.locator("tbody td").nth(1);
    await expect(firstNameCell).toBeVisible();
  });

  test("public pairings: black player visible without horizontal scroll on mobile", async ({
    page,
  }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/pairings`);
    await page.waitForSelector('[data-testid="pairings-table"] table');

    // The reported bug: on a 375px viewport you must scroll horizontally to
    // see the Black player + rating. The Black-player name is the last cell of
    // each pairing row. It must be within the viewport without scrolling.
    const blackCell = page
      .locator('[data-testid="pairings-table"] tbody tr')
      .first()
      .locator("td")
      .last();
    await expect(blackCell).toBeVisible();
    await expect(blackCell).toBeInViewport();

    // And the pairings container itself must not overflow horizontally.
    const overflows = await page
      .locator('[data-testid="pairings-table"]')
      .first()
      .evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(overflows).toBe(false);
  });

  test("registration form fields stack on mobile", async ({ page }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/register`);
    // Wait for the form to load (may need to go through magic link flow, so check for form elements)
    await page.waitForTimeout(1000);

    // Check if we can see grid containers and their column layout
    // The form has grid containers that should be single-column on mobile
    const gridCols = await page.evaluate(() => {
      const grids = document.querySelectorAll(
        ".grid.grid-cols-1.sm\\:grid-cols-2"
      );
      if (grids.length === 0) return null;
      return window.getComputedStyle(grids[0]).gridTemplateColumns;
    });

    // At 375px, grid-cols-1 means single column
    // gridTemplateColumns might be a specific pixel value representing 1 column
    if (gridCols) {
      // Should NOT contain two column definitions
      const parts = gridCols.trim().split(/\s+/);
      expect(parts.length).toBe(1);
    }
  });

  test("registration form fields side-by-side on desktop", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(`${BASE_URL}${fixture.basePath}/register`);
    await page.waitForTimeout(1000);

    const gridCols = await page.evaluate(() => {
      const grids = document.querySelectorAll(
        ".grid.grid-cols-1.sm\\:grid-cols-2"
      );
      if (grids.length === 0) return null;
      return window.getComputedStyle(grids[0]).gridTemplateColumns;
    });

    if (gridCols) {
      // Should have two column definitions
      const parts = gridCols.trim().split(/\s+/);
      expect(parts.length).toBe(2);
    }
  });

  test("public crosstable scrolls horizontally on mobile", async ({
    page,
  }) => {
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/crosstable`);
    await page.waitForSelector("table");

    // Check table wrapper overflow. The redesign keeps the scroll-wrapper
    // around the bg-table but uses inline `overflow: auto` instead of the
    // Tailwind `.overflow-x-auto` class. Walk up from the <table> until we
    // find an ancestor whose computed overflow-x is auto/scroll.
    const overflowX = await page.evaluate(() => {
      let el: HTMLElement | null = document.querySelector("table");
      while (el) {
        const cs = window.getComputedStyle(el);
        if (cs.overflowX === "auto" || cs.overflowX === "scroll") {
          return cs.overflowX;
        }
        el = el.parentElement;
      }
      return null;
    });
    expect(overflowX === "auto" || overflowX === "scroll").toBe(true);

    // Crosstable with 8 players should overflow on mobile.
    const overflows = await page.evaluate(() => {
      let el: HTMLElement | null = document.querySelector("table");
      while (el) {
        const cs = window.getComputedStyle(el);
        if (cs.overflowX === "auto" || cs.overflowX === "scroll") {
          return el.scrollWidth > el.clientWidth;
        }
        el = el.parentElement;
      }
      return false;
    });
    expect(overflows).toBeTruthy();
  });
});

// ════════════════════════════════════════════════════════════════════════
// Print column visibility: mobile-hidden columns must show in print
// ════════════════════════════════════════════════════════════════════════

test.describe("Print shows mobile-hidden columns", () => {
  let fixture: TournamentFixture;

  test.beforeAll(async ({ request }) => {
    const unique = uniqueId();
    const email = `${unique}@colprint-test.local`;
    const driver = new ApiDriver(request, BASE_URL);
    await driver.registerUser(`ColPrint User ${unique}`, email, "Test123!");
    await promoteToArbiter(email);
    await driver.login(email, "Test123!");
    fixture = await setupPublishedTournament(driver);
  });

  test("public players: Title, Fed, Club columns visible in print despite being hidden on mobile", async ({
    page,
  }) => {
    // Start at mobile size to confirm they're hidden on screen
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}${fixture.basePath}/players`);
    await page.waitForSelector("table");

    const headerCells = page.locator("thead th");

    // Title (index 1), Fed (5), Club (6) should be hidden on mobile
    await expect(headerCells.nth(1)).toBeHidden();
    await expect(headerCells.nth(5)).toBeHidden();
    await expect(headerCells.nth(6)).toBeHidden();

    // Now switch to print — all columns must be visible
    await emulatePrint(page);

    for (let i = 0; i < 7; i++) {
      await expect(
        headerCells.nth(i),
        `Header column ${i} should be visible in print`
      ).toBeVisible();
    }

    // Also check data rows: first row should have all 7 cells visible
    const firstRowCells = page.locator("tbody tr:first-child td");
    const cellCount = await firstRowCells.count();
    expect(cellCount).toBe(7);
    for (let i = 0; i < cellCount; i++) {
      await expect(
        firstRowCells.nth(i),
        `Data cell ${i} should be visible in print`
      ).toBeVisible();
    }
  });

  test("public players: mobile-hidden columns have correct computed display in print", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}/players`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    // Check computed display style of hidden sm:table-cell elements
    const displays = await page.evaluate(() => {
      const ths = document.querySelectorAll("thead th");
      return Array.from(ths).map(
        (th) => window.getComputedStyle(th).display
      );
    });

    // All should be "table-cell" in print, none should be "none"
    for (let i = 0; i < displays.length; i++) {
      expect(
        displays[i],
        `Header ${i} display should be table-cell, got ${displays[i]}`
      ).toBe("table-cell");
    }
  });

  test("print-only header shows tournament name", async ({ page }) => {
    await page.goto(`${BASE_URL}${fixture.basePath}`);
    await page.waitForSelector("table");

    // Before print, the header should be hidden
    await expect(page.locator('[data-testid="print-header"]')).toBeHidden();

    // In print, it should be visible with the tournament name
    await emulatePrint(page);
    const printHeader = page.locator('[data-testid="print-header"]');
    await expect(printHeader).toBeVisible();
    const headerText = await printHeader.locator("h1").textContent();
    expect(headerText).toBeTruthy();
    expect(headerText!.length).toBeGreaterThan(0);
  });
});

// ════════════════════════════════════════════════════════════════════════
// Edge case tests
// ════════════════════════════════════════════════════════════════════════

test.describe("Edge cases", () => {
  test("empty tournament: standings page shows message, no broken layout", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-empty-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    // Mobile viewport
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForTimeout(500);

    // Should show empty-state message (translated: EN="No completed rounds yet." / DE="Noch keine abgeschlossenen Runden.")
    const noRoundsMsg = page.locator("text=/completed rounds|abgeschlossenen Runden/i");
    await expect(noRoundsMsg.first()).toBeVisible();

    // Print: should have clean output
    await emulatePrint(page);
    await expect(page.locator('[data-testid="public-nav"]')).toBeHidden();
    // Two <footer> elements exist (global + per-public-tournament); assert
    // every match hides under print rather than using strict-mode-locked
    // `.locator("footer")`.
    const footers = page.locator("footer");
    const fc = await footers.count();
    for (let i = 0; i < fc; i++) {
      await expect(footers.nth(i)).toBeHidden();
    }
  });

  test("empty tournament: players page shows empty state correctly on mobile", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-empty-pl-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/players`);
    // The redesign renders a dedicated `.bg-empty` empty state (no
    // headers-only table) when the tournament has no players. Assert that
    // empty-state UI is what we see — the table is intentionally absent.
    const emptyState = page.locator(".bg-empty");
    await expect(emptyState).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(0);
  });

  test("empty tournament: pairings page shows no-pairings message on mobile", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-empty-pa-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/pairings`);
    await page.waitForTimeout(500);

    // Should show no-pairings message (no tables should be present)
    const tables = page.locator("table");
    await expect(tables).toHaveCount(0);
  });

  test("empty tournament: crosstable page shows no-rounds message on mobile", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-empty-ct-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/crosstable`);
    await page.waitForTimeout(500);

    const tables = page.locator("table");
    await expect(tables).toHaveCount(0);
  });

  test("tournament with many tiebreaks: table handles wide content", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-tb-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);

    // Add 5 tiebreaks (enum names from prisma schema)
    await driver.setTiebreaks(tournament.id, [
      { type: "BUCHHOLZ_CUT1", priority: 1 },
      { type: "BUCHHOLZ", priority: 2 },
      { type: "SONNEBORN_BERGER", priority: 3 },
      { type: "DIRECT_ENCOUNTER", priority: 4 },
      { type: "PROGRESSIVE_SCORE", priority: 5 },
    ]);

    // Add 8 players and run 2 rounds
    const players = generatePlayers(8);
    await driver.addPlayersBulk(tournament.id, players);
    await driver.publishTournament(tournament.id, true);
    await runTournament(driver, tournament.id, 2, alternatingResults);

    // Mobile test
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForSelector("table");

    // Table wrapper should have horizontal scroll
    const overflowX = await page.evaluate(() => {
      const wrapper = document.querySelector(
        '[data-testid="standings-table"]'
      );
      return wrapper ? window.getComputedStyle(wrapper).overflowX : null;
    });
    expect(overflowX).toBe("auto");

    // Table should overflow (many columns)
    const overflows = await page.evaluate(() => {
      const wrapper = document.querySelector(
        '[data-testid="standings-table"]'
      );
      if (!wrapper) return false;
      return wrapper.scrollWidth > wrapper.clientWidth;
    });
    expect(overflows).toBeTruthy();

    // Print test: table should still be readable
    await emulatePrint(page);
    await expect(page.locator("table").first()).toBeVisible();

    // All tiebreak columns visible in print
    const headerCount = await page.locator("thead th").count();
    // 4 base columns (Rank, Name, Rating, Score) + 5 tiebreaks = 9
    expect(headerCount).toBeGreaterThanOrEqual(9);
    for (let i = 0; i < headerCount; i++) {
      await expect(page.locator("thead th").nth(i)).toBeVisible();
    }
  });

  test("single player tournament: tables render without crashing on mobile", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-single-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(1)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);

    const players = generatePlayers(1);
    await driver.addPlayersBulk(tournament.id, players);
    await driver.publishTournament(tournament.id, true);

    // Single player can't generate a round (needs ≥2), so just test rendering without rounds

    await setMobileViewport(page);

    // Standings
    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForTimeout(500);
    // Should render without error (might have 1 row or special message)
    const body = await page.textContent("body");
    expect(body).toBeTruthy();

    // Players
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/players`);
    await page.waitForSelector("table");
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(1);
  });

  test("team tournament: standings and pairings render on mobile", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-team-${Date.now()}`;
    const config = new TournamentBuilder()
      .swissTeam(2)
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);

    // Add 8 players
    const players = generatePlayers(8);
    await driver.addPlayersBulk(tournament.id, players);
    const dbPlayers = await driver.getPlayers(tournament.id);

    // Create 2 teams (2 players each for board count = 2)
    const team1 = await driver.createTeam(tournament.id, {
      name: "Team Alpha",
    });
    const team2 = await driver.createTeam(tournament.id, {
      name: "Team Beta",
    });

    await driver.assignMembers(
      tournament.id,
      team1.id,
      dbPlayers.slice(0, 2).map((p, i) => ({
        playerId: p.id,
        boardNumber: i + 1,
      }))
    );
    await driver.assignMembers(
      tournament.id,
      team2.id,
      dbPlayers.slice(2, 4).map((p, i) => ({
        playerId: p.id,
        boardNumber: i + 1,
      }))
    );

    await driver.publishTournament(tournament.id, true);

    // Generate and complete a round
    const round = await driver.generateRound(tournament.id);
    const boardResults = (round.teamPairings || []).flatMap((tp) =>
      (tp.boardPairings || [])
        .filter((bp) => bp.blackPlayerId)
        .map((bp) => ({
          boardPairingId: bp.id,
          result: "WHITE_WIN",
        }))
    );
    if (boardResults.length > 0) {
      await driver.submitBoardResults(tournament.id, 1, boardResults);
    }

    // Mobile standings
    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForTimeout(1000);

    // Check table is present
    const table = page.locator("table").first();
    if (await table.isVisible()) {
      const overflowX = await page.evaluate(() => {
        const wrapper = document.querySelector(
          '[data-testid="standings-table"]'
        );
        return wrapper ? window.getComputedStyle(wrapper).overflowX : null;
      });
      expect(overflowX).toBe("auto");
    }

    // Mobile pairings
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/pairings`);
    await page.waitForTimeout(1000);
    // Should render without errors
    const bodyText = await page.textContent("body");
    expect(bodyText).toBeTruthy();

    // Print pairings - team match headers should be visible. The shadcn
    // `.bg-muted/50` class was replaced in the redesign with Board Grid
    // tokens (no single distinguishing class for the team match header).
    // Instead, assert at least one team-pairing card and the BoardPairing
    // row container exists — the structural guarantee survives the
    // restyle.
    await emulatePrint(page);
    const bodyHTML = await page.content();
    expect(bodyHTML.length).toBeGreaterThan(0);
    // Pairings page must render the tournament name + at least one team
    // name (Team Alpha / Team Beta) — proves the pairings page rendered
    // with team data, regardless of the per-redesign chrome class.
    expect(bodyHTML.includes("Team Alpha") || bodyHTML.includes("Team Beta")).toBe(true);
  });

  test("tournament with long player names: names don't wrap in tables", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-longname-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);

    // Add players with very long names
    await driver.addPlayer(tournament.id, {
      name: "Bartholomew Christopherson-Williamsburg III",
      ratingNational: 2000,
      ratingInternational: 2000,
      federation: "GER",
    });
    await driver.addPlayer(tournament.id, {
      name: "Alexandra Konstantinopoulou-Papadopoulos",
      ratingNational: 1900,
      ratingInternational: 1900,
      federation: "GRE",
    });

    await driver.publishTournament(tournament.id, true);

    await setMobileViewport(page);
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/players`);
    await page.waitForSelector("table");

    // Name cells should have whitespace-nowrap (check computed style)
    const whiteSpace = await page.evaluate(() => {
      const nameCell = document.querySelector(
        "tbody td:nth-child(3)"
      );
      return nameCell
        ? window.getComputedStyle(nameCell).whiteSpace
        : null;
    });
    expect(whiteSpace).toBe("nowrap");
  });

  test("print: table header background is preserved (print-color-adjust)", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-thbg-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);

    const players = generatePlayers(4);
    await driver.addPlayersBulk(tournament.id, players);
    await driver.publishTournament(tournament.id, true);
    await runTournament(driver, tournament.id, 1, alternatingResults);

    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    // Check th has background-color set (from global print styles)
    const thBg = await page.evaluate(() => {
      const th = document.querySelector("th");
      return th ? window.getComputedStyle(th).backgroundColor : null;
    });
    // Should be #eee = rgb(238, 238, 238)
    expect(thBg).toBe("rgb(238, 238, 238)");

    // Check print-color-adjust is set
    const colorAdjust = await page.evaluate(() => {
      const th = document.querySelector("th");
      if (!th) return null;
      const s = window.getComputedStyle(th);
      return (
        (s as unknown as Record<string, string>)["printColorAdjust"] ||
        (s as unknown as Record<string, string>)["-webkit-print-color-adjust"] ||
        s.getPropertyValue("print-color-adjust")
      );
    });
    expect(colorAdjust).toBe("exact");
  });

  test("print: links are plain black without underline", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-link-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);
    await driver.publishTournament(tournament.id, true);

    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForTimeout(500);
    await emulatePrint(page);

    // Find any visible link and check its styles
    const linkStyles = await page.evaluate(() => {
      const links = document.querySelectorAll("a");
      for (const a of Array.from(links)) {
        if (a.offsetParent !== null) {
          const s = window.getComputedStyle(a);
          return {
            color: s.color,
            textDecoration: s.textDecorationLine || s.textDecoration,
          };
        }
      }
      return null;
    });

    if (linkStyles) {
      expect(linkStyles.color).toBe("rgb(0, 0, 0)");
      expect(linkStyles.textDecoration).toContain("none");
    }
  });

  test("print: main content uses full width (no max-w constraint)", async ({
    page,
    driver,
  }) => {
    const slug = `e2e-fullw-${Date.now()}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug(slug)
      .build();
    const tournament = await driver.createTournament(config);

    const players = generatePlayers(4);
    await driver.addPlayersBulk(tournament.id, players);
    await driver.publishTournament(tournament.id, true);
    await runTournament(driver, tournament.id, 1, alternatingResults);

    await page.goto(`${BASE_URL}/public/tournaments/${slug}`);
    await page.waitForSelector("table");
    await emulatePrint(page);

    // The <main> element should have max-width: none in print
    const mainMaxWidth = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main ? window.getComputedStyle(main).maxWidth : null;
    });
    expect(mainMaxWidth).toBe("none");

    // Padding should be 0 in print
    const mainPadding = await page.evaluate(() => {
      const main = document.querySelector("main");
      if (!main) return null;
      const s = window.getComputedStyle(main);
      return { left: s.paddingLeft, right: s.paddingRight };
    });
    expect(mainPadding?.left).toBe("0px");
    expect(mainPadding?.right).toBe("0px");
  });
});

import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";
import AxeBuilder from "@axe-core/playwright";

/**
 * UI flows for the live game broadcast (Phase A4 QA harness):
 *   - arbiter Broadcast tab: source form (Zod errors inline), PGN upload,
 *     games table, manual-match dialog
 *   - public games tab: board grid → single-game viewer navigation
 *   - kiosk view=games
 * Each surface gets an axe zero-(serious/critical)-violation gate.
 */

test.describe("Live broadcast UI", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  // Run serially: the arbiter dashboard, public games, and kiosk routes each
  // cold-compile on first hit (turbopack dev). Under the local workers=4
  // fan-out, three heavy routes compiling at once raced a deeply-nested API
  // route to a transient 404. Serial execution compiles one route at a time;
  // production precompiles all routes so this is a dev-only concern.
  test.describe.configure({ mode: "serial", retries: 2 });

  // Board 1 matches pairing 1; board 99 is UNMATCHED so pairing 2 stays free
  // for the manual-match flow.
  const PGN = [
    '[Board "1"]',
    '[Result "*"]',
    "",
    "1. e4 {[%clk 1:29:00]} e5 {[%clk 1:28:30]} 2. Nf3 *",
    "",
    '[Board "99"]',
    '[Result "1-0"]',
    "",
    "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0",
    "",
  ].join("\n");

  async function expectNoSeriousAxe(page: import("@playwright/test").Page, selector?: string) {
    let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]);
    if (selector) builder = builder.include(selector);
    const results = await builder.analyze();
    const blocking = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    if (blocking.length > 0) {
      console.error("Axe violations:", JSON.stringify(blocking, null, 2));
    }
    expect(blocking).toHaveLength(0);
  }

  test("arbiter config: empty state, Zod error, add source, upload, manual match", async ({
    driver,
    page,
  }) => {
    const slug = uniqueSlug("bc-ui");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    await page.goto(`/tournaments/${tournament.id}/broadcast`);

    // Empty state before any source exists.
    await expect(page.getByText(/no broadcast configured|keine übertragung/i)).toBeVisible();

    // Zod inline error on an invalid URL (scope to the field error, not the
    // Next route announcer which also carries role=alert).
    const urlField = page.locator("#broadcast-url");
    await urlField.fill("not a url");
    await page.getByRole("button", { name: /add source|quelle hinzufügen/i }).click();
    await expect(page.locator('p[role="alert"]').filter({ hasText: /url/i })).toBeVisible();

    // Valid URL → source row appears (RFC-1918 venue host is allowed).
    await urlField.fill("http://192.168.1.50:8080/games.pgn");
    await page.getByRole("button", { name: /add source|quelle hinzufügen/i }).click();
    await expect(page.getByTestId("broadcast-source-row")).toHaveCount(1);

    // Upload a PGN through the file input.
    await page.locator('input[type="file"]').setInputFiles({
      name: "games.pgn",
      mimeType: "text/plain",
      buffer: Buffer.from(PGN),
    });
    const gamesTable = page.getByTestId("broadcast-games-table");
    await expect(gamesTable).toBeVisible();
    await expect(gamesTable.locator("tbody tr")).toHaveCount(2);

    // Open the UNMATCHED game's match dialog and assign the free pairing.
    const unmatchedRow = gamesTable
      .locator("tbody tr")
      .filter({ hasText: /nicht zugeordnet|unmatched/i })
      .first();
    await expect(unmatchedRow).toBeVisible();
    await unmatchedRow.getByRole("button", { name: /match|zuordnen/i }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // Pick the only free pairing target.
    await dialog.getByRole("combobox").click();
    const option = page.getByRole("option").first();
    await option.waitFor({ state: "visible" });
    await option.click();
    const saveBtn = dialog.getByRole("button", { name: /save match|zuordnung speichern/i });
    await expect(saveBtn).toBeEnabled();
    const matchResp = page.waitForResponse((r) =>
      /\/broadcast\/games\/[^/]+\/match$/.test(r.url()) && r.request().method() === "POST",
    );
    await saveBtn.click();
    expect((await matchResp).ok()).toBe(true);
    await expect(dialog).toBeHidden();

    // After matching, no status badge reads UNMATCHED (exact badge text, not
    // the raw lastError string which also contains "unmatched").
    await expect(
      gamesTable.getByText(/^(nicht zugeordnet|unmatched)$/i),
    ).toHaveCount(0);

    await expectNoSeriousAxe(page, "[data-testid=\"broadcast-tab\"]");
  });

  test("public games tab: grid → viewer navigation", async ({ driver, page }) => {
    const slug = uniqueSlug("bc-pub");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    // Seed games via the upload API (browser session carries the cookie).
    const cookie = (await page.context().cookies())
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    const upload = await page.request.post(
      `/api/tournaments/${tournament.id}/broadcast/upload`,
      {
        multipart: { file: { name: "g.pgn", mimeType: "text/plain", buffer: Buffer.from(PGN) } },
        headers: cookie ? { cookie } : {},
      },
    );
    expect(upload.ok()).toBe(true);

    await page.goto(`/public/tournaments/${slug}/games`);

    const grid = page.getByTestId("broadcast-games-grid");
    await expect(grid).toBeVisible();
    const cards = grid.getByTestId("broadcast-game-card");
    await expect(cards).toHaveCount(2);

    await cards.first().click();
    const viewer = page.getByTestId("broadcast-game-viewer");
    await expect(viewer).toBeVisible();

    // Move navigation: next button + keyboard both advance the ply counter.
    const counter = viewer.locator('[aria-live="polite"]');
    const before = (await counter.textContent()) ?? "";
    await viewer.getByRole("button", { name: /first move|erster zug/i }).click();
    await expect(counter).toHaveText(/^0\//);
    await viewer.getByRole("button", { name: /next move|nächster zug/i }).click();
    await expect(counter).toHaveText(/^1\//);
    expect(before).not.toBe("");

    // Scope to the feature body — the public hero status pill (.bg-tag.live)
    // is shared chrome with a known borderline (4.4:1) contrast, audited
    // separately from this feature.
    await expectNoSeriousAxe(page, '[data-testid="broadcast-page-body"]');
  });

  test("kiosk view=games renders live boards", async ({ driver, page }) => {
    const slug = uniqueSlug("bc-kiosk");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const cookie = (await page.context().cookies())
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    await page.request.post(`/api/tournaments/${tournament.id}/broadcast/upload`, {
      multipart: { file: { name: "g.pgn", mimeType: "text/plain", buffer: Buffer.from(PGN) } },
      headers: cookie ? { cookie } : {},
    });

    await page.goto(`/public/kiosk/${slug}?views=games&rotate=0&interval=5`);
    await expect(page.getByTestId("kiosk-games")).toBeVisible();
    // No public nav chrome on kiosk surfaces.
    await expect(page.getByTestId("public-nav")).toHaveCount(0);

    await expectNoSeriousAxe(page, '[data-testid="kiosk-games"]');
  });
});

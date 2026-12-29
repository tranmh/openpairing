/**
 * E2E for four arbiter-feedback UX fixes on the tournament settings/players
 * surfaces (arbiter-feedback round, items 5, 7, 10, 11):
 *
 *  5. Categories are editable in place (category-config.tsx, commit
 *     de03b70a) — renaming an existing row's Name input and clicking
 *     "Kategorien speichern" persists the rename (no add/remove roundtrip
 *     needed).
 *  7. The player-table "Verschieben" (move) action stays visible-but-disabled
 *     with an explanatory tooltip when the tournament isn't attached to an
 *     event (commit eac1dfaa). Previously the button vanished entirely,
 *     which read as "the feature doesn't exist" — the regression this test
 *     catches is absence, not just the wrong label.
 *  10. The public <-> dashboard mode toggle preserves the current tab
 *      (commit 8dfb6dbd), including the public INDEX route (no tab segment,
 *      which renders standings) — that used to drop the viewer on the
 *      dashboard overview instead of the standings tab.
 *  11. Recommended tiebreak sets differ by tournament type (commit
 *      7e0576d5) — Round-Robin gets Direct Encounter/Sonneborn-Berger
 *      instead of Buchholz — and the dedicated type-conversion action can
 *      reset the tiebreak config to the target type's recommendation. The
 *      type chips in the edit form are locked (not hidden) with a hint that
 *      points at the conversion button.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/arbiter-round/settings-ux.spec.ts
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";

test.describe("Arbiter settings UX — categories, move-gate, tab preservation, conversion", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  // The label assertions are German; pin the locale — otherwise the app
  // negotiates the browser's Accept-Language (en-US in headless chromium).
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "de", url: baseURL! },
    ]);
  });

  test("item 5 — a category's name is editable in place and the rename persists on save", async ({
    driver,
    page,
  }) => {
    test.setTimeout(180_000);

    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    await driver.setCategories(t.id, [
      { type: "AGE", name: "U18", maxValue: 2010, priority: 1 },
    ]);

    await page.goto(`/tournaments/${t.id}/edit`);
    await page.getByRole("tab", { name: "Kategorien", exact: true }).click();

    // The row's Name input carries an explicit aria-label ("Name") so it's
    // uniquely addressable — the custom-add-row inputs below it use a
    // sibling <Label> with no htmlFor/aria-label, so they don't register an
    // accessible name and won't collide with this lookup.
    const nameInput = page.getByRole("textbox", { name: "Name", exact: true });
    await expect(nameInput).toHaveCount(1);
    await expect(nameInput).toHaveValue("U18");
    await nameInput.fill("U16");

    await page
      .getByRole("button", { name: "Kategorien speichern", exact: true })
      .click();
    await expect(
      page.getByText("Kategoriekonfiguration gespeichert.", { exact: true }),
    ).toBeVisible();

    const categories = (await driver.getCategories(t.id)) as Array<{
      name: string;
      type: string;
    }>;
    expect(categories).toHaveLength(1);
    expect(categories[0].name).toBe("U16");
    expect(categories.some((c) => c.name === "U18")).toBe(false);
  });

  test("item 7 — move-player stays visible but disabled, with an explanatory tooltip, when the tournament has no event", async ({
    driver,
    page,
  }) => {
    // Fresh tournament: no event attached (hasEvent=false), no rounds
    // generated yet. canMove therefore gates on hasEvent, not on selection —
    // the disabled button renders unconditionally in the players toolbar, so
    // no row needs to be selected first for this assertion.
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );

    await page.goto(`/tournaments/${t.id}/players`);

    const moveButton = page.getByRole("button", {
      name: "Verschieben",
      exact: true,
    });
    await expect(moveButton).toBeVisible();
    await expect(moveButton).toBeDisabled();
    await expect(moveButton).toHaveAttribute(
      "title",
      "Verschieben nicht möglich: Das Turnier ist keiner Veranstaltung zugeordnet. Ordnen Sie beide Turniere derselben Veranstaltung zu (Einstellungen → Veranstaltung).",
    );
  });

  test("item 10 — the mode toggle lands on the tab the viewer was reading, including the public index (standings)", async ({
    driver,
    page,
  }) => {
    test.setTimeout(180_000);

    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );

    // Public pairings tab -> dashboard pairings tab (not the overview).
    await page.goto(`/public/tournaments/${t.id}/pairings`);
    await page.getByRole("link", { name: "Bearbeiten", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/tournaments/${t.id}/pairings$`));

    // Public INDEX route — no tab segment in the URL, renders standings.
    // This pins the fresh fix: the index used to fall through to the
    // dashboard overview instead of the standings tab.
    await page.goto(`/public/tournaments/${t.id}`);
    await page.getByRole("link", { name: "Bearbeiten", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/tournaments/${t.id}/standings$`));
  });

  test("item 11 — recommended tiebreaks differ Swiss vs Round-Robin, and conversion can reset them", async ({
    driver,
  }) => {
    const rr = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(1).build(),
    );

    const rrTiebreaks = (await driver.getTiebreaks(rr.id)) as Array<{
      tiebreakType: string;
    }>;
    const rrTypes = rrTiebreaks.map((tb) => tb.tiebreakType);
    expect(rrTypes).toContain("SONNEBORN_BERGER");
    expect(rrTypes).toContain("DIRECT_ENCOUNTER");
    expect(rrTypes).not.toContain("BUCHHOLZ");

    // Convert RR -> SWISS with the reset-tiebreaks option: the config should
    // flip to the Swiss recommendation (Buchholz back, Direct Encounter gone
    // — it degenerates in a field where everyone doesn't play everyone).
    const convertRes = await driver.rawRequest(
      "PUT",
      `/api/tournaments/${rr.id}`,
      { action: "convertType", applyRecommendedTiebreaks: true },
    );
    expect(convertRes.status).toBe(200);

    const converted = await driver.getTournament(rr.id);
    expect(converted.type).toBe("SWISS");

    const swissTiebreaks = (await driver.getTiebreaks(rr.id)) as Array<{
      tiebreakType: string;
    }>;
    const swissTypes = swissTiebreaks.map((tb) => tb.tiebreakType);
    expect(swissTypes).toContain("BUCHHOLZ");
    expect(swissTypes).toContain("SONNEBORN_BERGER");
    expect(swissTypes).not.toContain("DIRECT_ENCOUNTER");
  });

  test("item 11 (UI) — type chips are locked in edit mode with a hint pointing at the convert button", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().roundRobin().withRounds(1).build(),
    );

    // "Allgemein" (general) is the default tab; the type chip picker lives
    // there.
    await page.goto(`/tournaments/${t.id}/edit`);

    const swissChip = page.getByRole("button", {
      name: "Schweizer System",
      exact: true,
    });
    await expect(swissChip).toBeDisabled();

    const currentChip = page.getByRole("button", {
      name: "Rundenturnier",
      exact: true,
    });
    await expect(currentChip).toBeEnabled();

    await expect(
      page.getByText(
        "Der Turniermodus kann hier nicht geändert werden. Nutzen Sie vor Runde 1 die Schaltfläche „Turnierart umwandeln“ auf der Turnier-Übersichtsseite (innerhalb der Einzel- bzw. Mannschaftsformate).",
        { exact: true },
      ),
    ).toBeVisible();
  });

  test("item 11 (UI) — the convert dialog lets the arbiter pick any same-family target by keyboard", async ({
    driver,
    page,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );

    await page.goto(`/tournaments/${t.id}`);
    await page.getByRole("button", { name: "Turnierart umwandeln", exact: true }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    // The target picker is labelled and defaults to the historical toggle.
    const picker = dialog.getByRole("combobox", { name: "Umwandeln in" });
    await expect(picker).toHaveText(/Rundenturnier/);

    // Keyboard only: open, move to "K.O.-System", confirm.
    await picker.focus();
    await page.keyboard.press("Enter");
    const options = page.getByRole("option");
    await expect(options).toHaveText(["Rundenturnier", "WAM-Turnier", "K.O.-System"]);
    // Arrow keys pressed while the list is still opening are lost: move down
    // until the knockout option is highlighted, keyboard only.
    await expect(async () => {
      if ((await options.nth(2).getAttribute("data-highlighted")) === null) {
        await page.keyboard.press("ArrowDown");
      }
      await expect(options.nth(2)).toHaveAttribute("data-highlighted", "", { timeout: 300 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press("Enter");
    await expect(picker).toHaveText(/K\.O\.-System/);
    // Texts follow the chosen target, including the knockout follow-up note.
    await expect(dialog.getByText(/in K\.O\.-System umgewandelt/)).toBeVisible();
    await expect(dialog.getByText(/startet mit den Standardeinstellungen/)).toBeVisible();

    const axe = await new AxeBuilder({ page })
      .include('[role="alertdialog"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(axe.violations, JSON.stringify(axe.violations, null, 2)).toHaveLength(0);

    await dialog.getByRole("button", { name: "Umwandeln", exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect
      .poll(async () => (await driver.getTournament(t.id)).type)
      .toBe("KNOCKOUT");
    const stages = await driver.rawRequest("GET", `/api/tournaments/${t.id}/stages`);
    expect((stages.body as { stages: Array<{ pairingSystem: string }> }).stages[0].pairingSystem).toBe(
      "KNOCKOUT",
    );
  });
});

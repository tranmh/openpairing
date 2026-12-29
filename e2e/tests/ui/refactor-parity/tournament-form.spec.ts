/**
 * Refactor parity — the tournament edit form (TournamentForm): a save with
 * edits on two tabs (full PUT body), the validation path when the invalid
 * field lives on a tab that is not shown, and the registration toggle that
 * auto-fills an empty public slug.
 *
 * With PARITY_DUMP_DIR set, the normalised request bodies are written there
 * so the runs against two servers can be diffed byte for byte.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { captureRequest, dumpForParity, openPage, pinEnglish, recordMutations } from "./parity-helpers";

async function openEdit(page: Page, tournamentId: string) {
  await openPage(page, `/tournaments/${tournamentId}/edit`, () => page.locator("#name"));
  // Typing before hydration races RHF's registration of the SSR'd inputs; a
  // working tab switch proves the form is hydrated.
  await tab(page, "Other").click();
  await expect(page.locator("#pointsForBye")).toBeVisible();
  await tab(page, "General").click();
  await expect(page.locator("#name")).toBeVisible();
}

function tab(page: Page, label: string) {
  return page.getByRole("tab", { name: label, exact: true });
}

const save = (page: Page) => page.getByRole("button", { name: "Save Changes", exact: true }).click();

test.describe("Refactor parity — tournament edit form", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("edits on the general and the other tab are saved in one PUT with the full body", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    await openEdit(page, t.id);

    const newName = `${t.name} renamed`;
    await page.locator("#name").fill(newName);
    await tab(page, "Other").click();
    await page.locator("#pointsForBye").fill("0.5");
    // Back and forth: the general-tab edit survives the tab switch.
    await tab(page, "General").click();
    await expect(page.locator("#name")).toHaveValue(newName);
    await tab(page, "Other").click();
    await expect(page.locator("#pointsForBye")).toHaveValue("0.5");

    const req = await captureRequest(page, "PUT", /^\/api\/tournaments\/[^/]+$/, () => save(page));
    expect(req.path).toBe(`/api/tournaments/${t.id}`);
    const body = req.body as Record<string, unknown>;
    expect(body.name).toBe(newName);
    expect(body.pointsForBye).toBe(0.5);
    expect(body.type).toBe("SWISS");
    expect(body.rounds).toBe(5);
    expect(body).not.toHaveProperty("breakGlass");
    dumpForParity("tournament-form-put", body, { [t.id]: "<id>", [t.name]: "<name>", [String(t.publicSlug)]: "<slug>" });

    await page.waitForURL(new RegExp(`/tournaments/${t.id}$`), { timeout: 60_000 });
    const saved = await driver.getTournament(t.id);
    expect(saved.name).toBe(newName);
    expect(saved.pointsForBye).toBe(0.5);
  });

  test("an empty name blocks the save from another tab; the error shows on the general tab", async ({ driver, page }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    const mutations = recordMutations(page);
    await openEdit(page, t.id);

    await page.locator("#name").fill("");
    await tab(page, "Other").click();
    await save(page);

    // Nothing is sent, the visible tab does not change.
    await page.waitForTimeout(1_000);
    expect(mutations).toEqual([]);
    await expect(tab(page, "Other")).toHaveAttribute("aria-selected", "true");
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? `${el.tagName}#${el.id}:${(el.textContent ?? "").trim().slice(0, 30)}` : "none";
    });
    dumpForParity("tournament-form-invalid-focus", focused, {});
    expect(focused).toBe("BUTTON#:Save Changes");

    await tab(page, "General").click();
    const nameError = page.locator("#name").locator("xpath=following-sibling::p[1]");
    await expect(nameError).toBeVisible();
    await expect(nameError).toHaveText("Tournament name is required");
    dumpForParity("tournament-form-name-error", await nameError.innerText(), {});
    expect(page.url()).toContain(`/tournaments/${t.id}/edit`);
  });

  test("opening registration with an empty slug auto-generates it from the name", async ({ driver, page }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).withName(`Parity Open ${Date.now()}`).build(),
    );
    await openEdit(page, t.id);

    await page.locator("#publicSlug").fill("");
    await tab(page, "Self-Service").click();
    await page.locator("#registrationOpen").click();
    await expect(page.getByText("A URL slug was auto-generated from the tournament name.")).toBeVisible();
    await tab(page, "General").click();
    const expected = t.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    await expect(page.locator("#publicSlug")).toHaveValue(expected);

    const req = await captureRequest(page, "PUT", /^\/api\/tournaments\/[^/]+$/, () => save(page));
    const body = req.body as Record<string, unknown>;
    expect(body.registrationOpen).toBe(true);
    expect(body.publicSlug).toBe(expected);
    dumpForParity("tournament-form-registration-put", body, { [t.id]: "<id>", [t.name]: "<name>", [expected]: "<slug>" });
    await page.waitForURL(new RegExp(`/tournaments/${t.id}$`), { timeout: 60_000 });
  });
});

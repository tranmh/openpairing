/**
 * F-B1 (altbach-day follow-up): the public registration of a school tournament
 * asks for the school grade, and the arbiter's registration list shows it.
 *
 * 1. The form labels the club field "Club / School" and has a "Grade level"
 *    field with its help text; submitting without a grade is refused on the
 *    field, with a grade it is accepted. Axe (naming rules) on the form.
 * 2. The arbiter's registrations page lists the grade in its own column, and
 *    approving the registration gives the player that grade.
 *
 * English is pinned (NEXT_LOCALE=en).
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { uniqueEmail, uniqueSlug } from "../../../helpers/unique-id";
import { FIRST_LOAD_TIMEOUT, pinEnglish } from "../refactor-parity/parity-helpers";

const NAME_RULES = ["button-name", "label", "select-name", "link-name", "aria-input-field-name"];

test.describe("F-B1: school grade on the public registration form", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("F-B1: a school tournament's form asks for the grade and the arbiter's list shows it", async ({
    driver,
    portalDriver,
    page,
  }) => {
    test.setTimeout(240_000);
    const slug = uniqueSlug("school-ui");
    const t = await driver.createTournament({
      ...new TournamentBuilder().swiss().withRounds(5).withPublicSlug(slug).withRegistration(true).build(),
      isSchoolTournament: true,
    });
    await driver.publishTournament(t.id, true);
    await portalDriver.authenticateAsPlayer(slug, uniqueEmail("pupil-ui"), t.id);

    await page.goto(`/public/tournaments/${slug}/register`, { timeout: FIRST_LOAD_TIMEOUT });
    const grade = page.getByLabel("Grade level", { exact: true });
    await expect(grade).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
    await expect(page.getByLabel("Club / School", { exact: true })).toBeVisible();
    await expect(page.getByText("School tournament: the grade the player attends this school year.")).toBeVisible();

    const axe = await new AxeBuilder({ page }).include("form").withRules(NAME_RULES).analyze();
    expect(axe.violations).toEqual([]);

    await page.locator("#name").fill("Paula Pupil");
    await page.getByLabel("Accept privacy notice").check();
    await page.getByRole("button", { name: "Register", exact: true }).click();
    await expect(page.getByText("Enter the school grade, e.g. 5 or 5a.")).toBeVisible();
    expect(await driver.getRegistrations(t.id)).toHaveLength(0);

    await grade.fill("5a");
    await page.getByRole("button", { name: "Register", exact: true }).click();
    await expect(page.getByText("Registration submitted! The arbiter will review it.")).toBeVisible();
    const [reg] = await driver.getRegistrations(t.id, "PENDING");
    expect(reg.playerData.klassenstufe).toBe("5a");

    await page.goto(`/tournaments/${t.id}/registrations`, { timeout: FIRST_LOAD_TIMEOUT });
    const table = page.locator("table.bg-table").last();
    await expect(table.getByRole("columnheader", { name: "Grade level" })).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
    const row = table.getByRole("row", { name: /Paula Pupil/ });
    await expect(row.getByRole("cell", { name: "5a", exact: true })).toBeVisible();

    await driver.approveRegistration(t.id, reg.id);
    const players = (await driver.getPlayers(t.id)) as { name: string; klassenstufe?: string | null }[];
    expect(players.find((p) => p.name === "Paula Pupil")?.klassenstufe).toBe("5a");
  });
});

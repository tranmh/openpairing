/**
 * F-B3 (altbach-day follow-up): every select, input and icon button the
 * arbiter or a visitor meets has an accessible name.
 *
 * The altbach-day walk (e2e/tests/ui/altbach-day/arbiter-day.spec.ts, S-UI-9a)
 * audits the pages of Saturday's flow. This sweep covers the surfaces that walk
 * does not reach: the wizard's format step for the round-robin and knockout
 * types and its multi-stage builder with every stage system expanded, every tab
 * of the tournament settings (collaborators included), the dashboard pages
 * around a tournament (registrations, check-in, disputes, backups, media,
 * broadcast, activity, results, teams) and the public register, players,
 * games, photos, activity and bracket pages.
 *
 * Only the naming rules run (axe: button-name, label, select-name, link-name,
 * aria-input-field-name), plus F-C1's check that no `aria-label` is technical
 * (an id, a message key, a slug); the rest of WCAG is the walk's and the
 * per-feature specs' business. English is pinned (NEXT_LOCALE=en).
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { getUserIdByEmail } from "../../../helpers/db-admin";
import { uniqueEmail } from "../../../helpers/unique-id";
import { FIRST_LOAD_TIMEOUT, pinEnglish, sortedPlayers } from "../refactor-parity/parity-helpers";

const NAME_RULES = ["button-name", "label", "select-name", "link-name", "aria-input-field-name"];

interface Hit {
  where: string;
  rule: string;
  targets: string[];
}

/**
 * F-C1: a name axe accepts can still be technical — the registration table
 * named its row checkboxes `select-<registration id>`. A database id, an
 * untranslated message key (`namespace.key`) or a bare lower-case slug
 * (`select-3`) is not a name. Twin of the unit check in
 * src/components/__tests__/control-names.test.tsx.
 */
function isTechnicalName(name: string): boolean {
  const n = name.trim();
  if (/[a-z0-9]{20,}/i.test(n) && /\d/.test(n)) return true;
  if (/^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/.test(n)) return true;
  return /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+$/.test(n);
}

async function audit(page: Page, where: string, hits: Hit[]) {
  await waitForAnimationsToSettle(page);
  const result = await new AxeBuilder({ page }).withRules(NAME_RULES).analyze();
  for (const v of result.violations) {
    hits.push({ where, rule: v.id, targets: v.nodes.map((n) => `${n.target.join(" ")} :: ${n.html.slice(0, 160)}`) });
  }
  const labels = await page
    .locator("[aria-label]")
    .evaluateAll((els) => els.map((el) => `${el.tagName.toLowerCase()} :: ${el.getAttribute("aria-label") ?? ""}`));
  const technical = labels.filter((l) => isTechnicalName(l.slice(l.indexOf(" :: ") + 4)));
  if (technical.length > 0) hits.push({ where, rule: "technical-name", targets: technical });
}

async function visit(page: Page, path: string) {
  const response = await page.goto(path, { timeout: FIRST_LOAD_TIMEOUT, waitUntil: "load" });
  expect(response?.status(), `${path} answers`).toBeLessThan(400);
  await page.waitForLoadState("networkidle", { timeout: FIRST_LOAD_TIMEOUT }).catch(() => {});
}

function report(hits: Hit[]) {
  test.info().annotations.push({ type: "hits", description: JSON.stringify(hits, null, 1) });
  if (hits.length > 0) console.error("Unnamed controls:", JSON.stringify(hits, null, 1));
  expect(hits).toEqual([]);
}

test.describe("F-B3: unnamed controls", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL }) => pinEnglish(context, baseURL));

  test("F-B3: the wizard's format step and the multi-stage builder name every control", async ({ driver, page }) => {
    // The `driver` fixture signs the arbiter in on this page.
    void driver;
    test.setTimeout(480_000);
    const hits: Hit[] = [];
    const stepTitle = (title: string) => page.locator(".bg-form-card h4", { hasText: new RegExp(`^${title}$`) });
    const next = () => page.getByRole("button", { name: "Next", exact: true }).click();

    async function toFormat(type: RegExp) {
      await visit(page, "/tournaments/new");
      await expect(stepTitle("Tournament type")).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
      await page.getByRole("button", { name: type }).first().click();
      await next();
      await expect(stepTitle("Basics")).toBeVisible();
      await page.locator("#name").fill("F-B3 wizard");
      await next();
    }

    for (const [label, type] of [
      ["round robin", /^Round Robin(?! for Teams)/],
      ["knockout", /^Knockout(?! for Teams)/],
      ["team round robin", /^Round Robin for Teams/],
      ["team knockout", /^Knockout for Teams/],
      ["Swiss", /^Swiss System(?! for Teams)/],
    ] as const) {
      await toFormat(type);
      await expect(stepTitle("Format & rounds")).toBeVisible();
      await audit(page, `wizard format: ${label}`, hits);
      if (label === "knockout") {
        await page.getByRole("combobox", { name: "Bracket Format" }).click();
        await page.getByRole("listbox").getByRole("option", { name: "Double Elimination" }).click();
        await expect(page.getByRole("combobox", { name: "Grand Final" })).toBeVisible();
        await audit(page, "wizard format: knockout, double elimination", hits);
      }
    }

    // Multi-stage: every stage system the builder offers, expanded.
    await visit(page, "/tournaments/new");
    await expect(stepTitle("Tournament type")).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT });
    await page.getByRole("button", { name: /^Multi-stage/ }).click();
    await next();
    await page.locator("#name").fill("F-B3 pipeline");
    await next();
    await expect(stepTitle("Stage pipeline")).toBeVisible();
    const collapsed = page.getByRole("button", { name: "Settings", expanded: false });
    while ((await collapsed.count()) > 0) await collapsed.first().click();
    await audit(page, "wizard stages: preset pipeline expanded", hits);
    const second = page.locator('li[aria-label="Stage 2"]');
    const systemSelect = second.getByRole("combobox", { name: "System" });
    const options = await (async () => {
      await systemSelect.click();
      const names = await page.getByRole("listbox").getByRole("option").allInnerTexts();
      await page.keyboard.press("Escape");
      return names.map((n) => n.trim()).filter(Boolean);
    })();
    for (const option of options) {
      await systemSelect.click();
      await page.getByRole("listbox").getByRole("option", { name: option, exact: true }).click();
      const toggle = second.getByRole("button", { name: "Settings", expanded: false });
      if (await toggle.count()) await toggle.click();
      await audit(page, `wizard stages: second stage ${option}`, hits);
    }
    report(hits);
  });

  test("F-B3: the settings tabs, the tournament pages and the public pages name every control", async ({
    driver,
    portalDriver,
    page,
    arbiterFactory,
  }) => {
    test.setTimeout(420_000);
    const hits: Hit[] = [];

    const t = await driver.createTournament({
      ...new TournamentBuilder().swiss().withRounds(5).published().withRegistration(true).withCheckIn().build(),
      isSchoolTournament: true,
    });
    await driver.addPlayersBulk(t.id, sortedPlayers(8));
    await driver.generateRound(t.id);
    const colleague = await arbiterFactory();
    await driver.rawRequest("POST", `/api/tournaments/${t.id}/collaborators`, {
      userId: await getUserIdByEmail(colleague.email),
      permission: "FULL",
    });
    const slug = (await driver.getTournament(t.id)).publicSlug as string;
    // A pending registration, so the registrations page shows its row checkbox (F-C1).
    await portalDriver.authenticateAsPlayer(slug, uniqueEmail("names-reg"), t.id);
    await portalDriver.submitRegistration(slug, { name: "Paula Pupil", klassenstufe: "5a" });

    for (const tab of [
      "general",
      "description",
      "other",
      "tiebreaks",
      "categories",
      "schedule",
      "prizes",
      "self-service",
      "collaborators",
    ]) {
      await visit(page, `/tournaments/${t.id}/edit?tab=${tab}`);
      await audit(page, `settings: ${tab}`, hits);
    }
    await visit(page, `/tournaments/${t.id}/registrations`);
    const registrations = page.locator("table.bg-table").last();
    await expect(registrations.getByRole("checkbox", { name: "Select Paula Pupil", exact: true })).toBeVisible({
      timeout: FIRST_LOAD_TIMEOUT,
    });
    await expect(
      registrations.getByRole("checkbox", { name: "Select all pending registrations", exact: true }),
    ).toBeVisible();
    for (const sub of ["registrations", "check-in", "disputes", "backups", "media", "broadcast", "activity", "results", "standings"]) {
      await visit(page, `/tournaments/${t.id}/${sub}`);
      await audit(page, `dashboard: ${sub}`, hits);
    }
    for (const sub of ["register", "players", "games", "photos", "activity"]) {
      await visit(page, `/public/tournaments/${slug}/${sub}`);
      await audit(page, `public: ${sub}`, hits);
    }

    const team = await driver.createTournament({
      ...new TournamentBuilder().swissTeam(4).withRounds(5).published().withRegistration(true).withTeamRegistration().build(),
    });
    await driver.createTeam(team.id, { name: "Altbach I" });
    await visit(page, `/tournaments/${team.id}/teams`);
    await audit(page, "dashboard: teams", hits);
    await visit(page, `/tournaments/${team.id}/edit?tab=general`);
    await audit(page, "settings: team general", hits);
    const teamSlug = (await driver.getTournament(team.id)).publicSlug as string;
    await visit(page, `/public/tournaments/${teamSlug}/register`);
    await audit(page, "public: team register", hits);

    const ko = await driver.createTournament(new TournamentBuilder().knockout().withRounds(3).published().build());
    await driver.addPlayersBulk(ko.id, sortedPlayers(8));
    await driver.generateRound(ko.id);
    await visit(page, `/tournaments/${ko.id}/edit?tab=general`);
    await audit(page, "settings: knockout general", hits);
    const koSlug = (await driver.getTournament(ko.id)).publicSlug as string;
    await visit(page, `/public/tournaments/${koSlug}/bracket`);
    await audit(page, "public: bracket", hits);

    for (const path of ["/tournaments", "/events", "/rating-lists", "/account", "/me"]) {
      await visit(page, path);
      await audit(page, `dashboard: ${path}`, hits);
    }
    report(hits);
  });
});

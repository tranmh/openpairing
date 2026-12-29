/**
 * UI e2e for grouped stages (open issues A12, docs/plans/open-issues-after-
 * refactoring.md): a grouped round-robin stage (GROUPS_TO_KO in its group
 * phase) is shown as one table PER GROUP — never one table across groups that
 * never played each other — on the kiosk standings view, the public crosstable
 * page and the dashboard reports.
 *
 * The per-group entrants, ranks and scopes are covered by vitest
 * (src/lib/kiosk/__tests__/snapshots-grouped-stage.test.ts,
 * src/app/public/tournaments/[slugOrId]/__tests__/crosstable-grouped-stage.test.tsx,
 * src/app/(dashboard)/tournaments/[id]/reports/__tests__/reports-grouped-stage.test.tsx);
 * what only a browser proves is that the group tables reach the screen.
 *
 * No engine binary needed: a grouped round robin pairs by Berger tables.
 * Setup goes through the API driver on the page's own request context, so the
 * arbiter's session cookie also authenticates the dashboard reports page.
 *
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *      e2e/tests/ui/public/grouped-stage-views.spec.ts
 */
import { test, expect, type APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import { uniqueId, uniqueSlug } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";
import type { PairingData } from "../../../drivers/tournament-driver";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const PLAYER_COUNT = 8;

interface StageInfo {
  id: string;
  index: number;
  pairingSystem: string;
  groups: Array<{ id: string; index: number; label: string }>;
}

async function arbiterDriver(request: APIRequestContext): Promise<ApiDriver> {
  const id = uniqueId();
  const email = `${id}@grouped-stage-test.local`;
  const driver = new ApiDriver(request, BASE_URL);
  await driver.registerUser(`User ${id}`, email, "Test123!");
  await promoteToArbiter(email);
  await driver.login(email, "Test123!");
  return driver;
}

/**
 * A GROUPS_TO_KO pipeline in its group phase: every group round played (all
 * white wins), the knockout not yet started. Returns the slug, the tournament
 * id and the group labels in `StageGroup.index` order.
 */
async function groupPhase(request: APIRequestContext) {
  const driver = await arbiterDriver(request);
  const slug = uniqueSlug("grouped-stage");
  const tournament = await driver.createTournament(
    new TournamentBuilder().roundRobin().withRounds(3).withPublicSlug(slug).build(),
  );

  const presetRes = await request.post(
    `${BASE_URL}/api/tournaments/${tournament.id}/stages/from-preset`,
    { data: { preset: "GROUPS_TO_KO", registrationCount: PLAYER_COUNT } },
  );
  expect(presetRes.status(), await presetRes.text()).toBe(201);

  await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

  // Grouped generation: every group round in one call.
  const genRes = await request.post(`${BASE_URL}/api/tournaments/${tournament.id}/rounds`);
  expect(genRes.status(), await genRes.text()).toBe(201);
  const generated = (await genRes.json()) as Array<{ roundNumber: number }>;
  for (const { roundNumber } of generated) {
    const roundRes = await request.get(
      `${BASE_URL}/api/tournaments/${tournament.id}/rounds/${roundNumber}`,
    );
    const pairings = (await roundRes.json()).pairings as PairingData[];
    await driver.submitResults(tournament.id, roundNumber, allWhiteWins(pairings) as never);
  }

  const stagesRes = await request.get(`${BASE_URL}/api/tournaments/${tournament.id}/stages`);
  expect(stagesRes.status(), await stagesRes.text()).toBe(200);
  const stages = (await stagesRes.json()).stages as StageInfo[];
  const groupStage = stages.find((s) => s.index === 0)!;
  expect(groupStage.pairingSystem).toBe("ROUND_ROBIN");
  const labels = [...groupStage.groups].sort((a, b) => a.index - b.index).map((g) => g.label);
  expect(labels.length).toBeGreaterThan(1);
  return { id: tournament.id, slug, stageId: groupStage.id, labels };
}

test.describe("Grouped stage: one table per group (UI)", () => {
  test("kiosk standings, public crosstable and the crosstable report", async ({ page }) => {
    const { id, slug, stageId, labels } = await groupPhase(page.request);
    const perGroup = PLAYER_COUNT / labels.length;

    // ── Kiosk standings: one section per group, headed by its name ──
    await page.goto(`${BASE_URL}/public/kiosk/${slug}?views=standings&rotate=0&interval=300`);
    const kiosk = page.getByTestId("kiosk-standings-grouped");
    await expect(kiosk).toBeVisible();
    const kioskGroups = kiosk.getByTestId("kiosk-standings-group");
    await expect(kioskGroups).toHaveCount(labels.length);
    for (const [i, label] of labels.entries()) {
      const section = kioskGroups.nth(i);
      await expect(section.getByRole("heading", { level: 3 })).toHaveText(label);
      // The table is named by its group heading and holds the group only.
      await expect(page.getByRole("table", { name: label })).toBeVisible();
      await expect(section.locator("tbody tr")).toHaveCount(perGroup);
      // Rank 1 exists once per group.
      await expect(section.locator("tbody tr").first()).toContainText("1");
    }

    // ── Public crosstable: one crosstable per group ──
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/crosstable?stage=${stageId}`);
    const crossGroups = page.getByTestId("crosstable-group");
    await expect(crossGroups).toHaveCount(labels.length);
    for (const [i, label] of labels.entries()) {
      const section = crossGroups.nth(i);
      await expect(section.getByRole("heading", { level: 3 })).toContainText(label);
      await expect(section.locator("tbody tr")).toHaveCount(perGroup);
    }

    // The progress view of the same stage: one progress table per group.
    await page.goto(`${BASE_URL}/public/tournaments/${slug}/crosstable?stage=${stageId}&view=progress`);
    await expect(page.getByTestId("progress-table")).toHaveCount(labels.length);

    // ── Dashboard report: one crosstable per group, each headed "… — <group>" ──
    await page.goto(`${BASE_URL}/tournaments/${id}/reports?type=crosstable`);
    const headings = page.locator(".report-header h1");
    await expect(headings).toHaveCount(labels.length);
    for (const [i, label] of labels.entries()) {
      await expect(headings.nth(i)).toContainText(` — ${label}`);
    }
  });
});

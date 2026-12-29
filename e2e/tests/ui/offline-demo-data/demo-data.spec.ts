/**
 * Demo data in the offline profile (docs/plans/offline-single-binary.md,
 * Phase 2c), through the tournaments page: the card on an empty list, the
 * load with its progress, one tournament of each of the seven types opens
 * (page and standings API), "Remove demo data" brings the empty list and the
 * card back. Runs in `./e2e/run.sh --driver ui --profile offline`; in a
 * hosted run it checks that the route does not exist.
 *
 * One spec loads the demo data (it is global to the instance); serial.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect, deleteUserCascade, type RoleIdentity } from "../../../fixtures/roles";
import { OFFLINE_PROFILE_VAR } from "../../../offline-profile";

const OFFLINE = process.env[OFFLINE_PROFILE_VAR] === "offline";
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;

test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

async function signInPage(page: Page, who: RoleIdentity) {
  const { cookies } = await who.context.storageState();
  await page.context().addCookies(cookies);
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE_URL }]);
}

interface Listed {
  id: string;
  name: string;
  type: string;
}

/** Every tournament the list API names for `q=DEMO` (paginated: 60 a page at most). */
async function listDemo(who: RoleIdentity, scope: "mine" | "all"): Promise<Listed[]> {
  const out: Listed[] = [];
  for (let page = 1; page < 20; page++) {
    const res = await who.driver.rawRequest("GET", `/api/tournaments?scope=${scope}&pageSize=60&page=${page}&q=DEMO`);
    expect(res.status).toBe(200);
    const body = res.body as { tournaments: Listed[]; total: number };
    out.push(...body.tournaments);
    if (out.length >= body.total || body.tournaments.length === 0) break;
  }
  return out.filter((t) => t.name.startsWith("DEMO "));
}

/**
 * Clean-up after a failure: waits for a running job, then removes whatever
 * demo data is left (the demo event belongs to the admin, so the user row
 * cannot go before it).
 */
async function removeDemoDataLeftOver(who: RoleIdentity): Promise<void> {
  for (let i = 0; i < 600; i++) {
    const res = await who.driver.rawRequest("GET", "/api/offline/demo-data");
    const state = (res.body as { state?: string }).state;
    if (state === "none" || res.status !== 200) return;
    if (state !== "loading" && state !== "removing") {
      await who.driver.rawRequest("DELETE", "/api/offline/demo-data?confirm=changed");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function expectNoAxeViolations(page: Page, selector: string) {
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  if (axe.violations.length > 0) console.error("Axe violations:", JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
}

test("hosted: the demo-data route does not exist", async ({ roleFactory }) => {
  test.skip(OFFLINE, "the hosted contract");
  const admin = await roleFactory("ADMIN");
  try {
    const res = await admin.driver.rawRequest("GET", "/api/offline/demo-data");
    expect(res.status).toBe(404);
  } finally {
    await deleteUserCascade(admin.email);
  }
});

test("offline: load demo data from the empty list, open each type, remove it again", async ({ page, roleFactory }) => {
  test.skip(!OFFLINE, "offline profile only (--profile offline)");
  const admin = await roleFactory("ADMIN");
  try {
    await signInPage(page, admin);
    await page.goto("/tournaments");
    const offer = page.getByTestId("demo-data-offer");
    await expect(offer).toBeVisible();
    await expect(offer).toContainText("See it in action");
    await expectNoAxeViolations(page, '[data-testid="demo-data-offer"]');

    const t0 = Date.now();
    await offer.getByRole("button", { name: "Load demo tournaments" }).click();
    await expect(page.getByTestId("demo-data-progress")).toBeVisible();
    await expect(page.getByRole("progressbar")).toBeVisible();
    const loaded = page.getByTestId("demo-data-loaded");
    await expect(loaded).toBeVisible({ timeout: 240_000 });
    console.log(`[demo-data e2e] load via the page: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await expect(loaded).toContainText(/Demo data loaded \(tournaments: \d+\)/);
    await expectNoAxeViolations(page, '[data-testid="demo-data-loaded"]');
    await expect(page.getByText("DEMO ", { exact: false }).first()).toBeVisible();

    // One tournament per type: its page opens, its standings answer.
    const tournaments = await listDemo(admin, "mine");
    for (const type of TYPES) {
      const t = tournaments.find((x) => x.type === type);
      expect(t, `a DEMO tournament of type ${type}`).toBeTruthy();
      await page.goto(`/tournaments/${t!.id}`);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(t!.name);
      const standings = await admin.driver.rawRequest("GET", `/api/tournaments/${t!.id}/standings`);
      expect(standings.status, `standings of ${t!.name}`).toBe(200);
    }

    await page.goto("/tournaments");
    await page.getByTestId("demo-data-loaded").getByRole("button", { name: "Remove demo data" }).click();
    await expect(page.getByTestId("demo-data-offer")).toBeVisible({ timeout: 120_000 });
    expect(await listDemo(admin, "all")).toEqual([]);
  } finally {
    await removeDemoDataLeftOver(admin);
    await deleteUserCascade(admin.email);
  }
});

/**
 * PLAYER multi-profile dashboard (`/me`).
 *
 * Scenario: a trainer/parent PLAYER manages two child profiles, each shown
 * as its own Player row in different tournaments. The `/me` page should
 * render both player groups and surface a "Verwalten / auslagern" (Manage
 * / split off) link per card so the user can act on each profile
 * independently. See commit 32fefca (multi-profile discoverability) and
 * src/app/(dashboard)/me/page.tsx.
 *
 * Seeding:
 *   1. Arbiter creates two SWISS tournaments
 *   2. Adds one Player row to each
 *   3. Direct DB update: link both Player rows to the PLAYER user
 */
import { test, expect } from "../../../fixtures/roles";
import { test as arbiterTest } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  getUserIdByEmail,
  linkPlayerToUser,
  deleteUserCascade,
} from "../../../helpers/db-admin";
import { uniqueId } from "../../../helpers/unique-id";

const mergedTest = test;

mergedTest.describe("PLAYER /me — multi-profile view", () => {
  mergedTest.skip(
    process.env.E2E_DRIVER !== "ui",
    "UI test requires E2E_DRIVER=ui",
  );

  mergedTest(
    "two linked Player rows → /me shows both with manage/split affordance",
    async ({ page, roleFactory, playwright }, _testInfo) => {
      // 1. Spin up an ARBITER to create the tournaments + Player rows. We
      // can't reuse the role fixture's PLAYER context for this because
      // PLAYERs can't create tournaments — different driver.
      const baseUrl = process.env.BASE_URL || "http://localhost:3000";
      const arbiterCtx = await playwright.request.newContext({
        baseURL: baseUrl,
        extraHTTPHeaders: { Accept: "application/json" },
      });
      const arbiterIdentity = await (async () => {
        const { ApiDriver } = await import("../../../drivers/api-driver");
        const { promoteToArbiter } = await import("../../../helpers/db-admin");
        const unique = uniqueId();
        const email = `mp-arb-${unique}@test.local`;
        const driver = new ApiDriver(arbiterCtx, baseUrl);
        await driver.registerUser(`Arb ${unique}`, email, "Test123!");
        await promoteToArbiter(email);
        await driver.login(email, "Test123!");
        return { driver, email };
      })();

      const player = await roleFactory("PLAYER");
      const playerUserId = await getUserIdByEmail(player.email);
      expect(playerUserId).toBeTruthy();

      try {
        // 2. Two tournaments + one player each.
        const ta = await arbiterIdentity.driver.createTournament(
          new TournamentBuilder().swiss().withRounds(3).build(),
        );
        const tb = await arbiterIdentity.driver.createTournament(
          new TournamentBuilder().swiss().withRounds(3).build(),
        );
        const playerA = await arbiterIdentity.driver.addPlayer(ta.id, {
          name: "Alex (Profile A)",
          ratingNational: 1500,
          ratingInternational: 1500,
        });
        const playerB = await arbiterIdentity.driver.addPlayer(tb.id, {
          name: "Sam (Profile B)",
          ratingNational: 1400,
          ratingInternational: 1400,
        });

        // 3. Link both Player rows to the same User. Without this the /me
        // page query (`where: { userId }`) finds nothing.
        await linkPlayerToUser(playerA.id, playerUserId as string);
        await linkPlayerToUser(playerB.id, playerUserId as string);

        // 4. Log into the player via the real /login form (the role
        // fixture stores cookies on an isolated APIRequestContext, not on
        // the browser context we use for UI assertions).
        await page.goto("/login");
        // The Board Grid login uses role="tab" buttons for the magic-link /
        // password segmented control — getByRole("button") no longer matches.
        await page
          .getByRole("tab", { name: /^(Passwort|Password)$/ })
          .click();
        await page.locator("#email").fill(player.email);
        await page.locator("#password").fill("Test123!");
        await page.locator('button[type="submit"]').click();
        await page.waitForURL(/\/tournaments$/, { timeout: 15_000 });
        await page.goto("/me");

        // Heading "Spieler in Ihrer Obhut (2)"
        await expect(
          page.getByRole("heading", {
            name: /Spieler in Ihrer Obhut|Players in your care/,
          }),
        ).toBeVisible();

        // Both player names show.
        await expect(page.getByText("Alex (Profile A)")).toBeVisible();
        await expect(page.getByText("Sam (Profile B)")).toBeVisible();

        // Per-card manage/split affordance appears at least once per card
        // (2 cards → at least 2 links). The link text is "Verwalten /
        // auslagern" / "Manage / split off".
        const manageLinks = page.getByRole("link", {
          name: /Verwalten \/ auslagern|Manage \/ split off/,
        });
        const count = await manageLinks.count();
        expect(count).toBeGreaterThanOrEqual(2);
      } finally {
        await deleteUserCascade(player.email);
        await deleteUserCascade(arbiterIdentity.email);
        await arbiterCtx.dispose();
      }
    },
  );
});

// Silence the unused-import warning — keep the arbiter test fixture available
// for future expansion (e.g., adding a second seeded tournament via a
// non-impersonated arbiter session).
void arbiterTest;

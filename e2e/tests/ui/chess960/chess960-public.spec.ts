import { test, expect, type APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueId, uniqueSlug } from "../../../helpers/unique-id";
import { ApiDriver } from "../../../drivers/api-driver";
import { promoteToArbiter } from "../../../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

async function arbiterDriver(request: APIRequestContext): Promise<ApiDriver> {
  const id = uniqueId();
  const email = `${id}@c960-test.local`;
  const driver = new ApiDriver(request, BASE_URL);
  await driver.registerUser(`User ${id}`, email, "Test123!");
  await promoteToArbiter(email);
  await driver.login(email, "Test123!");
  return driver;
}

test.describe("Chess960 public surfaces", () => {
  test("public pairings page shows badge, position card and board diagram", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("c960-public");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withChess960("TOURNAMENT", 518)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    await page.goto(`${BASE_URL}/public/tournaments/${slug}/pairings`);

    await expect(page.getByTestId("chess960-badge")).toBeVisible();

    const card = page.getByTestId("chess960-position-card");
    await expect(card).toBeVisible();
    // Preset SP 518 — the classical start, deterministic for the snapshot
    await expect(card).toContainText("#518");
    await expect(card.locator("svg[role='img']")).toBeVisible();

    await expect(card).toHaveScreenshot("chess960-position-card.png");
  });

  test("kiosk pairings view renders the position banner chrome-free", async ({
    request,
    page,
  }) => {
    const driver = await arbiterDriver(request);
    const slug = uniqueSlug("c960-kiosk-ui");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withChess960("TOURNAMENT", 518)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    await page.goto(
      `${BASE_URL}/public/kiosk/${slug}?views=pairings&rotate=0&interval=5`,
    );

    await expect(page.getByTestId("public-nav")).toHaveCount(0);
    await expect(page.getByTestId("kiosk-pairings")).toBeVisible();
    await expect(page.getByTestId("chess960-position-card")).toBeVisible();
    await expect(page.getByTestId("chess960-position-card")).toContainText("#518");
  });
});

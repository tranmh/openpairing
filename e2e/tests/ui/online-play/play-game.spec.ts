/**
 * Online play (docs/plans/online-play.md), in the browser: two players (two
 * browser contexts with a portal session each) open the play page from the
 * portal's "play now" card, move by click and by pointer drag, promote
 * through the picker, and resign through the confirm dialog; the arbiter's
 * Online tab shows the board live and pauses the game from its dialog.
 * Plus axe (WCAG A/AA) on the play page and the arbiter tab at 375 / 1280 px
 * in de + en, and no horizontal overflow at 375 px.
 *
 * Run: E2E_DRIVER=ui ./e2e/run.sh --driver ui -- tests/ui/online-play/
 * No screenshot baselines: the clocks tick, so a pixel snapshot is not
 * deterministic.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { waitForAnimationsToSettle } from "../../../helpers/settle-animations";
import {
  BASE_URL,
  boardsOf,
  control,
  createOnlineTournament,
  playLine,
  portalCookie,
  startRoundOk,
  type Board,
  type OnlineTournament,
} from "../../../helpers/online-play";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function playerContext(
  browser: Browser,
  t: OnlineTournament,
  playerId: string,
  locale = "en",
  width = 1280,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width, height: 900 },
    serviceWorkers: "block",
  });
  const cookie = portalCookie(t.id, t.emails.get(playerId)!);
  const eq = cookie.indexOf("=");
  const [name, value] = [cookie.slice(0, eq), cookie.slice(eq + 1)];
  await context.addCookies([
    { name, value, url: BASE_URL },
    { name: "NEXT_LOCALE", value: locale, url: BASE_URL },
  ]);
  // The portal's first-visit tour (portal-onboarding.tsx) is a modal: mark it seen.
  await context.addInitScript((tid) => window.localStorage.setItem(`portal_seen_${tid}`, "1"), t.id);
  return { context, page: await context.newPage() };
}

const board = (page: Page) => page.getByTestId("play-board");
const square = (page: Page, sq: string) => board(page).locator(`[data-square="${sq}"]`);
const moveList = (page: Page) => page.getByRole("list", { name: "Move list" });
const status = (page: Page) => page.getByTestId("game-status");

/** A pointer drag from one square to another (mouse pointer events, in steps). */
async function drag(page: Page, from: string, to: string) {
  const a = (await square(page, from).boundingBox())!;
  const b = (await square(page, to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2 + 8, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

async function axe(page: Page, where: string) {
  await waitForAnimationsToSettle(page);
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const hits = result.violations.map((v) => ({ where, rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(hits, JSON.stringify(hits, null, 1)).toEqual([]);
}

async function noHorizontalOverflow(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${where}: horizontal overflow`).toBeLessThanOrEqual(1);
}

test.describe("Online play — in the browser", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.setTimeout(180_000);
  test.use({ actionTimeout: 20_000 });

  let t: OnlineTournament;
  let game: Board;

  test("two players play: click, drag, promotion, arbiter pause, resign", async ({ driver, page, browser }) => {
    t = await createOnlineTournament(driver, { baseMinutes: 15, incrementSeconds: 0 });
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    [game] = await boardsOf(driver, t, round);

    const white = await playerContext(browser, t, game.whiteId);
    const black = await playerContext(browser, t, game.blackId);
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: BASE_URL }]);
    try {
      // Both open the play page from the portal card.
      for (const p of [white.page, black.page]) {
        await p.goto(`/public/tournaments/${t.slug}/portal`);
        const card = p.getByTestId("portal-online-running");
        await expect(card).toBeVisible({ timeout: 60_000 });
        await card.getByRole("link", { name: "Play now" }).click();
        await expect(p).toHaveURL(new RegExp(`/play/${game.gameId}`));
        await expect(board(p)).toBeVisible({ timeout: 60_000 });
      }
      await expect(board(white.page)).toHaveAttribute("data-orientation", "WHITE");
      await expect(board(black.page)).toHaveAttribute("data-orientation", "BLACK");
      await expect(status(white.page)).toContainText("Your move");

      // White: click-to-move e2 → e4.
      await square(white.page, "e2").click();
      await square(white.page, "e4").click();
      for (const p of [white.page, black.page]) await expect(moveList(p)).toContainText("e4");
      await expect(status(black.page)).toContainText("Your move");

      // Black: drag d7 → d5.
      await drag(black.page, "d7", "d5");
      for (const p of [white.page, black.page]) await expect(moveList(p)).toContainText("d5");

      // A forced-enough line to a promotion: exd5 c6 dxc6 Nf6 cxb7 Bf5, then b7xa8=Q by the picker.
      await playLine(game.white, game.black, game.gameId, ["e4d5", "c7c6", "d5c6", "g8f6", "c6b7", "c8f5"]);
      await expect(moveList(white.page)).toContainText("Bf5");
      await square(white.page, "b7").click();
      await square(white.page, "a8").click();
      const picker = white.page.getByRole("dialog", { name: "Promote to" });
      await expect(picker).toBeVisible();
      await picker.getByRole("button", { name: "Queen" }).click();
      for (const p of [white.page, black.page]) await expect(moveList(p)).toContainText("bxa8=Q");

      // The arbiter's Online tab shows the board; its dialog pauses the game.
      await page.goto(`/tournaments/${t.id}/online`);
      await expect(page.getByTestId("online-tab")).toBeVisible({ timeout: 60_000 });
      const card = page.getByTestId(`game-card-${game.gameId}`);
      await expect(card).toBeVisible();
      await card.click();
      const dialog = page.getByTestId("game-dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByTestId("game-controls").getByRole("button", { name: /^Pause$/ }).click();
      for (const p of [white.page, black.page]) await expect(status(p)).toContainText("Paused", { timeout: 10_000 });
      await dialog.getByTestId("game-controls").getByRole("button", { name: /^Resume$/ }).click();
      await expect(status(black.page)).toContainText("Your move", { timeout: 10_000 });
      await page.keyboard.press("Escape");

      // Black resigns through the confirm dialog; both screens show the result.
      await black.page.getByRole("button", { name: "Resign" }).click();
      const confirm = black.page.getByRole("alertdialog");
      await expect(confirm).toContainText("Resign this game?");
      await confirm.getByRole("button", { name: "Resign" }).click();
      for (const p of [white.page, black.page]) await expect(status(p)).toContainText("Game over", { timeout: 10_000 });
      await expect(status(white.page)).toContainText("1-0");
      // The arbiter's card follows live.
      await expect(page.getByTestId(`game-card-${game.gameId}`).getByTestId("game-result")).toBeVisible({ timeout: 10_000 });
    } finally {
      await white.context.close();
      await black.context.close();
    }
  });

  test("axe and overflow: the play page and the arbiter tab, 375 / 1280 px, de + en", async ({ driver, page, browser }) => {
    t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    [game] = await boardsOf(driver, t, round);
    await playLine(game.white, game.black, game.gameId, ["e2e4", "e7e5"]);

    for (const locale of ["de", "en"]) {
      for (const width of [375, 1280]) {
        const where = `${locale} ${width}px`;
        const player = await playerContext(browser, t, game.whiteId, locale, width);
        try {
          await player.page.goto(`/public/tournaments/${t.slug}/play/${game.gameId}`);
          await expect(board(player.page)).toBeVisible({ timeout: 60_000 });
          await axe(player.page, `play page ${where}`);
          if (width === 375) await noHorizontalOverflow(player.page, `play page ${where}`);
        } finally {
          await player.context.close();
        }

        await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/tournaments/${t.id}/online`);
        await expect(page.getByTestId("online-tab")).toBeVisible({ timeout: 60_000 });
        await expect(page.getByTestId(`game-card-${game.gameId}`)).toBeVisible();
        await axe(page, `arbiter tab ${where}`);
        if (width === 375) await noHorizontalOverflow(page, `arbiter tab ${where}`);
        await page.getByTestId(`game-card-${game.gameId}`).click();
        await expect(page.getByTestId("game-dialog")).toBeVisible();
        await axe(page, `arbiter dialog ${where}`);
        await page.keyboard.press("Escape");
      }
    }
    // Leave the game paused-free: end it so the tournament can be cleaned up.
    await control(driver, t.id, game.gameId, { action: "abort" });
  });
});

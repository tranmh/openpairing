/**
 * "Notify me" on a public tournament page (docs/plans/web-push-notifications.md
 * §6, Journeys A and B): open the dialog, pick a player, save; the PUT carries
 * the name-less target and the button turns active with a count. Plus the
 * `?follow=` preselection and an axe check of the open dialog. The name list
 * is not in the page: it is fetched from …/push/targets on the first opening
 * only (never on page load, never twice in one visit).
 *
 * The dev server needs push configured: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
 * VAPID_SUBJECT and PUSH_EXTRA_ENDPOINT_HOSTS=push.e2e.invalid (see
 * e2e/tests/api/push/follows.spec.ts); without them the suite is skipped.
 *
 * A real `pushManager.subscribe` in headless Chromium talks to FCM and
 * usually fails offline, so `PushManager.prototype.subscribe` /
 * `getSubscription` are replaced by an init script with a fake subscription
 * on the unresolvable push.e2e.invalid host (valid-shaped P-256 keys). The
 * service worker itself is real: the hook waits for
 * `navigator.serviceWorker.ready`.
 */
import { createECDH, randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const PUSH_HOST = process.env.E2E_PUSH_ENDPOINT_HOST || "push.e2e.invalid";

test.use({ serviceWorkers: "allow", permissions: ["notifications"] });

function fakeSubscriptionJson() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint: `https://${PUSH_HOST}/sub/${randomBytes(12).toString("hex")}`,
    keys: {
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  };
}

async function stubPushManager(page: Page) {
  await page.addInitScript((json) => {
    type Fake = {
      endpoint: string;
      options: { applicationServerKey: ArrayBuffer | null; userVisibleOnly: boolean };
      toJSON: () => typeof json;
      unsubscribe: () => Promise<boolean>;
    };
    const w = window as unknown as { __fakePushSubscription?: Fake | null };
    w.__fakePushSubscription = null;
    // Headless Chromium answers `Notification.permission === "denied"` even
    // with the context's notifications grant (the Permissions API says
    // "granted"), so the page would show the "blocked" state.
    if ("Notification" in window) {
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
      Notification.requestPermission = async () => "granted";
    }
    if (!("PushManager" in window)) return;
    PushManager.prototype.getSubscription = async function () {
      return (w.__fakePushSubscription ?? null) as unknown as PushSubscription | null;
    };
    PushManager.prototype.subscribe = async function (options?: PushSubscriptionOptionsInit) {
      const key = options?.applicationServerKey;
      const fake: Fake = {
        endpoint: json.endpoint,
        options: {
          applicationServerKey: key instanceof Uint8Array ? new Uint8Array(key).buffer : null,
          userVisibleOnly: true,
        },
        toJSON: () => json,
        unsubscribe: async () => {
          w.__fakePushSubscription = null;
          return true;
        },
      };
      w.__fakePushSubscription = fake;
      return fake as unknown as PushSubscription;
    };
  }, fakeSubscriptionJson());
}

async function skipUnlessPushEnabled(request: APIRequestContext, slug: string) {
  const probe = await request.post(`/api/public/tournaments/${slug}/push/follows/query`, {
    data: { endpoint: "https://probe.invalid/x" },
  });
  test.skip(probe.status() === 404, "push is not configured on the server (VAPID_* env vars)");
}

test.describe("Notify me (public tournament)", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

  test("pick a player, save: the PUT and the active button", async ({ driver, page, request }) => {
    const slug = uniqueSlug("push-ui");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));
    await skipUnlessPushEnabled(request, slug);
    const [player] = await driver.getPlayers(tournament.id);
    // Build the worker once before the page waits for it (cold `next dev`).
    await request.get("/serwist/sw.js");

    await stubPushManager(page);
    const targetsRequests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes(`/api/public/tournaments/${slug}/push/targets`)) targetsRequests.push(r.method());
    });
    await page.goto(`/public/tournaments/${slug}`);

    const button = page.getByTestId("notify-button");
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("data-active", "false");
    // The page carries no name list and loads none before the dialog opens.
    expect(await page.content()).not.toContain(player.name);
    expect(targetsRequests).toEqual([]);
    await button.click();

    const dialog = page.getByTestId("notify-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("notify-picker")).toBeVisible({ timeout: 20_000 });
    expect(targetsRequests).toEqual(["GET"]);

    const axe = await new AxeBuilder({ page })
      .include('[data-testid="notify-dialog"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    await dialog.getByTestId("notify-search").fill(player.name);
    await dialog.getByRole("checkbox", { name: player.name, exact: true }).click();
    await expect(dialog.getByTestId("notify-chips")).toContainText(player.name);

    const putRequest = page.waitForRequest(
      (r) => r.method() === "PUT" && r.url().endsWith(`/api/public/tournaments/${slug}/push/follows`),
    );
    const putResponse = page.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url().endsWith(`/api/public/tournaments/${slug}/push/follows`),
    );
    await dialog.getByTestId("notify-save").click();
    const sent = (await putRequest).postDataJSON() as {
      subscription: { endpoint: string };
      locale: string;
      targets: unknown[];
    };
    expect(sent.targets).toEqual([{ playerId: player.id }]);
    expect(sent.subscription.endpoint).toContain(PUSH_HOST);
    expect(typeof sent.locale).toBe("string");
    expect((await putResponse).status()).toBe(200);

    await expect(dialog).toBeHidden();
    await expect(button).toHaveAttribute("data-active", "true");
    await expect(page.getByTestId("notify-count")).toHaveText("1");
    // The active state's contrast (secondary button, count badge).
    const activeAxe = await new AxeBuilder({ page })
      .include('[data-testid="notify-button"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(activeAxe.violations.map((v) => v.id)).toEqual([]);

    // Reopening shows the saved selection without loading the list again; "Stop all" unfollows.
    await button.click();
    await expect(dialog.getByTestId("notify-chips")).toContainText(player.name);
    await expect(dialog.getByTestId("notify-picker")).toBeVisible();
    expect(targetsRequests).toEqual(["GET"]);
    await dialog.getByTestId("notify-stop-all").click();
    await expect(button).toHaveAttribute("data-active", "false");
  });

  test("?follow= opens the dialog with the player ticked (375 px)", async ({ driver, page, request }) => {
    const slug = uniqueSlug("push-ui-follow");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await skipUnlessPushEnabled(request, slug);
    const players = await driver.getPlayers(tournament.id);
    const target = players[1];
    await request.get("/serwist/sw.js");

    await stubPushManager(page);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/public/tournaments/${slug}/players/${target.id}`);
    await page.getByTestId("follow-player-link").click();

    const dialog = page.getByTestId("notify-dialog");
    await expect(dialog.getByTestId("notify-picker")).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByTestId("notify-chips")).toContainText(target.name);
    await expect(dialog.getByRole("checkbox", { name: target.name, exact: true })).toBeChecked();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("RTL (ar) at 375 px: the dialog fits and passes axe", async ({ driver, page, request, context, baseURL }) => {
    const slug = uniqueSlug("push-ui-rtl");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await skipUnlessPushEnabled(request, slug);
    await request.get("/serwist/sw.js");

    await context.addCookies([{ name: "NEXT_LOCALE", value: "ar", url: baseURL ?? "http://localhost:3000" }]);
    await stubPushManager(page);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`/public/tournaments/${slug}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId("notify-button").click();
    const dialog = page.getByTestId("notify-dialog");
    await expect(dialog.getByTestId("notify-picker")).toBeVisible({ timeout: 20_000 });
    const box = await dialog.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="notify-dialog"]')
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
  });

  test("the name list fails to load: an error with retry, then the picker", async ({ driver, page, request, context }) => {
    const slug = uniqueSlug("push-ui-retry");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(3));
    await skipUnlessPushEnabled(request, slug);
    const [player] = await driver.getPlayers(tournament.id);
    await request.get("/serwist/sw.js");

    await stubPushManager(page);
    let fail = true;
    // context.route: the request passes the service worker, which page.route does not see.
    await context.route(`**/api/public/tournaments/${slug}/push/targets`, async (route) => {
      if (fail) await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
      else await route.continue();
    });
    await page.goto(`/public/tournaments/${slug}`);
    await page.getByTestId("notify-button").click();
    const dialog = page.getByTestId("notify-dialog");
    await expect(dialog.getByTestId("notify-list-error")).toBeVisible({ timeout: 20_000 });
    fail = false;
    await dialog.getByTestId("notify-list-retry").click();
    await expect(dialog.getByTestId("notify-picker")).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: player.name, exact: true })).toBeVisible();
  });
});

/**
 * Web push, real delivery (docs/plans/web-push-notifications.md): a browser
 * subscribes with its real push service through the "Notify me" dialog, the
 * server sends with its VAPID keys, and the browser shows the notifications.
 *
 * Opt-in, because it needs the internet and talks to the push services of
 * Mozilla and Google. It runs only in its own projects:
 *
 *   ./e2e/run.sh --driver push-firefox     # Mozilla autopush
 *   ./e2e/run.sh --driver push-chromium    # Google (FCM); opens a browser window
 *   xvfb-run -a ./e2e/run.sh --driver push-chromium   # the same on a virtual display
 *
 * Chromium must run with a window: Google answers 410 for the subscription
 * of a headless Chromium. Firefox runs headless.
 *
 * Needs on the dev server: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
 * (without them the routes answer 404 and the spec is skipped). The subject
 * is sent to the push service with every message. Browsers: `npx playwright
 * install firefox chromium`.
 *
 * Covered: the confirmation push, a paired round, a pairing edit ("changed"
 * replaces the notification), a tap on the notification (Chromium only, see
 * `tapNotification`), a deleted round ("withdrawn" replaces it). The stubbed
 * specs (tests/api/push, tests/ui/push) cover the dialog and the API without
 * a push service.
 */
import type { APIRequestContext, BrowserContext, Page } from "@playwright/test";
import { test as base, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { uniqueSlug } from "../../helpers/unique-id";

const DRIVER = process.env.E2E_DRIVER || "api";
/** How long a push may take from the server's send to the browser showing it. */
const DELIVERY_TIMEOUT_MS = 60_000;

/**
 * The follower's browser with a profile on disk: Chromium gives a push
 * subscription only to a persistent profile (the default test context is an
 * incognito one, where `pushManager.subscribe` fails). The project sets the
 * browser, its channel and its preferences (playwright.config.ts).
 */
const test = base.extend({
  context: async ({ playwright, browserName, launchOptions, channel, headless, baseURL }, use, testInfo) => {
    const context = await playwright[browserName].launchPersistentContext(testInfo.outputPath("profile"), {
      ...launchOptions,
      channel,
      headless,
      baseURL,
      serviceWorkers: "allow",
      permissions: ["notifications"],
    });
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },
});

type Shown = { title: string; body: string; tag: string; url: string | null };

/** The notifications the service worker is showing right now. */
function shown(page: Page): Promise<Shown[]> {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).map((n) => ({
      title: n.title,
      body: n.body,
      tag: n.tag,
      url: (n.data as { url?: string } | null)?.url ?? null,
    }));
  });
}

async function waitForNotification(page: Page, label: string, pick: (all: Shown[]) => Shown | undefined): Promise<Shown> {
  const start = Date.now();
  let last: Shown[] = [];
  while (Date.now() - start < DELIVERY_TIMEOUT_MS) {
    last = await shown(page);
    const hit = pick(last);
    if (hit) {
      test.info().annotations.push({ type: label, description: `${Date.now() - start} ms: ${hit.body}` });
      return hit;
    }
    await page.waitForTimeout(500);
  }
  throw new Error(`${label}: no notification within ${DELIVERY_TIMEOUT_MS} ms; shown: ${JSON.stringify(last)}`);
}

/**
 * A tap on the notification: the worker's own `notificationclick` handler
 * runs on the notification it is showing. No browser lets a test click the
 * operating system's notification, so the event is dispatched inside the
 * worker; Playwright reaches a service worker in Chromium only.
 */
async function tapNotification(context: BrowserContext, tag: string): Promise<void> {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(async (wanted) => {
    // The worker's global scope; this project is compiled without the webworker lib.
    const scope = self as unknown as {
      registration: ServiceWorkerRegistration;
      dispatchEvent(event: Event): boolean;
      NotificationEvent: new (type: string, init: { notification: Notification }) => Event;
    };
    const [notification] = await scope.registration.getNotifications({ tag: wanted });
    if (!notification) throw new Error(`no notification with tag ${wanted}`);
    scope.dispatchEvent(new scope.NotificationEvent("notificationclick", { notification }));
  }, tag);
}

/** What the dialog shows once it has left "checking", for a failure message. */
async function dialogState(page: Page): Promise<string> {
  const dialog = page.getByTestId("notify-dialog");
  await dialog.getByTestId("notify-picker").waitFor({ timeout: 30_000 }).catch(() => undefined);
  const permission = await page.evaluate(() => ("Notification" in window ? Notification.permission : "no Notification API"));
  return `permission: ${permission}; dialog: ${(await dialog.innerText()).replace(/\s+/g, " ").slice(0, 300)}`;
}

async function skipUnlessPushEnabled(request: APIRequestContext, slug: string) {
  const probe = await request.post(`/api/public/tournaments/${slug}/push/follows/query`, {
    data: { endpoint: "https://probe.invalid/x" },
  });
  test.skip(probe.status() === 404, "push is not configured on the server (VAPID_* env vars)");
}

test.describe("web push: real delivery", () => {
  test.skip(!DRIVER.startsWith("push-"), "opt-in: run with --driver push-firefox or --driver push-chromium");
  test.setTimeout(300_000);

  test("follow a player, then pair, edit, tap and delete the round", async ({ driver, page, context, request, browserName }) => {
    const slug = uniqueSlug("push-real");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));
    await skipUnlessPushEnabled(request, slug);
    const [player] = await driver.getPlayers(tournament.id);
    // Build the worker once before the page waits for it (cold `next dev`).
    await request.get("/serwist/sw.js");

    // Follow the player through the dialog: a real subscription.
    await page.goto(`/public/tournaments/${slug}`);
    const dialog = page.getByTestId("notify-dialog");
    // A click before hydration opens nothing: click until the dialog is there.
    await expect(async () => {
      if (!(await dialog.isVisible())) await page.getByTestId("notify-button").click();
      await expect(dialog).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    // Another state than the picker (blocked, unsupported, worker not ready) is named in the failure.
    await expect(dialog.getByTestId("notify-picker"), await dialogState(page)).toBeVisible({ timeout: 60_000 });
    await dialog.getByTestId("notify-search").fill(player.name);
    await dialog.getByRole("checkbox", { name: player.name, exact: true }).click();
    const saved = page.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url().endsWith(`/api/public/tournaments/${slug}/push/follows`),
    );
    await dialog.getByTestId("notify-save").click();
    const response = await saved;
    expect(response.status(), await response.text()).toBe(200);
    const { subscription } = response.request().postDataJSON() as { subscription: { endpoint: string } };
    test.info().annotations.push({ type: "push service", description: new URL(subscription.endpoint).host });
    await expect(page.getByTestId("notify-button")).toHaveAttribute("data-active", "true");

    // 1. The confirmation push names the player.
    const confirmation = await waitForNotification(page, "confirmation", (all) => all.find((n) => n.tag.endsWith(":follow")));
    expect(confirmation.body).toContain(player.name);

    // 2. Round 1 is paired: board, colour and opponent; the link to its pairings.
    await driver.generateRound(tournament.id);
    const paired = await waitForNotification(page, "paired", (all) => all.find((n) => n.tag.includes(":r:1:")));
    expect(paired.tag).toContain(player.id);
    expect(paired.url).toBe(`/public/tournaments/${slug}/pairings?round=1`);

    // 3. The arbiter swaps the colours of the player's game: "changed" replaces the notification.
    const game = (await driver.getPairings(tournament.id, 1)).find(
      (p) => p.whitePlayerId === player.id || p.blackPlayerId === player.id,
    );
    expect(game, "the followed player's game").toBeTruthy();
    await driver.editPairings(tournament.id, 1, {
      updates: [
        {
          pairingId: game!.id,
          whitePlayerId: game!.blackPlayerId!,
          blackPlayerId: game!.whitePlayerId,
          boardNumber: game!.boardNumber,
        },
      ],
    });
    const changed = await waitForNotification(page, "changed", (all) =>
      all.find((n) => n.tag === paired.tag && n.body !== paired.body),
    );
    expect((await shown(page)).filter((n) => n.tag === paired.tag)).toHaveLength(1);

    // 4. A tap opens the round's pairings and closes the notification.
    if (browserName === "chromium") {
      await tapNotification(context, changed.tag);
      await expect
        .poll(() => context.pages().some((p) => p.url().endsWith(`/public/tournaments/${slug}/pairings?round=1`)), {
          timeout: 30_000,
        })
        .toBe(true);
      expect((await shown(page)).filter((n) => n.tag === paired.tag)).toHaveLength(0);
    } else {
      test.info().annotations.push({ type: "tap", description: "not run: Playwright reaches a service worker in Chromium only" });
    }

    // 5. The round is deleted: "withdrawn" under the same tag.
    await driver.deleteRound(tournament.id, 1);
    const withdrawn = await waitForNotification(page, "withdrawn", (all) =>
      all.find((n) => n.tag === paired.tag && n.body !== changed.body),
    );
    expect(withdrawn.body).not.toBe(paired.body);
    expect((await shown(page)).filter((n) => n.tag === paired.tag)).toHaveLength(1);
  });
});

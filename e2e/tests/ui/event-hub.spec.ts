/**
 * E2E for the public Event hub page + sibling switcher in tournament pages
 * (public chrome AND dashboard hero — docs/plans/dashboard-event-switcher.md).
 * Run: E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts e2e/tests/ui/event-hub.spec.ts
 */
import { test as base, expect } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { UiDriver } from "../../drivers/ui-driver";
import type { TournamentDriver } from "../../drivers/tournament-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { uniqueId } from "../../helpers/unique-id";
import { promoteToArbiter } from "../../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

const test = base.extend<{ driver: TournamentDriver }>({
  driver: async ({ request }, use) => {
    const unique = uniqueId();
    const email = `${unique}@ui-test.local`;
    const driver = new ApiDriver(request, BASE_URL);
    // Self-registration creates a PLAYER (security policy); event + tournament
    // creation requires ARBITER+. Promote before logging in so the session JWT
    // carries the ARBITER role.
    await driver.registerUser(`Event UI ${unique}`, email, "Test123!");
    await promoteToArbiter(email);
    await driver.login(email, "Test123!");
    await use(driver);
  },
});

interface EventFixture {
  eventId: string;
  eventSlug: string;
  trnA: { id: string; slug: string };
  trnB: { id: string; slug: string };
}

async function setupEventWithSiblings(
  driver: TournamentDriver,
  opts: { teamB?: boolean } = {},
): Promise<EventFixture> {
  const u = uniqueId();
  const evtRes = await driver.rawRequest("POST", "/api/events", {
    name: `UI Event ${u}`,
    publicSlug: "",
    description: "",
    location: "Zürich",
    latitude: null,
    longitude: null,
    dateFrom: "",
    dateTo: "",
    organizer: "",
    website: "",
    email: "",
    heroImageUrl: "",
  });
  const event = evtRes.body as { id: string; publicSlug: string };

  const a = await driver.createTournament(
    new TournamentBuilder()
      .swiss()
      .withRounds(5)
      .withName(`UI Section A ${u}`)
      .build(),
  );
  const bBuilder = new TournamentBuilder();
  if (opts.teamB) bBuilder.swissTeam(4);
  else bBuilder.swiss();
  const b = await driver.createTournament(
    bBuilder.withRounds(5).withName(`UI Section B ${u}`).build(),
  );

  await driver.rawRequest("PUT", `/api/tournaments/${a.id}/event`, {
    eventId: event.id,
  });
  await driver.rawRequest("PUT", `/api/tournaments/${b.id}/event`, {
    eventId: event.id,
  });

  const aFull = (await driver.rawRequest("GET", `/api/tournaments/${a.id}`)
    .then((r) => r.body)) as { publicSlug: string };
  const bFull = (await driver.rawRequest("GET", `/api/tournaments/${b.id}`)
    .then((r) => r.body)) as { publicSlug: string };

  return {
    eventId: event.id,
    eventSlug: event.publicSlug,
    trnA: { id: a.id, slug: aFull.publicSlug },
    trnB: { id: b.id, slug: bFull.publicSlug },
  };
}

test.describe("Public event hub", () => {
  test("renders header + section cards + open links to tournaments", async ({
    page,
    driver,
  }) => {
    const fx = await setupEventWithSiblings(driver);

    await page.goto(`${BASE_URL}/public/events/${fx.eventSlug}`);
    await expect(page.locator("h1")).toBeVisible();
    // Two section cards
    const cards = page.locator("ul[role='list'] > li");
    await expect(cards).toHaveCount(2);
    // Click section A → land on tournament page
    await cards.first().getByRole("link").click();
    await expect(page).toHaveURL(/\/public\/tournaments\//);
  });
});

test.describe("Sibling switcher on grouped tournament", () => {
  test("switcher visible + click to sibling navigates", async ({
    page,
    driver,
  }) => {
    const fx = await setupEventWithSiblings(driver);

    await page.goto(`${BASE_URL}/public/tournaments/${fx.trnA.slug}`);
    const breadcrumb = page.locator("[data-testid='event-breadcrumb']");
    await expect(breadcrumb).toBeVisible();
    // Wait for full hydration before clicking. Without this, under parallel
    // worker load the click can land on a not-yet-hydrated Next.js <Link>
    // — the server-rendered <a> is in the DOM, but its router handler
    // hasn't attached, and the click neither fires a hard nav (preventDefault
    // shadow from React) nor a soft nav (handler missing). URL stays on A
    // and `toHaveURL` polls itself out to its 5s budget.
    await page.waitForLoadState("networkidle");

    // Use the Promise.all pattern so the wait is armed BEFORE the click,
    // not after — avoids the race where soft-nav lands in <5s but the
    // poll window opens late. The widened explicit timeout also helps if
    // the dev server is still compiling /public/tournaments under load.
    await Promise.all([
      page.waitForURL(
        new RegExp(`/public/tournaments/${fx.trnB.slug}`),
        { timeout: 15_000 },
      ),
      breadcrumb.getByRole("link", { name: /UI Section B/ }).click(),
    ]);
  });
});

test.describe("Standalone tournament — regression guard for 0..1:N", () => {
  test("standalone tournament shows no event chrome", async ({
    page,
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(5)
        .withName(`Standalone ${uniqueId()}`)
        .build(),
    );
    const full = (await driver.rawRequest("GET", `/api/tournaments/${t.id}`)
      .then((r) => r.body)) as { publicSlug: string };

    await page.goto(`${BASE_URL}/public/tournaments/${full.publicSlug}`);
    // No event breadcrumb strip
    await expect(
      page.locator("[data-testid='event-breadcrumb']"),
    ).toHaveCount(0);
  });
});

test.describe("Public sibling switcher keeps the sub-page", () => {
  test("click from /pairings lands on the sibling's /pairings", async ({
    page,
    driver,
  }) => {
    const fx = await setupEventWithSiblings(driver);

    // Reached via the id alias — the pill must still keep the sub-page.
    await page.goto(`${BASE_URL}/public/tournaments/${fx.trnA.id}/pairings`);
    const breadcrumb = page.getByTestId("event-breadcrumb");
    await expect(breadcrumb).toBeVisible();
    await expect(
      breadcrumb.getByRole("navigation"),
    ).toHaveAttribute("aria-label", /.+/);
    await expect(
      breadcrumb.getByRole("link", { name: /UI Section A/ }),
    ).toHaveAttribute("aria-current", "page");
    await page.waitForLoadState("networkidle");

    await Promise.all([
      page.waitForURL(
        new RegExp(`/public/tournaments/${fx.trnB.slug}/pairings$`),
        { timeout: 15_000 },
      ),
      breadcrumb.getByRole("link", { name: /UI Section B/ }).click(),
    ]);
  });
});

test.describe("Public sibling switcher — type-specific tabs", () => {
  test("KO /bracket → Swiss sibling falls back to its overview (no 404)", async ({
    page,
    driver,
  }) => {
    const u = uniqueId();
    const event = await createEvent(driver, `KO Event ${u}`);
    const ko = await driver.createTournament(
      new TournamentBuilder().knockout().withRounds(3).withName(`KO Cup ${u}`).build(),
    );
    await driver.rawRequest("PUT", `/api/tournaments/${ko.id}/event`, { eventId: event.id });
    const swiss = await attachTournament(driver, event.id, `Swiss Side ${u}`, "PUBLISHED");

    await page.goto(`${BASE_URL}/public/tournaments/${ko.id}/bracket`);
    const strip = page.getByTestId("event-breadcrumb");
    await expect(strip).toBeVisible();
    const swissPill = strip.getByRole("link", { name: /Swiss Side/ });
    const href = await swissPill.getAttribute("href");
    expect(href).toMatch(/^\/public\/tournaments\/[^/]+$/);
    await page.waitForLoadState("networkidle");

    await Promise.all([
      page.waitForURL((url) => url.pathname === href, { timeout: 15_000 }),
      swissPill.click(),
    ]);
    await expect(page.locator(".bg-hero h1", { hasText: /Swiss Side/ })).toBeVisible();

    // Reverse: Swiss /crosstable has no KO twin → KO overview; /pairings is kept.
    await page.goto(`${BASE_URL}/public/tournaments/${swiss.id}/crosstable`);
    const koHref = await page
      .getByTestId("event-breadcrumb")
      .getByRole("link", { name: /KO Cup/ })
      .getAttribute("href");
    expect(koHref).toMatch(/^\/public\/tournaments\/[^/]+$/);
    await page.goto(`${BASE_URL}/public/tournaments/${swiss.id}/pairings`);
    await expect(
      page.getByTestId("event-breadcrumb").getByRole("link", { name: /KO Cup/ }),
    ).toHaveAttribute("href", `${koHref}/pairings`);
  });
});

test.describe("Event strip — RTL", () => {
  test("the back chevron is mirrored in ar (not in de) and the strip does not overflow", async ({
    page,
    driver,
  }) => {
    const u = uniqueId();
    const event = await createEvent(driver, `RTL Event ${u}`);
    const first = await attachTournament(
      driver,
      event.id,
      `A rather long section name for narrow screens ${u}`,
      "PUBLISHED",
    );
    await attachTournament(driver, event.id, `Second section with a long name ${u}`, "PUBLISHED");
    await attachTournament(driver, event.id, `Third section ${u}`, "PUBLISHED");
    await page.setViewportSize({ width: 375, height: 800 });

    async function measure(locale: string) {
      await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE_URL }]);
      await page.goto(`${BASE_URL}/public/tournaments/${first.id}/pairings`);
      const strip = page.getByTestId("event-breadcrumb");
      await expect(strip).toBeVisible();
      return strip.evaluate((el) => {
        const svg = el.querySelector("[data-testid='event-breadcrumb-link'] svg");
        if (!svg) throw new Error("chevron not found");
        const cs = getComputedStyle(svg);
        // Tailwind v4 rotate-* sets the `rotate` property; accept a mirroring
        // transform matrix as well.
        const m = cs.transform.match(/^matrix\(([^,]+)/);
        const mirrored =
          cs.rotate === "180deg" || (m !== null && parseFloat(m[1]) < 0);
        const rect = el.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        return {
          dir: document.documentElement.dir,
          mirrored,
          stripOverflow: el.scrollWidth - el.clientWidth,
          outsideViewport: rect.left < -0.5 || rect.right > vw + 0.5,
        };
      });
    }

    const de = await measure("de");
    expect(de.dir).not.toBe("rtl");
    expect(de.mirrored).toBe(false);

    const ar = await measure("ar");
    expect(ar.dir).toBe("rtl");
    expect(ar.mirrored).toBe(true);
    // Pills scroll inside their own nav; the strip itself never overflows.
    expect(ar.stripOverflow).toBeLessThanOrEqual(0);
    expect(ar.outsideViewport).toBe(false);
  });
});

async function loginBrowserAsArbiter(page: import("@playwright/test").Page) {
  const unique = uniqueId();
  const email = `${unique}@ui-test.local`;
  const ui = new UiDriver(page, BASE_URL);
  await ui.registerUser(`Event Dash ${unique}`, email, "Test123!");
  await promoteToArbiter(email);
  await ui.login(email, "Test123!");
  return ui;
}

test.describe("Dashboard sibling switcher", () => {
  test("owner: strip on a grouped tournament, /pairings → sibling /pairings, /teams → overview", async ({
    page,
  }) => {
    const ui = await loginBrowserAsArbiter(page);
    const fx = await setupEventWithSiblings(ui, { teamB: true });

    await page.goto(`${BASE_URL}/tournaments/${fx.trnA.id}/pairings`);
    const strip = page.getByTestId("event-breadcrumb");
    await expect(strip).toBeVisible();
    // Event owner → event editor.
    await expect(strip.getByTestId("event-breadcrumb-link")).toHaveAttribute(
      "href",
      `/events/${fx.eventId}/edit`,
    );
    await expect(
      strip.getByRole("link", { name: /UI Section A/ }),
    ).toHaveAttribute("aria-current", "page");
    await page.waitForLoadState("networkidle");

    await Promise.all([
      page.waitForURL(new RegExp(`/tournaments/${fx.trnB.id}/pairings$`), {
        timeout: 15_000,
      }),
      strip.getByRole("link", { name: /UI Section B/ }).click(),
    ]);

    // B is a team tournament: /teams has no twin on the individual sibling
    // A, so its pill falls back to A's overview.
    await page.goto(`${BASE_URL}/tournaments/${fx.trnB.id}/teams`);
    await expect(
      page.getByTestId("event-breadcrumb").getByRole("link", { name: /UI Section A/ }),
    ).toHaveAttribute("href", `/tournaments/${fx.trnA.id}`);
  });

  test("standalone tournament shows no strip in the dashboard", async ({ page }) => {
    const ui = await loginBrowserAsArbiter(page);
    const t = await ui.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(5)
        .withName(`Standalone Dash ${uniqueId()}`)
        .build(),
    );
    await page.goto(`${BASE_URL}/tournaments/${t.id}`);
    await expect(page.locator(".bg-hero")).toBeVisible();
    await expect(page.getByTestId("event-breadcrumb")).toHaveCount(0);
  });

  test("foreign arbiter (read-only): public event link, sibling opens", async ({
    page,
    driver,
  }) => {
    // Owner (API session) builds the event; the browser is a second arbiter.
    const fx = await setupEventWithSiblings(driver);
    await loginBrowserAsArbiter(page);

    await page.goto(`${BASE_URL}/tournaments/${fx.trnA.id}/pairings`);
    const strip = page.getByTestId("event-breadcrumb");
    await expect(strip).toBeVisible();
    await expect(strip.getByTestId("event-breadcrumb-link")).toHaveAttribute(
      "href",
      `/public/events/${fx.eventSlug}`,
    );
    await page.waitForLoadState("networkidle");

    await Promise.all([
      page.waitForURL(new RegExp(`/tournaments/${fx.trnB.id}/pairings$`), {
        timeout: 15_000,
      }),
      strip.getByRole("link", { name: /UI Section B/ }).click(),
    ]);
    await expect(page.locator("h1", { hasText: /UI Section B/ })).toBeVisible();
  });
});

async function createEvent(driver: TournamentDriver, name: string) {
  const res = await driver.rawRequest("POST", "/api/events", {
    name,
    publicSlug: "",
    description: "",
    location: "",
    latitude: null,
    longitude: null,
    dateFrom: "",
    dateTo: "",
    organizer: "",
    website: "",
    email: "",
    heroImageUrl: "",
  });
  return res.body as { id: string; publicSlug: string };
}

async function attachTournament(
  driver: TournamentDriver,
  eventId: string,
  name: string,
  visibility: "DRAFT" | "PUBLISHED",
) {
  const t = await driver.createTournament({
    ...new TournamentBuilder().swiss().withRounds(5).withName(name).build(),
    visibility,
  });
  await driver.rawRequest("PUT", `/api/tournaments/${t.id}/event`, { eventId });
  return t;
}

test.describe("DRAFT tournaments stay off the public event surfaces", () => {
  test("hub, public API and public strip hide the DRAFT section; the owner's dashboard strip keeps it", async ({
    page,
  }) => {
    const ui = await loginBrowserAsArbiter(page);
    const u = uniqueId();
    const event = await createEvent(ui, `Draft Event ${u}`);
    const pub = await attachTournament(ui, event.id, `Visible Section ${u}`, "PUBLISHED");
    await attachTournament(ui, event.id, `Other Visible ${u}`, "PUBLISHED");
    await attachTournament(ui, event.id, `Draft Section ${u}`, "DRAFT");

    // Dashboard (owner): unchanged — the DRAFT section is still a pill.
    await page.goto(`${BASE_URL}/tournaments/${pub.id}`);
    await expect(
      page.getByTestId("event-breadcrumb").getByRole("link", { name: /Draft Section/ }),
    ).toHaveCount(1);

    // Public hub: two cards, no DRAFT name anywhere on the page.
    await page.goto(`${BASE_URL}/public/events/${event.publicSlug}`);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("ul[role='list'] > li")).toHaveCount(2);
    await expect(page.getByText(/Draft Section/)).toHaveCount(0);

    // Public JSON (also behind the MCP get_public_event tool).
    const api = await ui.rawRequest("GET", `/api/public/events/${event.publicSlug}`);
    const names = (api.body as { tournaments: { name: string }[] }).tournaments.map(
      (t) => t.name,
    );
    expect(names).toHaveLength(2);
    expect(names.some((n) => n.includes("Draft Section"))).toBe(false);

    // Public strip on a published sibling.
    await page.goto(`${BASE_URL}/public/tournaments/${pub.id}`);
    const strip = page.getByTestId("event-breadcrumb");
    await expect(strip.getByRole("link", { name: /Other Visible/ })).toHaveCount(1);
    await expect(strip.getByRole("link", { name: /Draft Section/ })).toHaveCount(0);
  });

  test("an all-DRAFT event renders its hub without leaking section names", async ({
    driver,
    page,
  }) => {
    const u = uniqueId();
    const event = await createEvent(driver, `All Draft Event ${u}`);
    await attachTournament(driver, event.id, `Hidden Draft A ${u}`, "DRAFT");
    await attachTournament(driver, event.id, `Hidden Draft B ${u}`, "DRAFT");

    const res = await page.goto(`${BASE_URL}/public/events/${event.publicSlug}`);
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toContainText(`All Draft Event ${u}`);
    await expect(page.locator("ul[role='list'] > li")).toHaveCount(0);
    await expect(page.getByText(/Hidden Draft/)).toHaveCount(0);
  });
});

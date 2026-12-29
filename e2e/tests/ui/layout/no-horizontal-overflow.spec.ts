/**
 * The site header (`src/components/nav/navbar.tsx`) and the pages that share
 * it: no horizontal page scroll, and the header stays on ONE line.
 *
 * Regression 1: from the md breakpoint up the header rendered every nav link
 * inline (9 public links, 11 for admins) next to the language switcher and
 * the login button / user menu. That row does not fit a tablet (the public
 * pages rendered 1117 px wide in DE at a 768 px viewport) nor, for admins, a
 * 1280 px desktop (1598 px in DE). The overflowing user-menu trigger painted
 * past the header's dark band onto the cream page background — the
 * "contrast 1.02" axe finding on /admin/jobs and /admin/system.
 *
 * Regression 2: the inline row then wrapped onto 2-3 lines well above
 * 1280 px for the roles with many links, so on 1366 / 1440 px laptops the
 * sticky header was ~100 px tall on every dashboard page and in-page anchors
 * such as /help#mcp landed underneath it.
 *
 * The header matrix resizes one loaded page through every width instead of
 * reloading: the inline-row / hamburger switch is pure CSS, so a resize must
 * be enough. The user name is 30 characters, the longest the trigger shows
 * before it truncates.
 *
 * `scrollWidth <= clientWidth` on the document element names the cell, and
 * the message carries the element whose right edge sticks out furthest.
 */
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page, PlaywrightWorkerArgs } from "@playwright/test";
import { test, expect } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { ApiDriver } from "../../../drivers/api-driver";
import { UiDriver } from "../../../drivers/ui-driver";
import { UiPortalDriver } from "../../../drivers/ui-portal-driver";
import {
  createUserDirectly,
  deleteJobRunDirect,
  insertJobRunDirect,
  promoteToArbiter,
} from "../../../helpers/db-admin";
import { uniqueEmail, uniqueId, uniqueSlug } from "../../../helpers/unique-id";
import { locales } from "../../../../src/i18n/config";
import {
  inlineNavMinWidth,
  type InlineNavTier,
} from "../../../../src/components/nav/inline-nav";

const BASE = process.env.BASE_URL || "http://localhost:3000";
const PASSWORD = "Test123!";
const PAGE_WIDTHS = [375, 768, 1280] as const;
const PAGE_LOCALES = ["de", "en"] as const;

/** Every width the header must stay on one line at (L2: 641 / 700 / 768). */
const HEADER_WIDTHS = [375, 641, 700, 768, 1024, 1280, 1366, 1440, 1536, 1920] as const;
/**
 * DE + EN (hand-authored) plus the locales with the widest single-line
 * header once the secondary links sit under "More" (measured, see
 * src/components/nav/inline-nav.ts: hy and el for the public, ARBITER and
 * ADMIN rows, ja and el for the PLAYER and signed-in public rows), the RTL
 * locale and tr (MT stutter once made "Help" ~2000 px wide).
 */
const HEADER_LOCALES = ["de", "en", "hy", "el", "ja", "ar", "tr"] as const;
const HEADER_ROLES = ["anonymous", "PLAYER", "ARBITER", "ADMIN", "SUPER_ADMIN"] as const;
/** Laptop widths: every tier shows the inline row (hamburger only for the outliers below). */
const INLINE_FROM_DEFAULT = 1280;
/** Tablet and narrower: always the hamburger. */
const HAMBURGER_UP_TO = 1024;
/**
 * The one measured outlier: the Armenian manager / admin dashboard row
 * (long "Events" / "Rating lists" labels) has its own thresholds
 * (INLINE_NAV_LOCALE_MIN_WIDTH): admin keeps the hamburger at 1280 px;
 * manager is inline at 1280 px only without a classic scrollbar. Either
 * way both are inline from 1366 px, which is what the fixed widths assert;
 * the exact switch is checked by assertHeaderAtThreshold.
 */
const INLINE_FROM: Record<string, number> = {
  "ARBITER /tournaments [hy]": 1366,
  "ADMIN /tournaments [hy]": 1366,
  "SUPER_ADMIN /tournaments [hy]": 1366,
};
/** 30 characters: the trigger truncates the name at 10rem, so this is the widest case. */
const LONG_NAME = "Maximilian Alexander Schneider";
/** A single-line header measures 53-56 px; a wrapped one is >= 64 px. */
const SINGLE_LINE_MAX_HEIGHT = 60;

test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");

type Overflow = { scrollWidth: number; clientWidth: number; offender: string };

/**
 * Page width vs viewport width, plus the element whose right edge reaches
 * furthest past the viewport (ignoring content inside its own horizontal
 * scroller, e.g. a table wrapper or a tab strip, which does not widen the
 * page).
 */
async function measureOverflow(page: Page): Promise<Overflow> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const viewport = root.clientWidth;
    const clipsX = (el: Element) => getComputedStyle(el).overflowX !== "visible";
    let offender = "";
    let furthest = viewport + 0.5;
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.right <= furthest) continue;
      let clipped = false;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (clipsX(a)) {
          clipped = true;
          break;
        }
      }
      if (clipped) continue;
      furthest = rect.right;
      const cls = (el.getAttribute("class") ?? "").trim().split(/\s+/).slice(0, 4).join(".");
      const text = (el.textContent ?? "").trim().slice(0, 40);
      offender = `<${el.tagName.toLowerCase()}${cls ? ` class="${cls}"` : ""}> right=${Math.round(rect.right)} "${text}"`;
    }
    return { scrollWidth: root.scrollWidth, clientWidth: viewport, offender };
  });
}

/** Navigate and wait for the rendered header and the web fonts, not for the network. */
async function open(page: Page, path: string): Promise<void> {
  const response = await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(response?.ok(), `${path} must load`).toBe(true);
  await expect(page.locator("header.bg-top")).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Visit `path` at every width; one soft assertion per cell. */
async function assertNoOverflow(
  page: Page,
  path: string,
  locale: string,
  widths: readonly number[] = PAGE_WIDTHS,
): Promise<void> {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, path);
    const m = await measureOverflow(page);
    expect
      .soft(
        m.scrollWidth,
        `${path} @ ${width}px [${locale}] scrolls horizontally: page ${m.scrollWidth}px > viewport ${m.clientWidth}px; widest: ${m.offender}`,
      )
      .toBeLessThanOrEqual(m.clientWidth);
  }
}

async function setLocale(page: Page, locale: string): Promise<void> {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: BASE }]);
}

async function seedTournaments(
  playwright: PlaywrightWorkerArgs["playwright"],
): Promise<{ slug: string; teamSlug: string; teamId: string }> {
  const ctx = await playwright.request.newContext();
  const api = new ApiDriver(ctx, BASE);
  const email = `overflow-${uniqueId()}@e2e-test.local`;
  await api.registerUser("Overflow Arbiter", email, PASSWORD);
  await promoteToArbiter(email);
  await api.login(email, PASSWORD);
  const slug = uniqueSlug("overflow");
  await api.createTournament(
    new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withRegistration(true).build(),
  );
  const teamSlug = uniqueSlug("overflow-team");
  const team = await api.createTournament(
    new TournamentBuilder()
      .swissTeam(4)
      .withRounds(5)
      .withPublicSlug(teamSlug)
      .withRegistration(true)
      .withTeamRegistration(true)
      .build(),
  );
  await ctx.dispose();
  return { slug, teamSlug, teamId: team.id };
}

/** Create a user with the 30-character name and sign the browser in. */
async function signInAs(
  page: Page,
  role: "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN",
): Promise<void> {
  const email = `header-${role.toLowerCase()}-${uniqueId()}@test.local`;
  await createUserDirectly({ email, name: LONG_NAME, password: PASSWORD, role });
  await new UiDriver(page, BASE).login(email, PASSWORD);
}

type HeaderState = {
  height: number;
  navVisible: boolean;
  burgerVisible: boolean;
  /** Every visible header item intersects one horizontal band. */
  oneRow: boolean;
  /** Inline <nav> taller than one link: its links wrapped. */
  navWrapped: boolean;
  headerOverflow: number;
};

async function headerState(page: Page): Promise<HeaderState> {
  return page.evaluate(() => {
    const header = document.querySelector("header.bg-top") as HTMLElement;
    const nav = header.querySelector(":scope > nav") as HTMLElement | null;
    const burger = header.querySelector('[data-slot="sheet-trigger"]') as HTMLElement | null;
    const items = Array.from(header.children).filter(
      (c) => !c.classList.contains("spacer") && c.checkVisibility(),
    );
    const rects = items.map((c) => c.getBoundingClientRect());
    const oneRow =
      Math.max(...rects.map((r) => r.top)) < Math.min(...rects.map((r) => r.bottom));
    const navVisible = !!nav && nav.checkVisibility();
    let navWrapped = false;
    if (navVisible && nav) {
      // Inline links plus the "More" trigger.
      const links = Array.from(nav.querySelectorAll(":scope > a, :scope > button")).map((a) =>
        a.getBoundingClientRect(),
      );
      const top = Math.min(...links.map((r) => r.top));
      navWrapped = links.some((r) => r.top - top > r.height / 2);
    }
    return {
      height: header.getBoundingClientRect().height,
      navVisible,
      burgerVisible: !!burger && burger.checkVisibility(),
      oneRow,
      navWrapped,
      headerOverflow: header.scrollWidth - header.clientWidth,
    };
  });
}

/** Horizontal padding of `header.bg-top` (2 x 32 px) above the 640 px breakpoint. */
const HEADER_PADDING_X = 64;

/** The header tier a matrix cell renders (mirrors inlineNavTier in inline-nav.ts). */
function headerTier(role: (typeof HEADER_ROLES)[number], path: string): InlineNavTier {
  if (path !== "/tournaments") return role === "anonymous" ? "public" : "publicSignedIn";
  if (role === "PLAYER") return "dashboardPlayer";
  if (role === "ARBITER") return "dashboardManager";
  return "dashboardAdmin";
}

/** Width of a classic vertical scrollbar on this page (0 with overlay scrollbars). */
async function scrollbarWidth(page: Page): Promise<number> {
  return page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);
}

/** Resize, then wait two frames: layout and container queries settle after the resize. */
async function resize(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
}

/**
 * The tightest inline widths: the row is narrowest right at the tier's
 * threshold (content box = threshold, viewport = threshold + 64 px padding
 * + a classic scrollbar if any). Exactly there the inline row must fit on
 * one line; one pixel below, the hamburger takes over. The fixed matrix
 * jumps from 1024 to 1280 and never visits these widths (e.g. 1144 for the
 * 1080 tiers, 1234 for admin).
 */
async function assertHeaderAtThreshold(page: Page, label: string, tier: InlineNavTier, locale: string): Promise<void> {
  const threshold = inlineNavMinWidth(tier, locale);
  const sb = await scrollbarWidth(page);
  const at = threshold + HEADER_PADDING_X + sb;
  for (const [width, inline] of [
    [at, true],
    [at - 1, false],
  ] as const) {
    await resize(page, width);
    const cell = `${label} @ ${width}px (${tier} threshold ${threshold}${inline ? "" : " - 1"}, scrollbar ${sb})`;
    const h = await headerState(page);
    expect.soft(h.navVisible, `${cell}: inline nav ${inline ? "visible" : "hidden"}`).toBe(inline);
    expect.soft(h.burgerVisible, `${cell}: hamburger ${inline ? "hidden" : "visible"}`).toBe(!inline);
    expect.soft(h.navWrapped, `${cell}: the inline nav links wrap onto a second line`).toBe(false);
    expect.soft(h.oneRow, `${cell}: header items do not share one row`).toBe(true);
    expect.soft(h.height, `${cell}: header is ${Math.round(h.height)} px tall (single line <= ${SINGLE_LINE_MAX_HEIGHT})`).toBeLessThanOrEqual(SINGLE_LINE_MAX_HEIGHT);
    expect.soft(h.headerOverflow, `${cell}: header content overflows the header`).toBeLessThanOrEqual(0);
    const m = await measureOverflow(page);
    expect
      .soft(m.scrollWidth, `${cell} scrolls horizontally: page ${m.scrollWidth}px > viewport ${m.clientWidth}px; widest: ${m.offender}`)
      .toBeLessThanOrEqual(m.clientWidth);
  }
}

/** Resize the loaded page through every header width; soft assertions per cell. */
async function assertHeaderOneLine(page: Page, label: string, inlineFrom: number): Promise<void> {
  for (const width of HEADER_WIDTHS) {
    await resize(page, width);
    const cell = `${label} @ ${width}px`;
    const h = await headerState(page);
    expect.soft(h.navVisible !== h.burgerVisible, `${cell}: exactly one of inline nav (${h.navVisible}) / hamburger (${h.burgerVisible}) visible`).toBe(true);
    expect.soft(h.navWrapped, `${cell}: the inline nav links wrap onto a second line`).toBe(false);
    expect.soft(h.oneRow, `${cell}: header items do not share one row`).toBe(true);
    expect.soft(h.height, `${cell}: header is ${Math.round(h.height)} px tall (single line <= ${SINGLE_LINE_MAX_HEIGHT})`).toBeLessThanOrEqual(SINGLE_LINE_MAX_HEIGHT);
    expect.soft(h.headerOverflow, `${cell}: header content overflows the header`).toBeLessThanOrEqual(0);
    if (width >= inlineFrom) {
      // Secondary links sit under "More", so laptops get the inline row.
      expect.soft(h.navVisible, `${cell}: a ${width} px screen must show the inline nav`).toBe(true);
      expect.soft(h.burgerVisible, `${cell}: the hamburger must be hidden at ${width} px`).toBe(false);
    } else if (width <= HAMBURGER_UP_TO) {
      expect.soft(h.burgerVisible, `${cell}: a ${width} px screen must show the hamburger`).toBe(true);
    }
    const m = await measureOverflow(page);
    expect
      .soft(m.scrollWidth, `${cell} scrolls horizontally: page ${m.scrollWidth}px > viewport ${m.clientWidth}px; widest: ${m.offender}`)
      .toBeLessThanOrEqual(m.clientWidth);
  }
}

test.describe("no horizontal overflow — public pages (anonymous)", () => {
  for (const locale of PAGE_LOCALES) {
    test(`registration, claim, portal and sibling public pages [${locale}]`, async ({
      page,
      playwright,
    }) => {
      test.setTimeout(180_000);
      const { slug, teamSlug, teamId } = await seedTournaments(playwright);
      await setLocale(page, locale);

      for (const path of [
        "/public/profile/claim",
        `/public/tournaments/${slug}/register`,
        `/public/tournaments/${slug}/portal`,
        `/public/tournaments/${slug}`,
        "/public/tournaments",
        "/login",
        "/",
      ]) {
        await assertNoOverflow(page, path, locale);
      }

      // Team-captain registration: the signed portal cookie skips the
      // magic-link gate so the team roster form itself renders.
      await new UiPortalDriver(page, BASE).authenticateAsPlayer(
        teamSlug,
        uniqueEmail(`overflow-${locale}`),
        teamId,
      );
      await assertNoOverflow(page, `/public/tournaments/${teamSlug}/register`, locale);
    });
  }
});

test.describe("no horizontal overflow — /help in every locale", () => {
  // Regression: the per-locale help content (src/app/help/content.<locale>.ts)
  // is machine-translated and carried MT residue such as a 140-character
  // "&QQQQ…" run in the Azerbaijani section titles, an unbreakable word that
  // made /help ~2,950 px wide at 375 px. Every locale, phone and laptop.
  for (const locale of locales) {
    test(`/help [${locale}] fits 375 and 1280 px`, async ({ page }) => {
      test.setTimeout(90_000);
      await setLocale(page, locale);
      await assertNoOverflow(page, "/help", locale, [375, 1280]);
    });
  }
});

test.describe("no horizontal overflow — dashboard and admin pages (SUPER_ADMIN)", () => {
  for (const locale of PAGE_LOCALES) {
    test(`admin, tournaments and account pages [${locale}]`, async ({ page }) => {
      test.setTimeout(180_000);
      // SUPER_ADMIN sees the longest nav (every dashboard link + admin).
      await signInAs(page, "SUPER_ADMIN");
      await setLocale(page, locale);

      for (const path of [
        "/tournaments",
        "/admin/jobs",
        "/admin/system",
        "/admin/users",
        "/account/tokens",
      ]) {
        await assertNoOverflow(page, path, locale);
      }
    });
  }
});

test.describe("no horizontal overflow — /admin/system last-runs row", () => {
  // Regression: each "last runs" row was a non-wrapping flex line of a
  // 10rem kind label, the status pill, the start time and the trigger. A
  // failed manual run ("Fehlgeschlagen" … "(Manuell)") made the page ~403 px
  // wide at 375 px in DE. The status of the newest run decides the row, so
  // the cell inserts one dated now instead of depending on earlier runs.
  test("a failed manual DB backup row fits 375 px [de, en]", async ({ page }) => {
    test.setTimeout(120_000);
    const runId = await insertJobRunDirect({
      kind: "DB_BACKUP",
      output: "",
      status: "FAILED",
      trigger: "MANUAL",
      startedAt: new Date(),
    });
    try {
      await signInAs(page, "SUPER_ADMIN");
      for (const locale of PAGE_LOCALES) {
        await setLocale(page, locale);
        await page.setViewportSize({ width: 375, height: 900 });
        await open(page, "/admin/system");
        await expect(page.getByText(/^(Fehlgeschlagen|Failed)$/).first()).toBeVisible();
        const m = await measureOverflow(page);
        expect
          .soft(
            m.scrollWidth,
            `/admin/system @ 375px [${locale}] scrolls horizontally: page ${m.scrollWidth}px > viewport ${m.clientWidth}px; widest: ${m.offender}`,
          )
          .toBeLessThanOrEqual(m.clientWidth);
      }
    } finally {
      await deleteJobRunDirect(runId);
    }
  });
});

test.describe("site header stays on one line", () => {
  for (const role of HEADER_ROLES) {
    test(`${role}: one line, no overflow, inline nav xor hamburger at every width`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      // Signed-in users see two headers: the dashboard one (role-dependent
      // links) and the public one (public links + mode toggle + user menu).
      const paths = role === "anonymous" ? ["/help"] : ["/tournaments", "/help"];
      if (role !== "anonymous") await signInAs(page, role);
      for (const locale of HEADER_LOCALES) {
        await setLocale(page, locale);
        for (const path of paths) {
          await page.setViewportSize({ width: 1280, height: 900 });
          await open(page, path);
          const label = `${role} ${path} [${locale}]`;
          await assertHeaderOneLine(page, label, INLINE_FROM[label] ?? INLINE_FROM_DEFAULT);
          await assertHeaderAtThreshold(page, label, headerTier(role, path), locale);
        }
      }
    });
  }
});

test.describe("in-page anchors clear the sticky header", () => {
  for (const role of ["anonymous", "SUPER_ADMIN"] as const) {
    test(`${role}: /help#mcp lands below the header`, async ({ page }) => {
      if (role !== "anonymous") await signInAs(page, role);
      await setLocale(page, "de");
      for (const width of [375, 1280, 1366, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        // Load without the fragment, then follow it in the loaded page: a
        // native fragment navigation, independent of when hydration and the
        // initial-load hash scroll happen.
        await open(page, "/help");
        await page.evaluate(() => {
          location.hash = "mcp";
        });
        const target = page.locator("#mcp");
        // Wait until the browser has scrolled the target to the top area.
        await expect
          .poll(() => target.evaluate((el) => el.getBoundingClientRect().top), {
            message: `/help#mcp @ ${width}px: the anchor must scroll into view`,
          })
          .toBeLessThan(200);
        const { top, headerBottom } = await target.evaluate((el) => ({
          top: el.getBoundingClientRect().top,
          headerBottom: document.querySelector("header.bg-top")!.getBoundingClientRect().bottom,
        }));
        expect
          .soft(top, `/help#mcp @ ${width}px [${role}]: target top ${Math.round(top)} is hidden under the header (bottom ${Math.round(headerBottom)})`)
          .toBeGreaterThanOrEqual(headerBottom - 1);
      }
    });
  }
});

type NavEntry = { href: string; label: string };

/**
 * The Next.js dev-tools badge sits top-left over the hamburger on the dev
 * server (dev chrome, not app UI; see the helper stylesheet).
 */
async function hideDevOverlay(page: Page): Promise<void> {
  await page.addStyleTag({ path: join(__dirname, "../../../helpers/screenshot-hide-dev-overlay.css") });
}

/** Href + visible label of every link in `selector`, in document order. */
async function navEntries(page: Page, selector: string): Promise<NavEntry[]> {
  return page.locator(selector).evaluateAll((links) =>
    links
      .filter((a) => (a as HTMLElement).checkVisibility())
      .map((a) => ({
        href: new URL((a as HTMLAnchorElement).href).pathname,
        label: (a.textContent ?? "").trim(),
      })),
  );
}

/** Open the header's "More" menu (retrying a click lost before hydration). */
async function openMoreMenu(page: Page, name: RegExp): Promise<void> {
  const trigger = page.locator("header.bg-top > nav").getByRole("button", { name });
  await expect(async () => {
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
    await expect(page.getByRole("menu")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

const MORE_NAME = /^(Mehr|More|المزيد)$/;

test.describe("hamburger reaches everything the inline row shows", () => {
  // Wide screens show the work links inline and the rest under "More";
  // tablets and phones only have the hamburger, so its sheet must carry
  // exactly the union of both.
  for (const role of HEADER_ROLES) {
    test(`${role}: the 1024 px hamburger sheet equals the 1920 px inline row + "More" menu`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      if (role !== "anonymous") await signInAs(page, role);
      await setLocale(page, "de");
      // Dashboard header (role links) and public header.
      const paths = role === "anonymous" ? ["/help"] : ["/tournaments", "/help"];
      for (const path of paths) {
        await page.setViewportSize({ width: 1920, height: 900 });
        await open(page, path);
        const inline = await navEntries(page, "header.bg-top > nav > a");
        expect(inline.length, `${role} ${path} @ 1920px: inline nav links`).toBeGreaterThan(0);
        await openMoreMenu(page, MORE_NAME);
        const more = await navEntries(page, '[role="menu"] a[role="menuitem"]');
        expect(more.length, `${role} ${path} @ 1920px: "More" menu links`).toBeGreaterThan(0);
        await page.keyboard.press("Escape");
        const wide = [...inline, ...more];

        const cell = `${role} ${path} @ 1024px`;
        await page.setViewportSize({ width: 1024, height: 900 });
        await open(page, path);
        await hideDevOverlay(page);
        const header = page.locator("header.bg-top");
        await expect(header.locator(":scope > nav"), `${cell}: inline nav hidden`).toBeHidden();
        // Reachable without the sheet: language select and user menu.
        await expect(header.getByRole("combobox", { name: "Language" }), `${cell}: language select`).toBeVisible();
        if (role !== "anonymous") {
          await expect(
            header.getByRole("button", { name: new RegExp(LONG_NAME) }),
            `${cell}: user menu trigger`,
          ).toBeVisible();
        }

        const sheet = page.locator('[data-slot="sheet-content"]');
        // A click before hydration is lost (a freshly compiled page): retry.
        await expect(async () => {
          await header.locator('[data-slot="sheet-trigger"]').click();
          await expect(sheet).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        const inSheet = await navEntries(page, '[data-slot="sheet-content"] nav a[href]');
        const key = (e: NavEntry) => `${e.href} ${e.label}`;
        // Besides the nav links the sheet only carries the login link.
        const sheetLinks = inSheet.filter((e) => e.href !== "/login");
        expect(sheetLinks.map(key).sort(), `${cell}: sheet links = inline + "More" links`).toEqual(
          wide.map(key).sort(),
        );
        await expect(sheet.getByRole("combobox", { name: "Language" }), `${cell}: language select in the sheet`).toBeVisible();

        // Navigable: every link answers for this session without bouncing
        // to the login page.
        for (const { href } of wide) {
          const res = await page.request.get(href);
          expect.soft(res.ok(), `${cell}: ${href} answers ${res.status()}`).toBe(true);
          expect.soft(new URL(res.url()).pathname, `${cell}: ${href} redirects to login`).not.toBe("/login");
        }

        // And the sheet itself navigates: follow its last link.
        const last = wide[wide.length - 1];
        await sheet.locator(`nav a[href="${last.href}"]`).click();
        await expect(page, `${cell}: sheet link ${last.href} navigates`).toHaveURL(
          new RegExp(`${last.href.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(\\?|#|$)`),
        );
        await expect(sheet).toBeHidden();
      }
    });
  }
});

/** The player-analytics family: secondary everywhere. */
const ANALYTICS = [
  "/public/players/talent-index",
  "/public/players/percentile-map",
  "/public/players/perf-gap",
  "/public/players/milestones",
];
/** Dashboard header: directory, analytics and help under "More". */
const DASHBOARD_MORE = ["/public/players", "/public/players/rankings", ...ANALYTICS, "/help"];
const OFFLINE_PROFILE = process.env.E2E_PROFILE === "offline";
/**
 * Dashboard header of a manager (ARBITER and up): the team-league club
 * directory first (`leagueClubs`, managerOnly + hostedOnly in nav-links.ts;
 * the offline profile's header leaves it out).
 */
const MANAGER_DASHBOARD_MORE = OFFLINE_PROFILE ? DASHBOARD_MORE : ["/league/clubs", ...DASHBOARD_MORE];
/** The admin tier: in the offline profile also "Offline & Sync" last (`withOfflineNavLink`). */
const ADMIN_DASHBOARD_MORE = OFFLINE_PROFILE ? [...DASHBOARD_MORE, "/sync"] : MANAGER_DASHBOARD_MORE;
/** Public header: analytics and site stats under "More". */
const PUBLIC_MORE = [...ANALYTICS, "/public/stats"];

/** Zero WCAG 2 A/AA violations in the header and, when open, the menu popup. */
async function expectAxeClean(page: Page, label: string): Promise<void> {
  let builder = new AxeBuilder({ page }).include("header.bg-top").withTags(["wcag2a", "wcag2aa"]);
  if (await page.getByRole("menu").isVisible()) builder = builder.include('[role="menu"]');
  const axe = await builder.analyze();
  if (axe.violations.length > 0) {
    console.error(`Axe violations on ${label}:`, JSON.stringify(axe.violations, null, 2));
  }
  expect.soft(axe.violations.map((v) => v.id), `${label}: axe WCAG 2 A/AA violations`).toEqual([]);
}

test.describe('"More" menu in the site header', () => {
  const CELLS: Record<(typeof HEADER_ROLES)[number], Array<{ path: string; more: string[] }>> = {
    anonymous: [{ path: "/help", more: PUBLIC_MORE }],
    PLAYER: [
      { path: "/tournaments", more: DASHBOARD_MORE },
      { path: "/help", more: PUBLIC_MORE },
    ],
    ARBITER: [{ path: "/tournaments", more: MANAGER_DASHBOARD_MORE }],
    ADMIN: [{ path: "/tournaments", more: ADMIN_DASHBOARD_MORE }],
    SUPER_ADMIN: [{ path: "/tournaments", more: ADMIN_DASHBOARD_MORE }],
  };

  for (const role of HEADER_ROLES) {
    test(`${role}: opens by click and keyboard, lists exactly the secondary links, navigates, axe clean`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      if (role !== "anonymous") await signInAs(page, role);
      await setLocale(page, "de");
      await page.setViewportSize({ width: 1280, height: 900 });

      for (const { path, more } of CELLS[role]) {
        const cell = `${role} ${path} @ 1280px`;
        await open(page, path);
        const trigger = page.locator("header.bg-top > nav").getByRole("button", { name: "Mehr" });
        await expect(trigger, `${cell}: "More" trigger in the inline row`).toBeVisible();
        await expect(trigger).toHaveAttribute("aria-expanded", "false");
        await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
        await expectAxeClean(page, `${cell} (menu closed)`);

        // Click: opens; items are real links, exactly the role's "more" set.
        await openMoreMenu(page, /^Mehr$/);
        const menu = page.getByRole("menu");
        await expect(trigger).toHaveAttribute("aria-expanded", "true");
        const items = menu.getByRole("menuitem");
        const hrefs = await items.evaluateAll((els) =>
          els.map((el) => (el.tagName === "A" ? new URL((el as HTMLAnchorElement).href).pathname : `<${el.tagName}>`)),
        );
        expect(hrefs, `${cell}: "More" items`).toEqual(more);
        // No link is shown twice (inline and under "More").
        const inline = await navEntries(page, "header.bg-top > nav > a");
        expect(inline.filter((i) => more.includes(i.href)), `${cell}: inline links duplicated under "More"`).toEqual([]);
        await expectAxeClean(page, `${cell} (menu open)`);

        // Escape closes and returns focus to the trigger.
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveAttribute("aria-expanded", "false");

        // Keyboard: Enter opens with an item focused, arrows move, Escape closes.
        await trigger.focus();
        await page.keyboard.press("Enter");
        await expect(menu).toBeVisible();
        await expect(items.first()).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(items.nth(1)).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(trigger).toBeFocused();
        // Space opens too.
        await page.keyboard.press(" ");
        await expect(menu).toBeVisible();
        // Enter on the focused item follows the link.
        await expect(items.first()).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page, `${cell}: Enter on the first item navigates`).toHaveURL(
          new RegExp(`${more[0].replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(\\?|#|$)`),
        );
        await expect(menu).toBeHidden();

        // Click on an item navigates too.
        await open(page, path);
        await openMoreMenu(page, /^Mehr$/);
        const target = more[more.length - 1];
        await page.getByRole("menu").locator(`a[href="${target}"]`).click();
        await expect(page, `${cell}: clicking ${target} navigates`).toHaveURL(
          new RegExp(`${target.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(\\?|#|$)`),
        );
      }
    });
  }

  for (const role of ["anonymous", "PLAYER"] as const) {
    test(`${role}: on a page inside "More" the trigger is active and the item has aria-current`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      if (role !== "anonymous") await signInAs(page, role);
      await setLocale(page, "de");
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, "/public/stats");
      const nav = page.locator("header.bg-top > nav");
      const trigger = nav.getByRole("button", { name: "Mehr" });
      await expect(trigger).toBeVisible();
      // Same active styling as an inline link (`.on`: white text).
      await expect(trigger).toHaveClass(/(^|\s)on(\s|$)/);
      const [triggerColor, idleLinkColor] = await Promise.all([
        trigger.evaluate((el) => getComputedStyle(el).color),
        nav.locator(':scope > a[href="/public/clubs"]').evaluate((el) => getComputedStyle(el).color),
      ]);
      expect(triggerColor).toBe("rgb(255, 255, 255)");
      expect(idleLinkColor).not.toBe(triggerColor);
      for (const a of await nav.locator(":scope > a").all()) {
        await expect(a, "no inline link is active on /public/stats").not.toHaveClass(/(^|\s)on(\s|$)/);
      }
      await openMoreMenu(page, /^Mehr$/);
      const menu = page.getByRole("menu");
      await expect(menu.locator('a[href="/public/stats"]')).toHaveAttribute("aria-current", "page");
      await expect(menu.locator('a[aria-current="page"]')).toHaveCount(1);
      await expectAxeClean(page, `${role} /public/stats (menu open, active item)`);

      // Elsewhere the trigger is idle.
      await open(page, "/public/clubs");
      await expect(nav.getByRole("button", { name: "Mehr" })).not.toHaveClass(/(^|\s)on(\s|$)/);
    });
  }

  // Regression: matching was prefix-based per entry, so on
  // /public/players/milestones the inline "Players" link (/public/players)
  // AND the "More" trigger (holding the milestones item) were both `.on`,
  // and on /public/players/rankings both inline "Players" and "Rankings".
  // The most specific link wins, across inline, "More" and the sheet.
  for (const { path, active } of [
    { path: "/public/players/milestones", active: "/public/players/milestones" },
    { path: "/public/players/talent-index", active: "/public/players/talent-index" },
    { path: "/public/players/rankings", active: "/public/players/rankings" },
  ]) {
    test(`anonymous: exactly one header entry is active on ${path} (inline row, "More", sheet)`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await setLocale(page, "de");
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, path);
      const nav = page.locator("header.bg-top > nav");
      const ON = /(^|\s)on(\s|$)/;
      const onEntries = await nav
        .locator(":scope > a, :scope > button")
        .evaluateAll((els) =>
          els
            .filter((el) => el.classList.contains("on"))
            .map((el) => (el.tagName === "A" ? new URL((el as HTMLAnchorElement).href).pathname : "<More>")),
        );
      const inMore = PUBLIC_MORE.includes(active);
      expect(onEntries, `${path} @ 1280px: active header entries`).toEqual([inMore ? "<More>" : active]);
      // aria-current: the active inline link, or the item inside "More".
      const currentInline = nav.locator(':scope > a[aria-current="page"]');
      if (inMore) {
        await expect(currentInline, `${path}: no inline link has aria-current`).toHaveCount(0);
        await openMoreMenu(page, /^Mehr$/);
        const menu = page.getByRole("menu");
        await expect(menu.locator('a[aria-current="page"]')).toHaveCount(1);
        await expect(menu.locator(`a[href="${active}"]`)).toHaveAttribute("aria-current", "page");
        await page.keyboard.press("Escape");
      } else {
        await expect(currentInline, `${path}: one inline link has aria-current`).toHaveCount(1);
        await expect(nav.locator(`:scope > a[href="${active}"]`)).toHaveAttribute("aria-current", "page");
        await expect(nav.getByRole("button", { name: "Mehr" })).not.toHaveClass(ON);
      }

      // The hamburger sheet: one highlighted, aria-current link.
      await page.setViewportSize({ width: 375, height: 900 });
      await open(page, path);
      await hideDevOverlay(page);
      const sheet = page.locator('[data-slot="sheet-content"]');
      await expect(async () => {
        await page.locator('header.bg-top [data-slot="sheet-trigger"]').click();
        await expect(sheet).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      const current = await sheet
        .locator('nav a[aria-current="page"]')
        .evaluateAll((els) => els.map((el) => new URL((el as HTMLAnchorElement).href).pathname));
      expect(current, `${path} @ 375px: sheet links with aria-current`).toEqual([active]);
      // Highlight (bg-accent) only on that link.
      const highlighted = await sheet.locator("nav a[href]").evaluateAll((els) =>
        els
          .filter((el) => el.classList.contains("bg-accent") && el.classList.contains("font-medium"))
          .map((el) => new URL((el as HTMLAnchorElement).href).pathname),
      );
      expect(highlighted, `${path} @ 375px: highlighted sheet links`).toEqual([active]);
    });
  }

  test("RTL (ar): the menu opens inside the viewport and is keyboard operable", async ({ page }) => {
    test.setTimeout(90_000);
    await setLocale(page, "ar");
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/help");
    expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
    await openMoreMenu(page, /^المزيد$/);
    const menu = page.getByRole("menu");
    const box = await menu.boundingBox();
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    expect(box, "menu box").not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
    const hrefs = await menu
      .getByRole("menuitem")
      .evaluateAll((els) => els.map((el) => new URL((el as HTMLAnchorElement).href).pathname));
    expect(hrefs).toEqual(PUBLIC_MORE);
    await expectAxeClean(page, "anonymous /help [ar] (menu open)");
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(page.locator("header.bg-top > nav").getByRole("button", { name: "المزيد" })).toBeFocused();
  });
});

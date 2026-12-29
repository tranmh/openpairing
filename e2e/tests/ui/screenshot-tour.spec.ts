/**
 * Screenshot tour — captures full-page screenshots of every meaningful URL
 * in the app for design review.
 *
 * Run with:
 *   E2E_DRIVER=ui npx playwright test --config e2e/playwright.config.ts \
 *     e2e/tests/ui/screenshot-tour.spec.ts
 *
 * Output: ./screenshots/<viewport>__<locale>__<role>__<slug>.png
 *
 * Seed expectations: `npm run seed` has been run. Credentials used:
 *   - seed-admin@test.com / admin123  (ADMIN, owns every test-* tournament)
 *   - seed-arbiter@test.com / admin123 (ARBITER, for arbiter-specific surfaces)
 */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import * as path from "node:path";
import * as fs from "node:fs";

// ─── Tunables ───────────────────────────────────────────────────────────

const VIEWPORTS = [
  { name: "375", width: 375, height: 812 }, // mobile
  { name: "768", width: 768, height: 1024 }, // tablet
  { name: "1280", width: 1280, height: 900 }, // desktop
] as const;

const LOCALES = ["de", "en"] as const;

const OUTPUT_DIR = path.join(process.cwd(), "screenshots");

// Per-test budget — each spec runs through dozens of pages.
const TEST_TIMEOUT_MS = 25 * 60 * 1000;

// Seeded tournament data — keep in sync with prisma/seed.ts.
const SLUGS = {
  swissInProgress: "demo-swiss-in-progress",
  swissCompleted: "demo-swiss-completed",
  swissLarge: "demo-swiss-large",
  swissPublished: "demo-swiss-published",
  swissJourney: "demo-journey-showcase",
  wamCompleted: "demo-wam-completed",
  wamInProgress: "demo-wam-in-progress-21",
  koCompleted: "demo-ko-completed",
  koInProgress: "demo-ko-in-progress-24",
  koDoubleElim: "demo-ko-double-elim-25",
  rrInProgress: "demo-rr-in-progress-10",
  rrCompleted: "demo-rr-blitz-completed-12",
  teamSwiss: "demo-team-swiss-in-progress-14",
  teamSwissCompleted: "demo-team-swiss-completed-15",
  teamRR: "demo-team-rr-in-progress-18",
  teamKO: "demo-team-ko-in-progress-27",
  showcaseLive: "demo-showcase-live-r3of7-29",
  showcaseOpen: "demo-showcase-open-124p-30",
  selfReg: "demo-swiss-self-registration-22",
  withRegistrations: "demo-swiss-with-registrations-6",
  emptySetup: "demo-swiss-setup-empty-1",
  setupWithPlayers: "demo-swiss-setup-with-players-2",
  forbiddenPairs: "demo-swiss-forbidden-pairs-7",
  zurichOpenA: "demo-z-rich-open-group-a-55",
} as const;

// Event publicSlug seeded in prisma/seed.ts
const EVENT_SLUG = "demo-zuerich-open-2026";

// Public player + arbiter slugs
const PLAYER_SLUG = "fide-12345001";
const ARBITER_SLUG = "seed-arbiter";

// ─── Page tables ────────────────────────────────────────────────────────

interface PageTarget {
  /** Filename slug (no extension). */
  slug: string;
  /** URL path (with query string if needed). */
  url: string;
  /** Optional: extra wait after load (ms) for animations/skeletons. */
  settleMs?: number;
}

const ANON_PAGES: PageTarget[] = [
  { slug: "01-landing", url: "/" },
  { slug: "02-login", url: "/login" },
  { slug: "03-register", url: "/register" },
  { slug: "04-forgot-password", url: "/forgot-password" },
  { slug: "05-help", url: "/help" },
  { slug: "06-impressum", url: "/impressum" },
  { slug: "07-datenschutz", url: "/datenschutz" },
  { slug: "08-archive", url: "/archive" },
  { slug: "09-profile-claim", url: "/public/profile/claim" },

  // Public tournament views — Swiss (in progress)
  { slug: "10-pub-swiss-overview", url: `/public/tournaments/${SLUGS.swissInProgress}` },
  { slug: "11-pub-swiss-pairings", url: `/public/tournaments/${SLUGS.swissInProgress}/pairings` },
  { slug: "12-pub-swiss-players", url: `/public/tournaments/${SLUGS.swissInProgress}/players` },
  { slug: "13-pub-swiss-crosstable", url: `/public/tournaments/${SLUGS.swissInProgress}/crosstable` },
  { slug: "14-pub-swiss-activity", url: `/public/tournaments/${SLUGS.swissInProgress}/activity` },

  // Completed Swiss — final-state design
  { slug: "15-pub-swiss-completed-overview", url: `/public/tournaments/${SLUGS.swissCompleted}` },
  { slug: "16-pub-swiss-completed-crosstable", url: `/public/tournaments/${SLUGS.swissCompleted}/crosstable` },
  { slug: "17-pub-swiss-completed-players", url: `/public/tournaments/${SLUGS.swissCompleted}/players` },

  // Large tournament — table density / overflow stress test
  { slug: "18-pub-swiss-large-overview", url: `/public/tournaments/${SLUGS.swissLarge}` },
  { slug: "19-pub-swiss-large-crosstable", url: `/public/tournaments/${SLUGS.swissLarge}/crosstable` },
  { slug: "20-pub-swiss-large-players", url: `/public/tournaments/${SLUGS.swissLarge}/players` },

  // Journey bundle — rich tournament info (rules, schedule, prizes, entry fee, consents)
  { slug: "21-pub-journey-overview", url: `/public/tournaments/${SLUGS.swissJourney}` },

  // WAM (parallel groups)
  { slug: "22-pub-wam-overview", url: `/public/tournaments/${SLUGS.wamCompleted}` },
  { slug: "23-pub-wam-pairings", url: `/public/tournaments/${SLUGS.wamCompleted}/pairings` },
  { slug: "24-pub-wam-players", url: `/public/tournaments/${SLUGS.wamCompleted}/players` },

  // Knockout (single elim)
  { slug: "25-pub-ko-overview", url: `/public/tournaments/${SLUGS.koCompleted}` },
  { slug: "26-pub-ko-pairings", url: `/public/tournaments/${SLUGS.koCompleted}/pairings` },

  // Knockout (double elim, in progress)
  { slug: "27-pub-ko-double-elim-overview", url: `/public/tournaments/${SLUGS.koDoubleElim}` },
  { slug: "28-pub-ko-double-elim-pairings", url: `/public/tournaments/${SLUGS.koDoubleElim}/pairings` },

  // Round-robin
  { slug: "29-pub-rr-overview", url: `/public/tournaments/${SLUGS.rrCompleted}` },
  { slug: "30-pub-rr-crosstable", url: `/public/tournaments/${SLUGS.rrCompleted}/crosstable` },
  { slug: "31-pub-rr-players", url: `/public/tournaments/${SLUGS.rrCompleted}/players` },

  // Team tournaments
  { slug: "32-pub-team-swiss-overview", url: `/public/tournaments/${SLUGS.teamSwiss}` },
  { slug: "33-pub-team-swiss-pairings", url: `/public/tournaments/${SLUGS.teamSwiss}/pairings` },
  { slug: "34-pub-team-swiss-players", url: `/public/tournaments/${SLUGS.teamSwiss}/players` },
  { slug: "35-pub-team-rr-overview", url: `/public/tournaments/${SLUGS.teamRR}` },
  { slug: "36-pub-team-rr-pairings", url: `/public/tournaments/${SLUGS.teamRR}/pairings` },
  { slug: "37-pub-team-ko-overview", url: `/public/tournaments/${SLUGS.teamKO}` },
  { slug: "38-pub-team-ko-pairings", url: `/public/tournaments/${SLUGS.teamKO}/pairings` },

  // Registration form (open)
  { slug: "39-pub-register-form", url: `/public/tournaments/${SLUGS.selfReg}/register` },
  { slug: "40-pub-zurich-register", url: `/public/tournaments/${SLUGS.zurichOpenA}/register` },

  // Public people / event surfaces
  { slug: "41-pub-arbiter-profile", url: `/public/arbiters/${ARBITER_SLUG}` },
  { slug: "42-pub-event-hub", url: `/public/events/${EVENT_SLUG}` },
  { slug: "43-pub-player-profile", url: `/public/players/${PLAYER_SLUG}` },

  // Kiosk surfaces — disable rotation, screenshot each view in isolation
  {
    slug: "50-kiosk-default",
    url: `/public/kiosk/${SLUGS.swissInProgress}?rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "51-kiosk-standings",
    url: `/public/kiosk/${SLUGS.swissInProgress}?views=standings&rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "52-kiosk-pairings",
    url: `/public/kiosk/${SLUGS.swissInProgress}?views=pairings&rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "53-kiosk-latest",
    url: `/public/kiosk/${SLUGS.swissInProgress}?views=latest&rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "54-kiosk-crosstable",
    url: `/public/kiosk/${SLUGS.swissInProgress}?views=crosstable&rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "55-kiosk-ko-bracket",
    url: `/public/kiosk/${SLUGS.koCompleted}?views=ko-bracket&rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "56-kiosk-team-standings",
    url: `/public/kiosk/${SLUGS.teamSwiss}?views=team-standings&rotate=false`,
    settleMs: 1500,
  },
  {
    slug: "57-kiosk-setup",
    url: `/public/kiosk/${SLUGS.swissInProgress}/setup`,
  },
];

const ADMIN_PAGES: PageTarget[] = [
  // Personal dashboards
  { slug: "60-me", url: "/me" },
  { slug: "61-account", url: "/account" },
  { slug: "62-account-profile", url: "/account/profile" },

  // Tournament list + new
  { slug: "63-tournaments-list", url: "/tournaments" },
  { slug: "64-tournaments-new", url: "/tournaments/new" },

  // Events
  { slug: "65-events-list", url: "/events" },
  { slug: "66-events-new", url: "/events/new" },

  // Rating lists
  { slug: "67-rating-lists", url: "/rating-lists" },

  // Admin panel
  { slug: "68-admin-jobs", url: "/admin/jobs" },
  { slug: "69-admin-users", url: "/admin/users" },

  // Tournament management — Swiss in progress (the workhorse)
  { slug: "70-arb-swiss-overview", url: tournamentPath("overview") },
  { slug: "71-arb-swiss-edit", url: tournamentPath("edit") },
  { slug: "72-arb-swiss-players", url: tournamentPath("players") },
  { slug: "73-arb-swiss-pairings", url: tournamentPath("pairings") },
  { slug: "74-arb-swiss-standings", url: tournamentPath("standings") },
  { slug: "75-arb-swiss-results", url: tournamentPath("results") },
  { slug: "76-arb-swiss-activity", url: tournamentPath("activity") },
  { slug: "77-arb-swiss-check-in", url: tournamentPath("check-in") },
  { slug: "78-arb-swiss-reports", url: tournamentPath("reports") },
  { slug: "79-arb-swiss-backups", url: tournamentPath("backups") },
  { slug: "80-arb-swiss-disputes", url: tournamentPath("disputes") },
  { slug: "81-arb-swiss-registrations", url: tournamentPath("registrations") },

  // Completed swiss — final-state arbiter views
  { slug: "82-arb-swiss-completed-overview", url: tournamentPath("overview", SLUGS.swissCompleted) },
  { slug: "83-arb-swiss-completed-standings", url: tournamentPath("standings", SLUGS.swissCompleted) },
  { slug: "84-arb-swiss-completed-reports", url: tournamentPath("reports", SLUGS.swissCompleted) },

  // SETUP-state tournament — empty / new-tournament UI
  { slug: "85-arb-empty-setup-overview", url: tournamentPath("overview", SLUGS.emptySetup) },
  { slug: "86-arb-setup-players", url: tournamentPath("players", SLUGS.setupWithPlayers) },

  // Self-registration tournament — registrations tab populated
  { slug: "87-arb-selfreg-registrations", url: tournamentPath("registrations", SLUGS.selfReg) },

  // WAM management
  { slug: "88-arb-wam-overview", url: tournamentPath("overview", SLUGS.wamInProgress) },
  { slug: "89-arb-wam-pairings", url: tournamentPath("pairings", SLUGS.wamInProgress) },
  { slug: "90-arb-wam-standings", url: tournamentPath("standings", SLUGS.wamInProgress) },

  // Knockout management
  { slug: "91-arb-ko-overview", url: tournamentPath("overview", SLUGS.koInProgress) },
  { slug: "92-arb-ko-pairings", url: tournamentPath("pairings", SLUGS.koInProgress) },
  { slug: "93-arb-ko-double-elim-pairings", url: tournamentPath("pairings", SLUGS.koDoubleElim) },

  // Round robin management
  { slug: "94-arb-rr-overview", url: tournamentPath("overview", SLUGS.rrInProgress) },
  { slug: "95-arb-rr-pairings", url: tournamentPath("pairings", SLUGS.rrInProgress) },

  // Team management
  { slug: "96-arb-team-swiss-overview", url: tournamentPath("overview", SLUGS.teamSwiss) },
  { slug: "97-arb-team-swiss-pairings", url: tournamentPath("pairings", SLUGS.teamSwiss) },
  { slug: "98-arb-team-swiss-teams", url: tournamentPath("teams", SLUGS.teamSwiss) },
  { slug: "99-arb-team-swiss-standings", url: tournamentPath("standings", SLUGS.teamSwiss) },
  { slug: "100-arb-team-rr-overview", url: tournamentPath("overview", SLUGS.teamRR) },
  { slug: "101-arb-team-rr-teams", url: tournamentPath("teams", SLUGS.teamRR) },
  { slug: "102-arb-team-ko-overview", url: tournamentPath("overview", SLUGS.teamKO) },

  // Journey-bundle tournament — rules / schedule / prizes / entry fee surfaces
  { slug: "103-arb-journey-overview", url: tournamentPath("overview", SLUGS.swissJourney) },
  { slug: "104-arb-journey-edit", url: tournamentPath("edit", SLUGS.swissJourney) },
];

function tournamentPath(
  tab: string,
  slug: string = SLUGS.swissInProgress,
): string {
  // The arbiter-dashboard URL takes the tournament _id_, not the slug.
  // We resolve slug→id once per worker and cache; see resolveTournamentId().
  // Placeholder url is rewritten by visit() at runtime.
  return `__TOURNAMENT_BY_SLUG__:${slug}/${tab === "overview" ? "" : tab}`;
}

// ─── Helpers ────────────────────────────────────────────────────────────

async function ensureOutDir(): Promise<void> {
  await fs.promises.mkdir(OUTPUT_DIR, { recursive: true });
}

async function setLocale(
  context: BrowserContext,
  locale: (typeof LOCALES)[number],
): Promise<void> {
  const url = new URL(process.env.BASE_URL || "http://localhost:3000");
  await context.addCookies([
    {
      name: "NEXT_LOCALE",
      value: locale,
      domain: url.hostname,
      path: "/",
      expires: Math.floor(Date.now() / 1000) + 60 * 60,
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    },
  ]);
}

async function loginAs(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  // Page is a React client component. Wait for hydration before clicking,
  // otherwise the tab-switch click is ignored and the magic-link form stays
  // mounted (input#password never appears).
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  // Default tab is magic-link. Click the password tab; it's labelled
  // "Passwort" (DE) or "Password" (EN). Retry the click if hydration hasn't
  // landed yet, until #password actually mounts.
  for (let i = 0; i < 10; i++) {
    const passwordInput = page.locator("input#password");
    if (await passwordInput.isVisible().catch(() => false)) break;
    await page
      .getByRole("button", { name: /^(Passwort|Password)$/ })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await page.waitForTimeout(300);
  }
  await page.locator("input#password").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator("input#email").fill(email);
  await page.locator("input#password").fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), {
      timeout: 45_000,
    }),
    page.locator('form button[type="submit"]').click(),
  ]);
}

// The slug→id map is a generated artifact (gitignored) produced from the
// seeded DB by scripts/inspect-seed.ts, which global-setup runs for the ui
// driver. Read it lazily and tolerate its absence: a missing/empty map must
// never throw at collection time (that would abort the entire ui run) — it
// just means slug-based targets resolve to null and get marked skipped.
function loadSlugIdMap(): Record<string, string> {
  const mapPath = path.join(process.cwd(), "e2e", "fixtures", "slug-id-map.json");
  try {
    return JSON.parse(fs.readFileSync(mapPath, "utf8"));
  } catch {
    console.warn(
      `[screenshot-tour] ${mapPath} not found — run \`npm run seed\` then ` +
        `\`npx tsx scripts/inspect-seed.ts\`. Tournament-by-slug targets will be skipped.`,
    );
    return {};
  }
}

const slugIdMap: Record<string, string> = loadSlugIdMap();

function expandTournamentPath(url: string): string | null {
  const m = url.match(/^__TOURNAMENT_BY_SLUG__:([^/]+)\/(.*)$/);
  if (!m) return url;
  const slug = m[1];
  const tail = m[2];
  const id = slugIdMap[slug];
  if (!id) return null;
  return tail ? `/tournaments/${id}/${tail}` : `/tournaments/${id}`;
}

async function captureOne(
  page: Page,
  viewportName: string,
  locale: string,
  role: string,
  target: PageTarget,
): Promise<{ ok: boolean; note: string }> {
  let url = target.url;
  if (url.startsWith("__TOURNAMENT_BY_SLUG__:")) {
    const resolved = expandTournamentPath(url);
    if (!resolved) {
      return { ok: false, note: "tournament-not-found" };
    }
    url = resolved;
  }

  const filename = `${viewportName}__${locale}__${role}__${target.slug}.png`;
  const fullPath = path.join(OUTPUT_DIR, filename);

  try {
    const resp = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    if (resp && resp.status() >= 400) {
      return { ok: false, note: `http-${resp.status()}` };
    }
    try {
      await page.waitForLoadState("networkidle", { timeout: 8_000 });
    } catch {
      // Continue even if network never settles — long-poll endpoints will block this.
    }
    if (target.settleMs) await page.waitForTimeout(target.settleMs);
    await page.screenshot({ path: fullPath, fullPage: true });
    return { ok: true, note: "" };
  } catch (err) {
    return { ok: false, note: (err as Error).message.slice(0, 120) };
  }
}

// ─── The actual tests ───────────────────────────────────────────────────

test.beforeAll(async () => {
  await ensureOutDir();
});

for (const viewport of VIEWPORTS) {
  for (const locale of LOCALES) {
    test.describe(`${viewport.name}px · ${locale}`, () => {
      test.describe.configure({ mode: "serial" });

      test(`anonymous tour`, async ({ browser }) => {
        test.setTimeout(TEST_TIMEOUT_MS);
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
        });
        await setLocale(context, locale);
        const page = await context.newPage();
        const results: { slug: string; ok: boolean; note: string }[] = [];

        for (const target of ANON_PAGES) {
          const r = await captureOne(
            page,
            viewport.name,
            locale,
            "anon",
            target,
          );
          results.push({ slug: target.slug, ...r });
        }

        await context.close();

        const failed = results.filter((r) => !r.ok);
        const failedSummary = failed
          .map((r) => `  ${r.slug}: ${r.note}`)
          .join("\n");
        console.log(
          `[anon ${viewport.name}/${locale}] ok=${results.length - failed.length}/${results.length}` +
            (failed.length ? `\n${failedSummary}` : ""),
        );
        // Don't fail the spec on individual page errors — we still capture
        // what loaded; just surface a soft expectation so reports show it.
        expect(failed.length, "pages failed to capture").toBeLessThan(
          ANON_PAGES.length,
        );
      });

      test(`admin tour`, async ({ browser }) => {
        test.setTimeout(TEST_TIMEOUT_MS);
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
        });
        await setLocale(context, locale);
        const page = await context.newPage();

        await loginAs(page, "seed-admin@test.com", "admin123");

        const results: { slug: string; ok: boolean; note: string }[] = [];
        for (const target of ADMIN_PAGES) {
          const r = await captureOne(
            page,
            viewport.name,
            locale,
            "admin",
            target,
          );
          results.push({ slug: target.slug, ...r });
        }

        await context.close();

        const failed = results.filter((r) => !r.ok);
        const failedSummary = failed
          .map((r) => `  ${r.slug}: ${r.note}`)
          .join("\n");
        console.log(
          `[admin ${viewport.name}/${locale}] ok=${results.length - failed.length}/${results.length}` +
            (failed.length ? `\n${failedSummary}` : ""),
        );
        expect(failed.length, "pages failed to capture").toBeLessThan(
          ADMIN_PAGES.length,
        );
      });
    });
  }
}

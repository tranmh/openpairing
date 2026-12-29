import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";

/**
 * The site header and its pieces, rendered: which layouts mount the Navbar,
 * what the Navbar shows per session, how every nav menu picks its one active
 * entry, the user menu, the mobile sheet and the language switcher tones.
 *
 * No DOM is available, so the components render with `renderToStaticMarkup`.
 * The Base UI sheet and dropdown only render their content when open; their
 * wrappers are replaced by pass-through stand-ins that render the content
 * inline (and mark where it sits), so the links inside are part of the markup.
 * Layouts and pages are called as functions and their returned element tree
 * is searched for the Navbar element, without rendering the rest of the page.
 */

const session: { value: unknown } = { value: null };
const pathname: { value: string } = { value: "/" };

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.value) }));
vi.mock("@/app/(dashboard)/actions/sign-out", () => ({ signOutAction: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
// Key-echo translator like src/test/setup-intl.ts, plus `t.has` (TournamentNav).
vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => {
    const t = (key: string) => (namespace ? `${namespace}.${key}` : key);
    t.has = () => false;
    return t;
  },
  useLocale: () => "en",
  NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => children,
}));
// Marks client-side links, so a plain <a> would be told apart.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) =>
    React.createElement("a", { href, "data-next-link": "", ...rest }, children),
}));
vi.mock("@/components/ui/sheet", () => {
  const pass = (marker: string) => {
    const Pass = ({ children }: { children?: React.ReactNode }) =>
      React.createElement("div", { [marker]: "" }, children);
    return Pass;
  };
  return {
    Sheet: pass("data-sheet"),
    SheetTrigger: ({ render, children }: { render: React.ReactElement; children?: React.ReactNode }) =>
      React.cloneElement(render, { "data-sheet-trigger": "" } as object, children),
    SheetContent: pass("data-sheet-content"),
    SheetHeader: pass("data-sheet-header"),
    SheetTitle: pass("data-sheet-title"),
  };
});
vi.mock("@/components/ui/dropdown-menu", () => {
  const pass = ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children);
  return {
    DropdownMenu: pass,
    DropdownMenuGroup: pass,
    DropdownMenuLabel: pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuContent: ({ children }: { children?: React.ReactNode }) =>
      React.createElement("div", { "data-menu-content": "" }, children),
    DropdownMenuTrigger: ({
      render,
      className,
      children,
    }: {
      render?: React.ReactElement;
      className?: string;
      children?: React.ReactNode;
    }) =>
      render
        ? React.cloneElement(render, { "data-menu-trigger": "" } as object, children)
        : React.createElement("button", { className, "data-menu-trigger": "" }, children),
    DropdownMenuItem: ({
      render,
      className,
      children,
    }: {
      render?: React.ReactElement;
      className?: string;
      children?: React.ReactNode;
    }) =>
      render
        ? React.cloneElement(render, { className } as object, children)
        : React.createElement("div", { className }, children),
  };
});
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn(async () => null) },
    tournamentImage: { findFirst: vi.fn(async () => null) },
  },
}));

import { Navbar } from "../navbar";
import { ActiveLink } from "../active-link";
import { MobileNav } from "../mobile-nav";
import { MoreMenu } from "../more-menu";
import { TournamentNav } from "../tournament-nav";
import { UserMenu } from "../user-menu";
import { roleLabelKey } from "../role-config";
import { dashboardLinks, getDashboardLinks, publicLinks, type NavLink } from "../nav-links";
import { inlineNavClasses, inlineNavTier } from "../inline-nav";
import { LanguageSwitcher } from "@/components/language-switcher";
import { TournamentHero } from "@/components/tournament/tournament-hero";

/** Every element of a returned (not rendered) element tree. */
function elements(node: React.ReactNode, out: React.ReactElement[] = []): React.ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) elements(child, out);
  } else if (React.isValidElement(node)) {
    out.push(node);
    elements((node.props as { children?: React.ReactNode }).children, out);
  }
  return out;
}

/** Variants of the Navbar elements in `tree` (Navbar from the current module registry). */
async function navbarsIn(tree: React.ReactNode | Promise<React.ReactNode>): Promise<string[]> {
  const { Navbar: CurrentNavbar } = await import("../navbar");
  return elements(await tree)
    .filter((el) => el.type === CurrentNavbar)
    .map((el) => (el.props as { variant: string }).variant);
}

async function renderNavbar(variant: "dashboard" | "public"): Promise<string> {
  return renderToStaticMarkup(await Navbar({ variant }));
}

function user(role: string, name = "Anna Schmidt") {
  return { user: { name, role } };
}

/** The inline header row: `<nav class="hidden …">` … `</nav>`. */
function inlineRow(html: string): string {
  const start = html.indexOf('<nav class="hidden');
  expect(start, "the inline nav row renders").toBeGreaterThan(-1);
  return html.slice(start, html.indexOf("</nav>", start));
}

/** The opening tag of the element carrying `marker`. */
function tagWith(html: string, marker: string): string {
  const at = html.indexOf(marker);
  expect(at, `${marker} renders`).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
}

/** hrefs of the links marked aria-current="page". */
function currentHrefs(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => tag.includes('aria-current="page"'))
    .map((tag) => tag.match(/href="([^"]*)"/)![1]);
}

type ActiveLinkProps = React.ComponentProps<typeof ActiveLink>;

/** An ActiveLink with the text "x". */
function activeLink(props: Omit<ActiveLinkProps, "children">): React.ReactElement {
  return React.createElement(ActiveLink, props as ActiveLinkProps, "x");
}

function link(labelKey: string, href: string, group: NavLink["group"] = "primary"): NavLink {
  return { labelKey, href, group };
}

beforeEach(() => {
  session.value = null;
  pathname.value = "/";
});

describe("navbar integration", () => {
  describe("layout wiring", () => {
    it("dashboard layout renders Navbar with variant dashboard", async () => {
      const { default: DashboardLayout } = await import("@/app/(dashboard)/layout");
      expect(await navbarsIn(DashboardLayout({ children: null }))).toEqual(["dashboard"]);
    });

    it("public layout renders Navbar with variant public", async () => {
      const { default: PublicLayout } = await import("@/app/public/layout");
      expect(await navbarsIn(PublicLayout({ children: null }))).toEqual(["public"]);
    });

    it("landing page renders Navbar with variant public", async () => {
      vi.doMock("@/lib/db", () => ({
        db: {
          tournament: {
            findMany: vi.fn(async () => []),
            count: vi.fn(async () => 0),
            groupBy: vi.fn(async () => []),
          },
        },
      }));
      vi.doMock("@/lib/landing/loaders", () => ({
        loadLandingStats: vi.fn(async () => ({ totalTournaments: 0 })),
        loadLandingActivity: vi.fn(async () => []),
        loadLandingLeaderboards: vi.fn(async () => ({})),
        loadLandingHighlights: vi.fn(async () => []),
        loadLiveStandings: vi.fn(async () => []),
        loadTournamentTimeseries: vi.fn(async () => []),
      }));
      vi.resetModules();
      const { default: HomePage } = await import("@/app/page");
      expect(await navbarsIn(HomePage({ searchParams: Promise.resolve({}) }))).toEqual(["public"]);
      vi.doUnmock("@/lib/db");
      vi.doUnmock("@/lib/landing/loaders");
      vi.resetModules();
    });

    it("help layout renders Navbar with variant public", async () => {
      const { default: HelpLayout } = await import("@/app/help/layout");
      expect(await navbarsIn(HelpLayout({ children: null }))).toEqual(["public"]);
    });

    it("root layout renders no LanguageSwitcher of its own (the Navbar carries it)", async () => {
      vi.doMock("next/font/google", () => ({
        Geist: () => ({ variable: "font-geist-sans" }),
        Geist_Mono: () => ({ variable: "font-geist-mono" }),
      }));
      vi.resetModules();
      const { default: RootLayout } = await import("@/app/layout");
      const { LanguageSwitcher: FreshSwitcher } = await import("@/components/language-switcher");
      const tree = await RootLayout({ children: React.createElement("p", { id: "page" }) });
      const all = elements(tree);
      // The tree was walked (the page itself is in it) and holds no switcher.
      expect(all.some((el) => (el.props as { id?: string }).id === "page")).toBe(true);
      expect(all.filter((el) => el.type === FreshSwitcher)).toEqual([]);
      vi.doUnmock("next/font/google");
      vi.resetModules();
    });

    it("tournament detail surface renders TournamentNav (via TournamentHero)", async () => {
      // After the Board Grid redesign, TournamentNav (the tab strip) no longer
      // sits in the shared layout — it's composed into TournamentHero so each
      // page renders breadcrumb → title → tabs in the Board Grid order.
      const tree = await TournamentHero({
        id: "t1",
        name: "Example Open",
        type: "SWISS",
        status: "ACTIVE" as never,
        canAccessConfig: true,
        readOnly: false,
      });
      const navs = elements(tree).filter((el) => el.type === TournamentNav);
      expect(navs).toHaveLength(1);
      expect((navs[0].props as { tournamentId: string }).tournamentId).toBe("t1");
    });
  });

  describe("navbar component structure", () => {
    it("is hidden in print (print:hidden on the header)", async () => {
      expect(tagWith(await renderNavbar("public"), "<header")).toMatch(/class="[^"]*\bprint:hidden\b/);
    });

    it("reads the session with auth(): login link when signed out, user menu when signed in", async () => {
      const { auth } = await import("@/lib/auth");
      session.value = null;
      const anon = await renderNavbar("public");
      expect(anon).toContain('href="/login"');
      expect(anon).toContain(">nav.login<");
      expect(anon).not.toContain("nav.userMenu");

      session.value = user("ARBITER");
      const signedIn = await renderNavbar("public");
      expect(vi.mocked(auth)).toHaveBeenCalled();
      expect(signedIn).toContain('aria-label="nav.userMenu"');
      expect(signedIn).not.toContain(">nav.login<");
    });

    it("renders MobileNav for responsive hamburger menu", async () => {
      const html = await renderNavbar("public");
      expect(html).toContain("data-sheet-trigger");
      expect(html).toContain('<span class="sr-only">nav.openMenu</span>');
    });

    it("renders UserMenu for authenticated users", async () => {
      session.value = user("ARBITER");
      const html = await renderNavbar("dashboard");
      expect(tagWith(html, 'aria-label="nav.userMenu"')).toContain("data-menu-trigger");
      expect(html).toContain(">nav.signOut<");
    });

    it("renders the LanguageSwitcher in the header (dark tone)", async () => {
      const html = await renderNavbar("public");
      const selects = [...html.matchAll(/<select\b[^>]*aria-label="Language"[^>]*>/g)].map((m) => m[0]);
      // Header (dark) + mobile sheet (panel).
      expect(selects).toHaveLength(2);
      expect(selects.filter((tag) => tag.includes('style="color:#fff"'))).toHaveLength(1);
    });

    it("has sticky positioning", async () => {
      expect(tagWith(await renderNavbar("public"), "<header")).toMatch(/class="[^"]*\bsticky\b/);
    });

    // The inline row vs hamburger switch is pure CSS, so only the wiring is
    // checked here: both sides take their classes from the same tier
    // (thresholds: inline-nav.test.ts). The real proof that the header stays
    // on one line without overflow is the browser matrix in
    // e2e/tests/ui/layout/no-horizontal-overflow.spec.ts.
    it.each([
      ["public", null, ""],
      ["public", "ARBITER", "ARBITER"],
      ["dashboard", "PLAYER", "PLAYER"],
      ["dashboard", "ARBITER", "ARBITER"],
      ["dashboard", "ADMIN", "ADMIN"],
    ] as const)(
      "switches inline nav and hamburger per tier inside a size container (%s, %s)",
      async (variant, role, roleArg) => {
        session.value = role ? user(role) : null;
        const html = await renderNavbar(variant);
        const expected = inlineNavClasses(inlineNavTier(variant, role !== null, roleArg), "en");
        expect(tagWith(html, "<header")).toMatch(/class="[^"]*@container/);
        expect(tagWith(html, '<nav class="hidden')).toContain(expected.nav);
        // The hamburger's wrapper is the first div of the header.
        const wrapper = html.slice(html.indexOf("<div", html.indexOf("<header")));
        expect(wrapper.slice(0, wrapper.indexOf(">") + 1)).toContain(expected.hamburger);
      },
    );

    it("the tiers differ, so the per-tier check above is not vacuous", () => {
      expect(inlineNavClasses(inlineNavTier("public", false, ""), "en")).not.toEqual(
        inlineNavClasses(inlineNavTier("dashboard", true, "ADMIN"), "en"),
      );
    });
  });

  describe("nav components match paths through active-path.ts", () => {
    // isActivePath (path-boundary prefix match) or activeNavHref (most
    // specific match among a menu's hrefs) — never a raw startsWith.
    it("active-link.tsx matches on a path boundary, not a raw prefix", () => {
      const render = (path: string) => {
        pathname.value = path;
        return renderToStaticMarkup(activeLink({ href: "/rating-lists" }));
      };
      expect(render("/rating-lists")).toContain('aria-current="page"');
      expect(render("/rating-lists/abc")).toContain('aria-current="page"');
      expect(render("/rating-lists-new")).not.toContain("aria-current");
    });

    it("active-link.tsx with menuHrefs is active only as the most specific entry", () => {
      const menuHrefs = ["/public/players", "/public/players/milestones"];
      pathname.value = "/public/players/milestones";
      const render = (href: string) =>
        renderToStaticMarkup(activeLink({ href, menuHrefs }));
      expect(render("/public/players")).not.toContain("aria-current");
      expect(render("/public/players/milestones")).toContain('aria-current="page"');
    });

    const NESTED = [
      link("players", "/public/players"),
      link("milestones", "/public/players/milestones"),
      link("ratingLists", "/rating-lists"),
    ];

    it("mobile-nav.tsx picks the one most specific active entry (activeNavHref)", () => {
      const render = (path: string) => {
        pathname.value = path;
        return renderToStaticMarkup(
          React.createElement(MobileNav, { links: NESTED, isAuthenticated: false }),
        );
      };
      expect(currentHrefs(render("/public/players/milestones/2026"))).toEqual(["/public/players/milestones"]);
      expect(currentHrefs(render("/public/players"))).toEqual(["/public/players"]);
      expect(currentHrefs(render("/rating-lists-new"))).toEqual([]);
    });

    it("more-menu.tsx picks the one most specific active entry (activeNavHref)", () => {
      const render = (path: string) => {
        pathname.value = path;
        return renderToStaticMarkup(
          React.createElement(MoreMenu, { links: NESTED, menuHrefs: NESTED.map((l) => l.href) }),
        );
      };
      expect(currentHrefs(render("/public/players/milestones"))).toEqual(["/public/players/milestones"]);
      expect(currentHrefs(render("/rating-lists-new"))).toEqual([]);
      expect(tagWith(render("/rating-lists-new"), "data-menu-trigger")).not.toMatch(/class="[^"]*\bon\b/);
    });

    it("tournament-nav.tsx picks the one most specific active entry (activeNavHref)", () => {
      const render = (path: string) => {
        pathname.value = path;
        return renderToStaticMarkup(
          React.createElement(TournamentNav, {
            tournamentId: "t1",
            tournamentType: "SWISS",
            registrationOpen: false,
            checkInEnabled: false,
          }),
        );
      };
      // The overview tab (/tournaments/t1) prefixes every other tab.
      expect(currentHrefs(render("/tournaments/t1/players"))).toEqual(["/tournaments/t1/players"]);
      expect(currentHrefs(render("/tournaments/t1"))).toEqual(["/tournaments/t1"]);
      expect(currentHrefs(render("/tournaments/t10"))).toEqual([]);
    });

    it("navbar.tsx hands the whole header's hrefs to the inline links and the More menu", async () => {
      // /public/players is an inline link of the public header, talent-index a
      // "More" link: on the talent-index page only the More menu lights up.
      expect(publicLinks.find((l) => l.href === "/public/players")?.group).toBe("primary");
      expect(publicLinks.find((l) => l.href === "/public/players/talent-index")?.group).toBe("more");
      pathname.value = "/public/players/talent-index";
      const row = inlineRow(await renderNavbar("public"));
      const playersLink = tagWith(row, 'href="/public/players"');
      expect(playersLink).not.toContain("aria-current");
      expect(tagWith(row, "data-menu-trigger")).toMatch(/class="[^"]*\bon\b/);
      expect(currentHrefs(row)).toEqual(["/public/players/talent-index"]);

      pathname.value = "/public/players";
      const onPlayers = inlineRow(await renderNavbar("public"));
      expect(currentHrefs(onPlayers)).toEqual(["/public/players"]);
      expect(tagWith(onPlayers, "data-menu-trigger")).not.toMatch(/class="[^"]*\bon\b/);
    });
  });

  describe("user-menu structure", () => {
    const renderMenu = (role = "ARBITER") =>
      renderToStaticMarkup(React.createElement(UserMenu, { userName: "Anna Schmidt", userRole: role }));

    it("contains sign-out functionality (a submit button inside a form)", () => {
      expect(renderMenu()).toMatch(/<form\b[^>]*>(?:(?!<\/form>)[\s\S])*<button type="submit"[^>]*>nav\.signOut<\/button>/);
    });

    it("links to /help", () => {
      expect(renderMenu()).toMatch(/<a [^>]*href="\/help"[^>]*>nav\.help<\/a>/);
    });

    it("uses Next.js Link for /help (not plain <a>)", () => {
      expect(tagWith(renderMenu(), 'href="/help"')).toContain("data-next-link");
    });

    it("labels every role through the shared role config (no inline role maps)", () => {
      for (const [role, key] of Object.entries(roleLabelKey)) {
        expect(renderMenu(role), role).toContain(`>nav.${key}<`);
      }
      expect(renderMenu("SOMETHING_ELSE")).toContain(">nav.roleViewer<");
    });
  });

  describe("mobile-nav structure", () => {
    const renderMobile = (props: Partial<React.ComponentProps<typeof MobileNav>> = {}) =>
      renderToStaticMarkup(
        React.createElement(MobileNav, {
          links: publicLinks,
          isAuthenticated: true,
          userName: "Anna Schmidt",
          userRole: "ARBITER",
          ...props,
        }),
      );

    it("labels every role through the shared role config (no inline role maps)", () => {
      for (const [role, key] of Object.entries(roleLabelKey)) {
        expect(renderMobile({ userRole: role }), role).toContain(`>nav.${key}<`);
      }
      expect(renderMobile({ userRole: "SOMETHING_ELSE" })).toContain(">nav.roleViewer<");
    });

    it("uses Sheet component for drawer: trigger outside, links inside the sheet content", () => {
      const html = renderMobile();
      const content = html.slice(html.indexOf("data-sheet-content"));
      expect(html.indexOf("data-sheet-trigger")).toBeLessThan(html.indexOf("data-sheet-content"));
      for (const l of publicLinks) expect(content, l.href).toContain(`href="${l.href}"`);
    });

    // The navbar hides the hamburger per tier; a breakpoint on the trigger
    // itself would override that and hide it while the inline row is hidden.
    it("leaves hiding the trigger to the navbar", () => {
      const trigger = tagWith(renderMobile(), "data-sheet-trigger");
      expect(trigger).toMatch(/^<button\b/);
      expect(trigger).not.toMatch(/\b(sm|md|lg|xl|2xl):hidden\b/);
      expect(trigger).not.toMatch(/class="(?:[^"]*\s)?hidden\b/);
    });

    it("renders the LanguageSwitcher with panel tone (sheet is light, not the dark .bg-top)", () => {
      // Regression: the switcher's default dark tone forces white text for the
      // dark top bar; inside the Sheet (token-based bg-background) that was
      // white-on-white and unreadable on mobile.
      const select = tagWith(renderMobile(), "<select");
      expect(select).toMatch(/class="[^"]*\btext-foreground\b/);
      expect(select).not.toContain("style=");
    });
  });

  describe("language-switcher contrast tones", () => {
    const renderSwitcher = (tone?: "dark" | "panel") =>
      tagWith(renderToStaticMarkup(React.createElement(LanguageSwitcher, tone ? { tone } : {})), "<select");

    it("supports a panel tone using theme tokens for light surfaces", () => {
      expect(renderSwitcher("panel")).toMatch(/class="[^"]*\btext-foreground\b/);
    });

    it("keeps forced white text scoped to the dark tone only", () => {
      expect(renderSwitcher("dark")).toContain('style="color:#fff"');
      expect(renderSwitcher()).toContain('style="color:#fff"');
      expect(renderSwitcher("dark")).not.toContain("text-foreground");
      expect(renderSwitcher("panel")).not.toContain("color:#fff");
    });
  });

  describe("role config completeness", () => {
    it("role-config.ts exports roleLabelKey covering ADMIN, ARBITER, PLAYER", () => {
      expect(roleLabelKey).toMatchObject({
        ADMIN: "roleAdmin",
        ARBITER: "roleArbiter",
        PLAYER: "rolePlayer",
      });
    });

    it("role label keys all exist in en.json nav namespace", () => {
      const nav = (en as unknown as Record<string, Record<string, string>>).nav;
      expect(nav).toHaveProperty("roleAdmin");
      expect(nav).toHaveProperty("roleArbiter");
      expect(nav).toHaveProperty("rolePlayer");
    });

    it("role label keys all exist in de.json nav namespace", () => {
      const nav = (de as unknown as Record<string, Record<string, string>>).nav;
      expect(nav).toHaveProperty("roleAdmin");
      expect(nav).toHaveProperty("roleArbiter");
      expect(nav).toHaveProperty("rolePlayer");
    });
  });

  describe("players / age-adjusted discoverability", () => {
    const hrefs = (links: NavLink[]) => links.map((l) => l.href);
    const ROLES = ["PLAYER", "ARBITER", "ADMIN"];

    it("dashboard links include the public players directory", () => {
      // Players was previously only in the public navbar — surface it for
      // logged-in users too so the whole /public/players cluster is reachable.
      for (const role of ROLES) expect(hrefs(getDashboardLinks(role)), role).toContain("/public/players");
    });

    it.each([
      ["/public/players/talent-index", "ageAdjusted"],
      ["/public/players/percentile-map", "percentileMap"],
      ["/public/players/perf-gap", "perfGap"],
    ])("both navbars link to %s, labelled %s", async (href, labelKey) => {
      for (const role of ROLES) expect(hrefs(getDashboardLinks(role)), role).toContain(href);
      expect(hrefs(publicLinks)).toContain(href);
      for (const l of [...dashboardLinks, ...publicLinks].filter((x) => x.href === href)) {
        expect(l.labelKey).toBe(labelKey);
      }
      // …and the rendered headers show it.
      session.value = user("PLAYER");
      expect(await renderNavbar("dashboard")).toContain(`href="${href}"`);
      session.value = null;
      expect(await renderNavbar("public")).toContain(`href="${href}"`);
    });

    it("nav.ageAdjusted label key exists in en + de", () => {
      const enNav = (en as unknown as Record<string, Record<string, string>>).nav;
      const deNav = (de as unknown as Record<string, Record<string, string>>).nav;
      expect(enNav).toHaveProperty("ageAdjusted");
      expect(deNav).toHaveProperty("ageAdjusted");
    });

    it("nav.percentileMap label key exists in en + de", () => {
      const enNav = (en as unknown as Record<string, Record<string, string>>).nav;
      const deNav = (de as unknown as Record<string, Record<string, string>>).nav;
      expect(enNav).toHaveProperty("percentileMap");
      expect(deNav).toHaveProperty("percentileMap");
    });

    it("nav.perfGap label key exists in en + de", () => {
      const enNav = (en as unknown as Record<string, Record<string, string>>).nav;
      const deNav = (de as unknown as Record<string, Record<string, string>>).nav;
      expect(enNav).toHaveProperty("perfGap");
      expect(deNav).toHaveProperty("perfGap");
    });
  });

  describe("help accessibility", () => {
    it("the dashboard header links to /help for every role", async () => {
      for (const role of ["PLAYER", "ARBITER", "ADMIN"]) {
        expect(getDashboardLinks(role).map((l) => l.href), role).toContain("/help");
        session.value = user(role);
        expect(inlineRow(await renderNavbar("dashboard")), role).toContain('href="/help"');
      }
    });

    it("user menu provides /help access", () => {
      const html = renderToStaticMarkup(
        React.createElement(UserMenu, { userName: "Anna Schmidt", userRole: "PLAYER" }),
      );
      expect(html).toContain('href="/help"');
    });
  });
});

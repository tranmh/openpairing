import { describe, it, expect } from "vitest";
import * as activePath from "../active-path";
import { dashboardLinks, getDashboardLinks, publicLinks, splitNavLinks } from "../nav-links";
import { getTournamentTabs } from "@/lib/nav/tournament-tabs";

const { isActivePath } = activePath;

describe("isActivePath", () => {
  describe("exact matches", () => {
    it("matches identical paths", () => {
      expect(isActivePath("/tournaments", "/tournaments")).toBe(true);
    });

    it("matches root path exactly", () => {
      expect(isActivePath("/", "/")).toBe(true);
    });

    it("matches nested path exactly", () => {
      expect(isActivePath("/tournaments/abc/players", "/tournaments/abc/players")).toBe(true);
    });
  });

  describe("root path special case", () => {
    it("/ does not match /tournaments", () => {
      expect(isActivePath("/tournaments", "/")).toBe(false);
    });

    it("/ does not match /help", () => {
      expect(isActivePath("/help", "/")).toBe(false);
    });

    it("/ does not match any sub-path", () => {
      expect(isActivePath("/anything", "/")).toBe(false);
    });
  });

  describe("prefix matching with path boundaries", () => {
    it("/tournaments matches /tournaments/abc", () => {
      expect(isActivePath("/tournaments/abc", "/tournaments")).toBe(true);
    });

    it("/tournaments matches /tournaments/abc/players", () => {
      expect(isActivePath("/tournaments/abc/players", "/tournaments")).toBe(true);
    });

    it("/rating-lists matches /rating-lists/123", () => {
      expect(isActivePath("/rating-lists/123", "/rating-lists")).toBe(true);
    });

    it("/help matches /help (exact)", () => {
      expect(isActivePath("/help", "/help")).toBe(true);
    });
  });

  describe("prefix matching must respect path boundaries (bug regression)", () => {
    it("/rating-lists does NOT match /rating-lists-new", () => {
      expect(isActivePath("/rating-lists-new", "/rating-lists")).toBe(false);
    });

    it("/help does NOT match /helpful", () => {
      expect(isActivePath("/helpful", "/help")).toBe(false);
    });

    it("/tournaments does NOT match /tournaments-archive", () => {
      expect(isActivePath("/tournaments-archive", "/tournaments")).toBe(false);
    });

    it("/a does NOT match /ab", () => {
      expect(isActivePath("/ab", "/a")).toBe(false);
    });
  });

  describe("non-matching paths", () => {
    it("/tournaments does not match /rating-lists", () => {
      expect(isActivePath("/rating-lists", "/tournaments")).toBe(false);
    });

    it("/help does not match /login", () => {
      expect(isActivePath("/login", "/help")).toBe(false);
    });

    it("completely different paths", () => {
      expect(isActivePath("/foo/bar", "/baz")).toBe(false);
    });
  });

  describe("tournament tab active matching", () => {
    const base = "/tournaments/abc-123";

    it("overview tab: exact match only", () => {
      expect(isActivePath(base, base)).toBe(true);
      expect(isActivePath(base + "/players", base)).toBe(true);
    });

    it("players tab matches sub-paths", () => {
      expect(isActivePath(base + "/players", base + "/players")).toBe(true);
    });

    it("players tab does NOT match pairings", () => {
      expect(isActivePath(base + "/pairings", base + "/players")).toBe(false);
    });

    it("edit tab matches exact path", () => {
      expect(isActivePath(base + "/edit", base + "/edit")).toBe(true);
    });
  });
});

/**
 * Exactly one header entry may be active: on /public/players/milestones the
 * prefix rule made both the inline "Players" link (/public/players) and the
 * "More" trigger (holding /public/players/milestones) active. The most
 * specific match wins: the longest href that matches the path, across every
 * link of the header (inline and "More") and across the mobile sheet.
 */
describe("activeNavHref: the most specific matching link wins", () => {
  const activeNavHref = (pathname: string, hrefs: string[]) =>
    (activePath as unknown as {
      activeNavHref: (p: string, h: string[]) => string | null;
    }).activeNavHref(pathname, hrefs);

  const HEADERS: Record<string, string[]> = {
    public: publicLinks.map((l) => l.href),
    "dashboard (SUPER_ADMIN)": getDashboardLinks("SUPER_ADMIN").map((l) => l.href),
    "dashboard (ARBITER)": getDashboardLinks("ARBITER").map((l) => l.href),
    "dashboard (PLAYER)": getDashboardLinks("PLAYER").map((l) => l.href),
  };

  /** Every (shorter, longer) pair of hrefs where the shorter one prefixes the longer one. */
  function nestedPairs(hrefs: string[]): Array<[string, string]> {
    const pairs: Array<[string, string]> = [];
    for (const a of hrefs) {
      for (const b of hrefs) {
        if (a !== b && isActivePath(b, a)) pairs.push([a, b]);
      }
    }
    return pairs;
  }

  it("the nav lists do contain nested hrefs (the case under test)", () => {
    expect(nestedPairs(HEADERS.public)).toContainEqual([
      "/public/players",
      "/public/players/milestones",
    ]);
    expect(nestedPairs(dashboardLinks.map((l) => l.href)).length).toBeGreaterThan(0);
  });

  for (const [header, hrefs] of Object.entries(HEADERS)) {
    for (const [outer, inner] of nestedPairs(hrefs)) {
      it(`${header}: on ${inner} (and below) ${inner} is active, ${outer} is not`, () => {
        expect(activeNavHref(inner, hrefs)).toBe(inner);
        expect(activeNavHref(`${inner}/sub`, hrefs)).toBe(inner);
      });
      it(`${header}: on ${outer} itself only ${outer} is active`, () => {
        expect(activeNavHref(outer, hrefs)).toBe(outer);
      });
    }
  }

  it("inline and \"More\" links are one candidate set: on an analytics page only the \"More\" item matches", () => {
    const { primary, more } = splitNavLinks(publicLinks);
    const all = [...primary, ...more].map((l) => l.href);
    const active = activeNavHref("/public/players/milestones", all);
    expect(active).toBe("/public/players/milestones");
    expect(primary.map((l) => l.href)).not.toContain(active);
    expect(more.map((l) => l.href)).toContain(active);
  });

  it("a player profile below /public/players still marks Players", () => {
    expect(activeNavHref("/public/players/abc-123", HEADERS.public)).toBe("/public/players");
  });

  it("no match: null", () => {
    expect(activeNavHref("/login", HEADERS.public)).toBeNull();
    expect(activeNavHref("/public/playersx", HEADERS.public)).toBeNull();
  });

  it("respects path boundaries like isActivePath", () => {
    expect(activeNavHref("/rating-lists-new", ["/rating-lists", "/"])).toBeNull();
    expect(activeNavHref("/", ["/", "/help"])).toBe("/");
  });

  describe("tournament tabs: the overview tab (base path) is not active on a sub-tab", () => {
    const base = "/tournaments/abc-123";
    for (const tournamentType of ["SWISS", "SWISS_TEAM"]) {
      const hrefs = getTournamentTabs({
        tournamentType,
        registrationOpen: true,
        checkInEnabled: true,
      }).map((tab) => `${base}${tab.path}`);
      for (const href of hrefs.filter((h) => h !== base)) {
        it(`${tournamentType}: ${href.slice(base.length)} wins over the overview`, () => {
          expect(activeNavHref(href, hrefs)).toBe(href);
          expect(activeNavHref(`${href}/round/2`, hrefs)).toBe(href);
        });
      }
      it(`${tournamentType}: the overview is active on the base path`, () => {
        expect(activeNavHref(base, hrefs)).toBe(base);
      });
    }
  });
});

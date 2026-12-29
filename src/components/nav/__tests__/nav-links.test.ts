import { describe, it, expect } from "vitest";
import {
  dashboardLinks,
  footerLinks,
  publicLinks,
  getDashboardLinks,
  navLabelPath,
  splitNavLinks,
} from "../nav-links";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";

const enNav = (en as unknown as Record<string, Record<string, string>>).nav;
const deNav = (de as unknown as Record<string, Record<string, string>>).nav;

/** Resolve a (possibly dotted, root-relative) label path in a message bundle. */
function resolveLabel(bundle: unknown, labelKey: string): unknown {
  return navLabelPath(labelKey)
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      bundle,
    );
}

describe("nav-links", () => {
  describe("dashboardLinks", () => {
    it("all labelKeys resolve to a string in en.json", () => {
      for (const link of dashboardLinks) {
        expect(resolveLabel(en, link.labelKey), link.labelKey).toBeTypeOf("string");
      }
    });

    it("all labelKeys resolve to a string in de.json", () => {
      for (const link of dashboardLinks) {
        expect(resolveLabel(de, link.labelKey), link.labelKey).toBeTypeOf("string");
      }
    });

    it("all hrefs start with /", () => {
      for (const link of dashboardLinks) {
        expect(link.href).toMatch(/^\//);
      }
    });

    it("includes tournaments, ratingLists, and help", () => {
      const keys = dashboardLinks.map((l) => l.labelKey);
      expect(keys).toContain("tournaments");
      expect(keys).toContain("ratingLists");
      expect(keys).toContain("help");
    });

    it("has no duplicate hrefs", () => {
      const hrefs = dashboardLinks.map((l) => l.href);
      expect(new Set(hrefs).size).toBe(hrefs.length);
    });

    it("has no duplicate labelKeys", () => {
      const keys = dashboardLinks.map((l) => l.labelKey);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it("hrefs do not have trailing slashes", () => {
      for (const link of dashboardLinks) {
        if (link.href !== "/") {
          expect(link.href).not.toMatch(/\/$/);
        }
      }
    });
  });

  describe("publicLinks", () => {
    it("all labelKeys resolve to a string in en.json", () => {
      for (const link of publicLinks) {
        expect(resolveLabel(en, link.labelKey), link.labelKey).toBeTypeOf("string");
      }
    });

    it("all labelKeys resolve to a string in de.json", () => {
      for (const link of publicLinks) {
        expect(resolveLabel(de, link.labelKey), link.labelKey).toBeTypeOf("string");
      }
    });

    it("all hrefs start with /", () => {
      for (const link of publicLinks) {
        expect(link.href).toMatch(/^\//);
      }
    });

    it("includes help", () => {
      const keys = publicLinks.map((l) => l.labelKey);
      expect(keys).toContain("help");
    });

    it("has no duplicate hrefs", () => {
      const hrefs = publicLinks.map((l) => l.href);
      expect(new Set(hrefs).size).toBe(hrefs.length);
    });

    it("shares the help link with dashboardLinks", () => {
      // The public nav also carries its own directory pages (clubs / players /
      // stats) which live under /public/* and have no dashboard equivalent, so
      // public is no longer a strict subset of dashboard. The common entry
      // points (e.g. help) must still appear in both.
      const dashHrefs = new Set(dashboardLinks.map((l) => l.href));
      const help = publicLinks.find((l) => l.labelKey === "help");
      expect(help && dashHrefs.has(help.href)).toBe(true);
    });

    it("public-only links point at public routes", () => {
      const dashHrefs = new Set(dashboardLinks.map((l) => l.href));
      for (const link of publicLinks) {
        if (!dashHrefs.has(link.href)) {
          expect(link.href).toMatch(/^\/public\//);
        }
      }
    });
  });

  describe("rankings directory link", () => {
    it("appears in BOTH the public and the dashboard block", () => {
      for (const links of [publicLinks, dashboardLinks]) {
        const entry = links.find((l) => l.href === "/public/players/rankings");
        expect(entry).toBeDefined();
        // Label reuses the existing rankings title — no new nav.* key.
        expect(entry!.labelKey).toBe("rankings.presets.default");
      }
    });

    it("its dotted labelKey resolves outside the nav namespace", () => {
      expect(enNav).not.toHaveProperty("rankings");
      expect(deNav).not.toHaveProperty("rankings");
      expect(resolveLabel(en, "rankings.presets.default")).toBe("Rankings");
      expect(resolveLabel(de, "rankings.presets.default")).toBe("Ranglisten");
    });
  });

  describe("navLabelPath", () => {
    it("prefixes plain keys with nav.", () => {
      expect(navLabelPath("tournaments")).toBe("nav.tournaments");
    });

    it("passes dotted keys through as absolute paths", () => {
      expect(navLabelPath("rankings.presets.default")).toBe(
        "rankings.presets.default",
      );
    });
  });

  describe("footerLinks", () => {
    it("all labelKeys exist in en.json nav namespace", () => {
      for (const link of footerLinks) {
        expect(enNav).toHaveProperty(link.labelKey);
      }
    });

    it("all labelKeys exist in de.json nav namespace", () => {
      for (const link of footerLinks) {
        expect(deNav).toHaveProperty(link.labelKey);
      }
    });

    it("all hrefs start with /", () => {
      for (const link of footerLinks) {
        expect(link.href).toMatch(/^\//);
      }
    });

    it("includes impressum and datenschutz", () => {
      const keys = footerLinks.map((l) => l.labelKey);
      expect(keys).toContain("impressum");
      expect(keys).toContain("datenschutz");
    });

    it("href targets match the actual page routes under src/app", () => {
      const expectedHrefs: Record<string, string> = {
        impressum: "/impressum",
        datenschutz: "/datenschutz",
      };
      for (const link of footerLinks) {
        const expected = expectedHrefs[link.labelKey];
        if (expected) {
          expect(link.href).toBe(expected);
        }
      }
    });

    it("has no duplicate hrefs", () => {
      const hrefs = footerLinks.map((l) => l.href);
      expect(new Set(hrefs).size).toBe(hrefs.length);
    });

    it("has no duplicate labelKeys", () => {
      const keys = footerLinks.map((l) => l.labelKey);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it("hrefs do not have trailing slashes", () => {
      for (const link of footerLinks) {
        if (link.href !== "/") {
          expect(link.href).not.toMatch(/\/$/);
        }
      }
    });

    it("does not duplicate dashboardLinks or publicLinks entries", () => {
      const navHrefs = new Set([
        ...dashboardLinks.map((l) => l.href),
        ...publicLinks.map((l) => l.href),
      ]);
      for (const link of footerLinks) {
        expect(navHrefs.has(link.href)).toBe(false);
      }
    });
  });

  describe("primary / more grouping (inline row vs \"More\" dropdown)", () => {
    const hrefs = (links: { href: string }[]) => links.map((l) => l.href);
    const ANALYTICS = [
      "/public/players/talent-index",
      "/public/players/percentile-map",
      "/public/players/perf-gap",
      "/public/players/milestones",
    ];

    it("every header link declares its group explicitly", () => {
      for (const link of [...dashboardLinks, ...publicLinks]) {
        expect(["primary", "more"], `${link.href} group`).toContain(link.group);
      }
    });

    it.each([
      ["SUPER_ADMIN", ["/tournaments", "/events", "/rating-lists", "/admin"]],
      ["ADMIN", ["/tournaments", "/events", "/rating-lists", "/admin"]],
      ["ARBITER", ["/tournaments", "/events", "/rating-lists"]],
      ["PLAYER", ["/tournaments"]],
      ["VIEWER", ["/tournaments"]],
    ])("dashboard %s: work links inline, directory + analytics + help under More", (role, primary) => {
      const { primary: p, more } = splitNavLinks(getDashboardLinks(role));
      expect(hrefs(p)).toEqual(primary);
      expect(hrefs(more)).toEqual([
        // The league club directory: the manage tier only.
        ...(primary.includes("/events") ? ["/league/clubs"] : []),
        "/public/players",
        "/public/players/rankings",
        ...ANALYTICS,
        "/help",
      ]);
    });

    it("public header: discovery links + help inline, analytics + stats under More", () => {
      const { primary, more } = splitNavLinks(publicLinks);
      expect(hrefs(primary)).toEqual([
        "/public/clubs",
        "/public/players",
        "/public/players/rankings",
        "/help",
      ]);
      expect(hrefs(more)).toEqual([...ANALYTICS, "/public/stats"]);
    });

    it("splits without losing, duplicating or reordering a link (the mobile sheet shows them all)", () => {
      for (const links of [publicLinks, ...["PLAYER", "ARBITER", "ADMIN"].map(getDashboardLinks)]) {
        const { primary, more } = splitNavLinks(links);
        expect([...primary, ...more].sort((a, b) => links.indexOf(a) - links.indexOf(b))).toEqual(links);
        expect(primary.length + more.length).toBe(links.length);
        for (const l of primary) expect(more).not.toContain(l);
      }
    });
  });

  describe("getDashboardLinks(role)", () => {
    // Each cell answers "should this role see this href?".
    const matrix: Array<{ role: string; visible: string[]; hidden: string[] }> = [
      {
        role: "ARBITER",
        visible: ["/tournaments", "/events", "/rating-lists", "/league/clubs", "/help"],
        hidden: ["/admin"],
      },
      {
        role: "ADMIN",
        visible: ["/tournaments", "/events", "/rating-lists", "/admin", "/help"],
        hidden: [],
      },
      {
        role: "SUPER_ADMIN",
        visible: ["/tournaments", "/events", "/rating-lists", "/admin", "/help"],
        hidden: [],
      },
      {
        role: "PLAYER",
        // PLAYER sees Tournaments (read-only listing) and Help only.
        visible: ["/tournaments", "/help"],
        hidden: ["/events", "/rating-lists", "/league/clubs", "/admin"],
      },
      {
        role: "VIEWER",
        // VIEWER mirrors PLAYER (stub) — the read-only flow is deferred.
        visible: ["/tournaments", "/help"],
        hidden: ["/events", "/rating-lists", "/league/clubs", "/admin"],
      },
      {
        role: "",
        // Unknown / stale role → least-privilege.
        visible: ["/tournaments", "/help"],
        hidden: ["/events", "/rating-lists", "/league/clubs", "/admin"],
      },
    ];

    for (const cell of matrix) {
      it(`role=${cell.role || "<empty>"} shows the expected links`, () => {
        const links = getDashboardLinks(cell.role);
        const hrefs = links.map((l) => l.href);
        for (const v of cell.visible) {
          expect(hrefs, `${cell.role} should see ${v}`).toContain(v);
        }
        for (const h of cell.hidden) {
          expect(hrefs, `${cell.role} should NOT see ${h}`).not.toContain(h);
        }
      });
    }

    it("returns NavLink objects (not strings)", () => {
      const links = getDashboardLinks("ARBITER");
      for (const l of links) {
        expect(l).toHaveProperty("href");
        expect(l).toHaveProperty("labelKey");
      }
    });

    it("never includes a link with adminOnly=true for non-admin roles", () => {
      for (const role of ["ARBITER", "PLAYER", "VIEWER"]) {
        const links = getDashboardLinks(role);
        const admin = links.find((l) => l.adminOnly);
        expect(admin, `role ${role} should not see admin-only links`).toBeUndefined();
      }
    });
  });
});

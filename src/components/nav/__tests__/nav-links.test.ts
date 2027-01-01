import { describe, it, expect } from "vitest";
import {
  accountLinks,
  barLinks,
  footerLinks,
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
  describe("barLinks", () => {
    it("all labelKeys resolve to a string in en.json and de.json", () => {
      for (const link of barLinks) {
        expect(resolveLabel(en, link.labelKey), link.labelKey).toBeTypeOf("string");
        expect(resolveLabel(de, link.labelKey), link.labelKey).toBeTypeOf("string");
      }
    });

    it("has no duplicate hrefs or labels, no trailing slashes", () => {
      expect(new Set(barLinks.map((l) => l.href)).size).toBe(barLinks.length);
      expect(new Set(barLinks.map((l) => l.labelKey)).size).toBe(barLinks.length);
      for (const link of barLinks) expect(link.href).toMatch(/^\/.*[^/]$/);
    });

    it("leads to pages a signed-out visitor can open: the bar is the same for everyone", () => {
      for (const link of barLinks) expect(link.href).toMatch(/^\/(public\/|help$|#)/);
    });
  });

  describe("accountLinks", () => {
    const hrefs = (role: string, clubs = true) => accountLinks({ role, clubs }).map((l) => l.href);
    const OWN = ["/me", "/tournaments", "/league/my", "/account/settings"];

    it("is the same for every ordinary account, whatever role it once had", () => {
      for (const role of ["ARBITER", "PLAYER", "VIEWER", ""]) expect(hrefs(role), role).toEqual(OWN);
    });

    it("adds the administration for administrators only", () => {
      for (const role of ["ADMIN", "SUPER_ADMIN"]) expect(hrefs(role)).toEqual([...OWN, "/admin"]);
    });

    it("leaves the clubs out in the offline version", () => {
      expect(hrefs("ARBITER", false)).toEqual(["/me", "/tournaments", "/account/settings"]);
    });

    it("all labels resolve in en.json and de.json", () => {
      for (const link of accountLinks({ role: "ADMIN", clubs: true })) {
        expect(resolveLabel(en, link.labelKey), link.labelKey).toBeTypeOf("string");
        expect(resolveLabel(de, link.labelKey), link.labelKey).toBeTypeOf("string");
      }
    });
  });

  describe("rankings directory link", () => {
    it("reuses the existing rankings title", () => {
      expect(barLinks.find((l) => l.href === "/public/players/rankings")?.labelKey).toBe("rankings.presets.default");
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

    it("does not duplicate entries of the bar", () => {
      const navHrefs = new Set(barLinks.map((l) => l.href));
      for (const link of footerLinks) expect(navHrefs.has(link.href)).toBe(false);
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

    it("tournaments, clubs, players, rankings and help inline; analytics + stats under More", () => {
      const { primary, more } = splitNavLinks(barLinks);
      expect(hrefs(primary)).toEqual([
        "/#tournaments",
        "/public/clubs",
        "/public/players",
        "/public/players/rankings",
        "/help",
      ]);
      expect(hrefs(more)).toEqual([...ANALYTICS, "/public/stats"]);
    });

    it("splits without losing, duplicating or reordering a link (the mobile sheet shows them all)", () => {
      const { primary, more } = splitNavLinks(barLinks);
      expect([...primary, ...more].sort((a, b) => barLinks.indexOf(a) - barLinks.indexOf(b))).toEqual([...barLinks]);
    });
  });
});

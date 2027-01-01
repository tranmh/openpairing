import { describe, it, expect } from "vitest";
import { safeRedirectPath, postLoginPath, roleHomePath } from "../post-login";
import {
  buildPublicTournamentUrl,
  publicSubpathFor,
  dashboardSubpathForPublicTab,
  publicSubpathForDashboardSegment,
} from "../public-url";

/**
 * The links an arbiter follows and hands out: the login redirect after a
 * link from an email (`/login?next=…`), the public URL printed on the
 * pairing sheet / QR code, the jump between the public page and the
 * dashboard.
 */

/** Where a browser actually lands for a redirect to `path` (WHATWG URL parsing). */
const landsOn = (path: string) => new URL(path, "https://openpairing.org").origin;

describe("safeRedirectPath: ?next= after login", () => {
  it.each([
    "/tournaments/abc/pairings",
    "/me",
    "/tournaments/abc/players?filter=cat%3Au12",
    "/public/tournaments/württemberg-open",
    "/tournaments/abc#round-3",
    "/loginhelp",
  ])("keeps the same-origin path %j", (path) => {
    expect(safeRedirectPath(path)).toBe(path);
  });

  it.each([
    ["/\t/evil.example", "tab after the slash"],
    ["/\n/evil.example", "newline after the slash"],
    ["/\r\n/evil.example", "CRLF after the slash"],
    ["/\t\t/evil.example", "two tabs"],
  ])("refuses %j (%s): the URL parser strips it into //evil.example", (path) => {
    // The browser would land off-site with this value:
    expect(landsOn(path)).not.toBe("https://openpairing.org");
    expect(safeRedirectPath(path)).toBeNull();
  });

  it.each(["/.//evil.example", "/..//evil.example", "/a/..//evil.example", "/././/evil.example"])(
    "refuses %j: its dot segments resolve to the path //evil.example",
    (path) => {
      expect(safeRedirectPath(path)).toBeNull();
    },
  );

  it.each(["/%5C/evil.example", "/%2F/evil.example", "/／/evil.example", "/@evil.example", "/./me"])(
    "keeps %j: it stays on the site",
    (path) => {
      expect(safeRedirectPath(path)).toBe(path);
      expect(landsOn(path)).toBe("https://openpairing.org");
    },
  );

  it("refuses a NUL byte or DEL in the path", () => {
    expect(safeRedirectPath("/me\u0000")).toBeNull();
    expect(safeRedirectPath("/me\u007f")).toBeNull();
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "evil.example",
    "",
  ])("refuses %j", (path) => {
    expect(safeRedirectPath(path)).toBeNull();
  });

  it.each(["/login", "/login?next=/me", "/login/", "/login#top"])("never loops back into the login page: %j", (path) => {
    expect(safeRedirectPath(path)).toBeNull();
  });

  it("every path it keeps stays on the site (seeded fuzz over tricky characters)", () => {
    const alphabet = ["/", "\\", "\t", "\n", "\r", " ", "a", ".", ":", "@", "%", "?", "#", "e"];
    let seed = 99;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let n = 0; n < 2000; n++) {
      const len = 1 + Math.floor(rnd() * 6);
      let s = "/";
      for (let k = 0; k < len; k++) s += alphabet[Math.floor(rnd() * alphabet.length)];
      const kept = safeRedirectPath(s);
      if (kept !== null) expect(landsOn(kept)).toBe("https://openpairing.org");
    }
  });
});

describe("postLoginPath / roleHomePath", () => {
  it.each([
    ["ARBITER", "/tournaments"],
    ["ADMIN", "/admin"],
    ["SUPER_ADMIN", "/admin"],
    ["PLAYER", "/tournaments"],
    ["VIEWER", "/tournaments"],
    [null, "/tournaments"],
    ["arbiter", "/tournaments"],
  ])("role %j lands on %s", (role, home) => {
    expect(roleHomePath(role)).toBe(home);
  });

  it("an arbiter coming from a pairing-sheet link goes back to it", () => {
    expect(postLoginPath("ARBITER", "/tournaments/t1/pairings")).toBe("/tournaments/t1/pairings");
  });

  it("an unsafe next sends the arbiter to the role home, not off-site", () => {
    expect(postLoginPath("ARBITER", "/\t/evil.example")).toBe("/tournaments");
  });
});

describe("buildPublicTournamentUrl: the link on the QR code", () => {
  it("origin, slug, sub-path", () => {
    expect(buildPublicTournamentUrl("https://openpairing.org", "open-2026", "/pairings")).toBe(
      "https://openpairing.org/public/tournaments/open-2026/pairings",
    );
  });
  it("trailing slashes of the origin are dropped", () => {
    expect(buildPublicTournamentUrl("https://openpairing.org///", "x", "")).toBe("https://openpairing.org/public/tournaments/x");
  });
  it("a sub-path without a leading slash gets one", () => {
    expect(buildPublicTournamentUrl("https://o.org", "x", "players")).toBe("https://o.org/public/tournaments/x/players");
  });
  it("a sub-path with surrounding blanks is trimmed", () => {
    expect(buildPublicTournamentUrl("https://o.org", "x", "  /crosstable  ")).toBe("https://o.org/public/tournaments/x/crosstable");
  });
  it("no slug: the tournament id is used", () => {
    expect(buildPublicTournamentUrl("https://o.org", "", "/pairings", "cuid123")).toBe("https://o.org/public/tournaments/cuid123/pairings");
    expect(buildPublicTournamentUrl("https://o.org", null, "", "cuid123")).toBe("https://o.org/public/tournaments/cuid123");
  });
  it("neither slug nor id: an error, not a broken link", () => {
    expect(() => buildPublicTournamentUrl("https://o.org", null, "")).toThrow();
  });
  it("a protocol-relative sub-path is refused", () => {
    expect(() => buildPublicTournamentUrl("https://o.org", "x", " //evil.example")).toThrow();
  });
});

describe("jumping between the public page and the dashboard", () => {
  it.each([
    ["standings", "/standings"],
    ["crosstable", "/standings"],
    ["bracket", "/pairings"],
    ["register", "/registrations"],
    ["games", "/broadcast"],
    ["photos", "/media"],
    ["description", "/edit"],
    ["portal", ""],
    ["unknown-tab", ""],
    ["__proto__", ""],
    ["constructor", ""],
    ["toString", ""],
    [null, ""],
  ])("public tab %j → dashboard %j", (tab, sub) => {
    expect(dashboardSubpathForPublicTab(tab)).toBe(sub);
  });

  it.each([
    ["standings", ""],
    ["pairings", "/pairings"],
    ["reports", "/crosstable"],
    ["media", "/photos"],
    ["edit", ""],
    ["backups", ""],
    ["check-in", ""],
    ["__proto__", ""],
    [undefined, ""],
  ])("dashboard segment %j → public %j", (seg, sub) => {
    expect(publicSubpathForDashboardSegment(seg)).toBe(sub);
  });

  it("the share dialog's surfaces: registrations and reports map to their public twins", () => {
    expect(publicSubpathFor("registrations")).toBe("/register");
    expect(publicSubpathFor("reports")).toBe("/crosstable");
    expect(publicSubpathFor("check-in")).toBe("");
  });

  it("a round trip pairings → public → dashboard lands on the pairings again", () => {
    expect(dashboardSubpathForPublicTab(publicSubpathForDashboardSegment("pairings").slice(1))).toBe("/pairings");
  });
});

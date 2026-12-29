/// <reference types="vitest/globals" />
import {
  buildPublicTournamentUrl,
  publicSubpathFor,
  dashboardSubpathForPublicTab,
  publicSubpathForDashboardSegment,
} from "../public-url";

describe("buildPublicTournamentUrl", () => {
  const ORIGIN = "https://example.test";

  it("builds the standings URL when subPath is empty", () => {
    expect(buildPublicTournamentUrl(ORIGIN, "my-tournament")).toBe(
      "https://example.test/public/tournaments/my-tournament"
    );
  });

  it("appends a subPath", () => {
    expect(
      buildPublicTournamentUrl(ORIGIN, "my-tournament", "/players")
    ).toBe("https://example.test/public/tournaments/my-tournament/players");
  });

  it("falls back to id when slug is null/undefined/empty", () => {
    expect(buildPublicTournamentUrl(ORIGIN, "", "/pairings", "abc-id")).toBe(
      "https://example.test/public/tournaments/abc-id/pairings"
    );
    expect(
      buildPublicTournamentUrl(ORIGIN, null as unknown as string, "", "abc-id")
    ).toBe("https://example.test/public/tournaments/abc-id");
  });

  it("strips a trailing slash from origin", () => {
    expect(
      buildPublicTournamentUrl("https://example.test/", "slug")
    ).toBe("https://example.test/public/tournaments/slug");
  });

  it("normalises a subPath that doesn't start with a slash", () => {
    expect(
      buildPublicTournamentUrl(ORIGIN, "slug", "crosstable")
    ).toBe("https://example.test/public/tournaments/slug/crosstable");
  });

  it("rejects subPaths that look like protocol-relative URLs", () => {
    expect(() =>
      buildPublicTournamentUrl(ORIGIN, "slug", "//evil.test")
    ).toThrow();
  });
});

describe("publicSubpathFor", () => {
  it("maps known surfaces to canonical public sub-paths", () => {
    expect(publicSubpathFor("standings")).toBe("");
    expect(publicSubpathFor("pairings")).toBe("/pairings");
    expect(publicSubpathFor("players")).toBe("/players");
    expect(publicSubpathFor("crosstable")).toBe("/crosstable");
    expect(publicSubpathFor("registrations")).toBe("/register");
    expect(publicSubpathFor("check-in")).toBe("");
    expect(publicSubpathFor("reports")).toBe("/crosstable");
  });
});

describe("dashboardSubpathForPublicTab", () => {
  it("maps every public ChromeTab to its dashboard twin", () => {
    expect(dashboardSubpathForPublicTab("standings")).toBe("/standings");
    expect(dashboardSubpathForPublicTab("pairings")).toBe("/pairings");
    expect(dashboardSubpathForPublicTab("crosstable")).toBe("/standings");
    expect(dashboardSubpathForPublicTab("players")).toBe("/players");
    expect(dashboardSubpathForPublicTab("activity")).toBe("/activity");
    expect(dashboardSubpathForPublicTab("photos")).toBe("/media");
    expect(dashboardSubpathForPublicTab("register")).toBe("/registrations");
    expect(dashboardSubpathForPublicTab("games")).toBe("/broadcast");
    expect(dashboardSubpathForPublicTab("bracket")).toBe("/pairings");
    expect(dashboardSubpathForPublicTab("description")).toBe("/edit");
  });

  it("unknown / counterpart-less tabs land on the overview", () => {
    expect(dashboardSubpathForPublicTab("portal")).toBe("");
    expect(dashboardSubpathForPublicTab(undefined)).toBe("");
    expect(dashboardSubpathForPublicTab("__proto__")).toBe("");
    expect(dashboardSubpathForPublicTab("../../etc")).toBe("");
  });
});

describe("publicSubpathForDashboardSegment", () => {
  it("maps dashboard segments to their public twins", () => {
    expect(publicSubpathForDashboardSegment("standings")).toBe("");
    expect(publicSubpathForDashboardSegment("pairings")).toBe("/pairings");
    expect(publicSubpathForDashboardSegment("players")).toBe("/players");
    expect(publicSubpathForDashboardSegment("media")).toBe("/photos");
    expect(publicSubpathForDashboardSegment("broadcast")).toBe("/games");
    expect(publicSubpathForDashboardSegment("registrations")).toBe("/register");
    expect(publicSubpathForDashboardSegment("reports")).toBe("/crosstable");
  });

  it("segments without a public twin land on the public landing page", () => {
    for (const seg of ["edit", "backups", "check-in", "teams", undefined]) {
      expect(publicSubpathForDashboardSegment(seg)).toBe("");
    }
  });
});

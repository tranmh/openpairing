import { describe, it, expect } from "vitest";
import { resolveSiblingHref, tabSubpath } from "../sibling-href";
import { getTournamentTabs } from "@/lib/nav/tournament-tabs";
import { getPublicTabPaths } from "@/lib/public/public-tabs";

const dashPaths = (type: string, readOnly = false) =>
  getTournamentTabs({
    tournamentType: type,
    registrationOpen: false,
    checkInEnabled: false,
    canAccessConfig: !readOnly,
    readOnly,
  }).map((t) => t.path);

const SWISS_DASH = dashPaths("SWISS");

describe("tabSubpath", () => {
  it("returns '' for the base itself, with or without trailing slash", () => {
    expect(tabSubpath("/tournaments/a", "/tournaments/a")).toBe("");
    expect(tabSubpath("/tournaments/a/", "/tournaments/a")).toBe("");
  });

  it("returns the first segment only", () => {
    expect(tabSubpath("/tournaments/a/players/p1", "/tournaments/a")).toBe("/players");
  });

  it("returns null when the pathname is not under the base", () => {
    expect(tabSubpath("/tournaments/ab/pairings", "/tournaments/a")).toBeNull();
    expect(tabSubpath("/events", "/tournaments/a")).toBeNull();
  });

  it("accepts several base aliases (public slug + id)", () => {
    expect(
      tabSubpath("/public/tournaments/t1/pairings", [
        "/public/tournaments/spring-open",
        "/public/tournaments/t1",
      ]),
    ).toBe("/pairings");
  });
});

describe("resolveSiblingHref", () => {
  it("keeps the tab-level sub-page when the sibling has it", () => {
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/a/pairings",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/b/pairings");
  });

  it("links the overview from the overview", () => {
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/a",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/b");
  });

  it("drops deeper id segments (tournament-scoped ids do not exist in the sibling)", () => {
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/a/players/player-123",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/b/players");
  });

  it("drops the query string and hash", () => {
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/a/pairings?round=3#board-2",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/b/pairings");
  });

  it("falls back to the overview when the sibling lacks the tab (team → individual)", () => {
    const from = "/tournaments/team/teams";
    expect(dashPaths("SWISS_TEAM")).toContain("/teams");
    expect(
      resolveSiblingHref({
        pathname: from,
        currentBase: "/tournaments/team",
        siblingBase: "/tournaments/indiv",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/indiv");
  });

  it("keeps /teams between two team siblings", () => {
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/t1/teams",
        currentBase: "/tournaments/t1",
        siblingBase: "/tournaments/t2",
        siblingPaths: dashPaths("RR_TEAM"),
      }),
    ).toBe("/tournaments/t2/teams");
  });

  it("falls back to the overview for a tab the read-only viewer does not get", () => {
    expect(dashPaths("SWISS", true)).not.toContain("/activity");
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/a/activity",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: dashPaths("SWISS", true),
      }),
    ).toBe("/tournaments/b");
  });

  it("falls back to the overview for a non-tab sub-page", () => {
    expect(
      resolveSiblingHref({
        pathname: "/tournaments/a/results",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/b");
  });

  it("falls back to the overview when the pathname is outside the current base", () => {
    expect(
      resolveSiblingHref({
        pathname: "/something/else/pairings",
        currentBase: "/tournaments/a",
        siblingBase: "/tournaments/b",
        siblingPaths: SWISS_DASH,
      }),
    ).toBe("/tournaments/b");
  });

  describe("public surface", () => {
    const swissPublic = getPublicTabPaths({
      type: "SWISS",
      registrationOpen: false,
      hasBroadcastGames: false,
      hasPhotos: false,
    });
    const koPublic = getPublicTabPaths({
      type: "KNOCKOUT",
      registrationOpen: false,
      hasBroadcastGames: false,
      hasPhotos: false,
    });

    it("keeps /pairings, reached via the id alias", () => {
      expect(
        resolveSiblingHref({
          pathname: "/public/tournaments/t1/pairings",
          currentBase: ["/public/tournaments/spring", "/public/tournaments/t1"],
          siblingBase: "/public/tournaments/autumn",
          siblingPaths: swissPublic,
        }),
      ).toBe("/public/tournaments/autumn/pairings");
    });

    it("KO /bracket → Swiss sibling overview (bracket would 404)", () => {
      expect(
        resolveSiblingHref({
          pathname: "/public/tournaments/ko/bracket",
          currentBase: "/public/tournaments/ko",
          siblingBase: "/public/tournaments/swiss",
          siblingPaths: swissPublic,
        }),
      ).toBe("/public/tournaments/swiss");
    });

    it("Swiss /crosstable → KO sibling overview", () => {
      expect(
        resolveSiblingHref({
          pathname: "/public/tournaments/swiss/crosstable",
          currentBase: "/public/tournaments/swiss",
          siblingBase: "/public/tournaments/ko",
          siblingPaths: koPublic,
        }),
      ).toBe("/public/tournaments/ko");
    });

    it("/portal/access → sibling /portal", () => {
      expect(
        resolveSiblingHref({
          pathname: "/public/tournaments/a/portal/access",
          currentBase: "/public/tournaments/a",
          siblingBase: "/public/tournaments/b",
          siblingPaths: swissPublic,
        }),
      ).toBe("/public/tournaments/b/portal");
    });
  });
});

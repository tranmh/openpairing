import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * The public standings page (`page.tsx`) had a single prior test
 * (render-sanitize.test.ts — HTML-sanitization at the render boundary only).
 * Three pieces of its own composition logic were completely unpinned:
 *
 *  - the ?view= dispatch (resolveStandingsView) — "description" vs. default
 *    "standings", and what falls back to which;
 *  - the locale-aware description resolution (resolveDescriptionBody /
 *    tournamentHasDescription) — DE prefers descriptionDe, falling back to
 *    descriptionEn, and vice versa, with a hard-empty fallback for a
 *    tournament with neither;
 *  - the "no completed rounds yet" empty state, and — as an H4 mutation-probe
 *    guard — that it returns BEFORE calling calculateStandings at all (a
 *    tournament with zero completed rounds has no meaningful standings to
 *    compute; a mutant that dropped the early return would just render an
 *    all-zero table, but it would also mean every unstarted tournament's
 *    public page pays for a wasted tiebreak calculation on every hit).
 *
 * All heavy DB/tiebreak dependencies are mocked; access-control / notFound
 * resolution is `loadChromeData`'s territory (already covered by
 * src/lib/public/__tests__/chrome-data.test.ts) so it's mocked here as a
 * pure pass-through.
 */

const mockLoadChromeData = vi.fn();
vi.mock("@/components/survey/survey-card", () => ({ SurveyCard: () => null }));
vi.mock("@/lib/public/chrome-data", () => ({
  loadChromeData: (...a: unknown[]) => mockLoadChromeData(...a),
}));

const mockCalculateStandings = vi.fn();
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: (...a: unknown[]) => mockCalculateStandings(...a),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(async () => ({ rows: [], tiebreakColumns: [] })),
}));
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: vi.fn(async () => ({ groups: [] })),
}));

const mockCategoryConfigFindMany = vi.fn();
const mockRoundFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    categoryConfig: {
      findMany: (...a: unknown[]) => mockCategoryConfigFindMany(...a),
      findUnique: vi.fn(async () => null),
    },
    round: {
      findMany: (...a: unknown[]) => mockRoundFindMany(...a),
    },
    player: {
      findMany: vi.fn(async () => []),
    },
    team: {
      findMany: vi.fn(async () => []),
    },
    // Stage pipeline (Phase 10). An empty list is a SINGLE-stage tournament as far
    // as `loadPublicStagePipeline` is concerned, so the page must render exactly
    // what it rendered before the pipeline existed — which is what these
    // assertions have always checked.
    stage: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
    },
    stageGroup: {
      findMany: vi.fn(async () => []),
    },
    stageSlot: {
      findMany: vi.fn(async () => []),
    },
  },
}));

import PublicStandingsPage from "../page";
import { getLocale } from "next-intl/server";

/**
 * There is no React renderer in this repo (no jsdom/testing-library), so
 * calling `PublicStandingsPage(...)` only builds the top-level element tree
 * — nested async Server "components" like `IndividualStandingsTable` are
 * referenced as `{ type: <fn>, props }` but never invoked, exactly like
 * `Navbar`/`LandingHero` elsewhere in this batch's tests. To actually
 * exercise what happens *inside* one of those nested async functions (e.g.
 * whether it calls calculateStandings), find its element node and invoke
 * `el.type(el.props)` directly — a plain async function call, nothing
 * React-specific about it.
 */
function findByTypeName(node: unknown, name: string): { type: CallableFunction; props: Record<string, unknown> } | undefined {
  if (!node || typeof node !== "object") return undefined;
  const el = node as { type?: unknown; props?: { children?: unknown } };
  if (typeof el.type === "function" && el.type.name === name) {
    return el as { type: CallableFunction; props: Record<string, unknown> };
  }
  const children = el.props?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findByTypeName(child, name);
      if (found) return found;
    }
    return undefined;
  }
  if (children) return findByTypeName(children, name);
  return undefined;
}

function baseTournament(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    type: "SWISS",
    sortingDisplay: "ELO",
    descriptionDe: null,
    descriptionEn: null,
    organizer: null,
    chiefArbiter: null,
    director: null,
    federation: null,
    location: null,
    timeControl: null,
    timeControlType: "STANDARD",
    ratedFide: false,
    ratedNational: false,
    rounds: 7,
    remarks: null,
    ...overrides,
  };
}

function baseChrome(tournamentOverrides: Record<string, unknown> = {}) {
  return {
    tournament: baseTournament(tournamentOverrides),
    basePath: "/public/tournaments/t1",
    currentRound: undefined,
    roundsPlayed: 0,
    event: null,
    editHref: undefined,
    playerCount: 0,
    hasBroadcastGames: false,
  };
}

function callPage(searchParams: Record<string, string | undefined> = {}) {
  return PublicStandingsPage({
    params: Promise.resolve({ slugOrId: "t1" }),
    searchParams: Promise.resolve(searchParams),
  }) as Promise<ReactElement>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCategoryConfigFindMany.mockResolvedValue([]);
  mockRoundFindMany.mockResolvedValue([]);
  mockCalculateStandings.mockResolvedValue({
    rows: [],
    tiebreakColumns: [],
    ratingPreviewOrder: ["elo", "dwz"],
  });
});

describe("PublicStandingsPage — ?view= dispatch", () => {
  it("defaults to the standings view (chrome activeTab) when no ?view= is given", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    const el = await callPage();
    const chrome = findByTypeName(el, "PublicTournamentChrome");
    expect(chrome!.props.activeTab).toBe("standings");
  });

  it("?view=description switches the active tab to description", async () => {
    mockLoadChromeData.mockResolvedValue(
      baseChrome({ descriptionEn: "Some description" }),
    );
    const el = await callPage({ view: "description" });
    const chrome = findByTypeName(el, "PublicTournamentChrome");
    expect(chrome!.props.activeTab).toBe("description");
  });

  it("an unrecognized ?view= value falls back to standings, not a crash", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    const el = await callPage({ view: "bogus" });
    const chrome = findByTypeName(el, "PublicTournamentChrome");
    expect(chrome!.props.activeTab).toBe("standings");
  });
});

describe("PublicStandingsPage — locale-aware description resolution", () => {
  it("EN locale + descriptionEn set + ?view=description ⇒ renders TournamentDescription with the EN body", async () => {
    vi.mocked(getLocale).mockResolvedValueOnce("en");
    mockLoadChromeData.mockResolvedValue(
      baseChrome({ descriptionEn: "<p>English body</p>", descriptionDe: "<p>Deutsch</p>" }),
    );
    const el = await callPage({ view: "description" });
    const desc = findByTypeName(el, "TournamentDescription");
    expect(desc, "TournamentDescription not rendered").toBeDefined();
    const rendered = (await desc!.type(desc!.props)) as ReactElement<{
      dangerouslySetInnerHTML: { __html: string };
    }>;
    expect(rendered.props.dangerouslySetInnerHTML.__html).toContain("English body");
  });

  it("DE locale prefers descriptionDe over descriptionEn when both are set", async () => {
    vi.mocked(getLocale).mockResolvedValueOnce("de").mockResolvedValueOnce("de");
    mockLoadChromeData.mockResolvedValue(
      baseChrome({ descriptionEn: "<p>English body</p>", descriptionDe: "<p>Deutscher Text</p>" }),
    );
    const el = await callPage({ view: "description" });
    const desc = findByTypeName(el, "TournamentDescription");
    const rendered = (await desc!.type(desc!.props)) as ReactElement<{
      dangerouslySetInnerHTML: { __html: string };
    }>;
    expect(rendered.props.dangerouslySetInnerHTML.__html).toContain("Deutscher Text");
  });

  it("DE locale falls back to descriptionEn when descriptionDe is blank", async () => {
    vi.mocked(getLocale).mockResolvedValueOnce("de").mockResolvedValueOnce("de");
    mockLoadChromeData.mockResolvedValue(
      baseChrome({ descriptionEn: "<p>English body</p>", descriptionDe: "   " }),
    );
    const el = await callPage({ view: "description" });
    const desc = findByTypeName(el, "TournamentDescription");
    const rendered = (await desc!.type(desc!.props)) as ReactElement<{
      dangerouslySetInnerHTML: { __html: string };
    }>;
    expect(rendered.props.dangerouslySetInnerHTML.__html).toContain("English body");
  });

  it("?view=description with no description on either locale does not render TournamentDescription (falls back to standings content)", async () => {
    vi.mocked(getLocale).mockResolvedValueOnce("en");
    mockLoadChromeData.mockResolvedValue(baseChrome());
    const el = await callPage({ view: "description" });
    // The chrome tab still reflects the requested view...
    const chrome = findByTypeName(el, "PublicTournamentChrome");
    expect(chrome!.props.activeTab).toBe("description");
    // ...but with nothing to show, the content area falls back rather than
    // rendering an empty description block.
    const desc = findByTypeName(el, "TournamentDescription");
    expect(desc).toBeUndefined();
  });
});

describe("PublicStandingsPage — no completed rounds (empty state)", () => {
  it("does not call calculateStandings when there are zero completed rounds", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    mockRoundFindMany.mockResolvedValue([]);
    await callPage();
    expect(mockCalculateStandings).not.toHaveBeenCalled();
  });
});

describe("PublicStandingsPage — completed-rounds path calls the calculator", () => {
  it("selects the IndividualStandingsTable sub-tree, which calls calculateStandings for the latest completed round", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    mockRoundFindMany.mockResolvedValue([
      { roundNumber: 1 },
      { roundNumber: 2 },
    ]);
    const el = await callPage();
    const table = findByTypeName(el, "IndividualStandingsTable");
    expect(table, "IndividualStandingsTable element not found in tree").toBeDefined();
    expect(table!.props.round).toBe(2);
    await table!.type(table!.props);
    expect(mockCalculateStandings).toHaveBeenCalledTimes(1);
    expect(mockCalculateStandings).toHaveBeenCalledWith("t1", 2);
  });

  it("an explicit ?round= overrides the default (latest completed) round", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    mockRoundFindMany.mockResolvedValue([
      { roundNumber: 1 },
      { roundNumber: 2 },
      { roundNumber: 3 },
    ]);
    const el = await callPage({ round: "1" });
    const table = findByTypeName(el, "IndividualStandingsTable");
    expect(table!.props.round).toBe(1);
    await table!.type(table!.props);
    expect(mockCalculateStandings).toHaveBeenCalledWith("t1", 1);
  });
});

describe("PublicStandingsPage — category param validation (IDOR guard)", () => {
  it("ignores a category id that does not belong to this tournament's category list", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    mockRoundFindMany.mockResolvedValue([{ roundNumber: 1 }]);
    mockCategoryConfigFindMany.mockResolvedValue([{ id: "real-cat", name: "U18" }]);
    const el = await callPage({ category: "someone-elses-category-id" });
    const table = findByTypeName(el, "IndividualStandingsTable");
    expect(table!.props.categoryId).toBeUndefined();
    await table!.type(table!.props);
    // filterStandingsByCategory's lookup (categoryConfig.findUnique) must
    // never fire for an id outside this tournament's own category list.
    const dbModule = await import("@/lib/db");
    expect(dbModule.db.categoryConfig.findUnique).not.toHaveBeenCalled();
  });

  it("accepts a category id that IS in this tournament's category list", async () => {
    mockLoadChromeData.mockResolvedValue(baseChrome());
    mockRoundFindMany.mockResolvedValue([{ roundNumber: 1 }]);
    mockCategoryConfigFindMany.mockResolvedValue([{ id: "real-cat", name: "U18" }]);
    const el = await callPage({ category: "real-cat" });
    const table = findByTypeName(el, "IndividualStandingsTable");
    expect(table!.props.categoryId).toBe("real-cat");
    await table!.type(table!.props);
    const dbModule = await import("@/lib/db");
    expect(dbModule.db.categoryConfig.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "real-cat" } }),
    );
  });
});

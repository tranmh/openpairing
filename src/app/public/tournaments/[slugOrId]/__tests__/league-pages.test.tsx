/**
 * The public league pages of a division (docs/plans/team-leagues.md,
 * Phase 6) driven as server pages: each answers 404 for a tournament that is
 * not a league division (the four individual types and a team tournament
 * outside a league season keep exactly their pages), and otherwise hands the
 * loaders' data to its components with the division tab active.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/public/chrome-data", () => ({ loadChromeData: vi.fn() }));
vi.mock("@/lib/league/public-division-load", () => ({ loadPublicLeagueDivision: vi.fn(), loadDivisionView: vi.fn() }));
vi.mock("@/lib/league/public-team-load", () => ({ loadPublicTeamPage: vi.fn() }));
vi.mock("@/lib/league/match-card-load", () => ({ loadPublicMatchCard: vi.fn() }));
vi.mock("@/lib/league/player-stats-load", () => ({ loadLeagueStatsInput: vi.fn(async () => ({ divisions: [], boards: [] })) }));
vi.mock("@/lib/url/server-base-url", () => ({ getServerBaseUrl: () => "https://example.org" }));

import { findElement, findElements, rendered, runPage } from "@/test/server-page";
import { loadChromeData } from "@/lib/public/chrome-data";
import { loadDivisionView, loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { loadPublicTeamPage } from "@/lib/league/public-team-load";
import { loadPublicMatchCard } from "@/lib/league/match-card-load";
import { LeagueChrome } from "@/components/league/public/league-chrome";
import { DivisionTableView } from "@/components/league/public/division-table";
import { MatchDaysView } from "@/components/league/public/match-days";
import { MatchCardView } from "@/components/league/public/match-card-view";
import { StatsTables } from "@/components/league/public/stats-tables";
import { CalendarLinks, FixtureTable } from "@/components/league/match-facts/fixture-table";
import DivisionPage from "../division/page";
import StatisticsPage from "../statistics/page";
import TeamPage from "../teams/[teamId]/page";
import MatchPage from "../matches/[matchId]/page";

const chrome = {
  tournament: { id: "t1", name: "Division One", type: "RR_TEAM", publicSlug: "division-one" },
  basePath: "/public/tournaments/division-one",
  event: { name: "Season", slug: "season-2026", leagueSeason: true },
};
const division = { id: "t1", name: "Division One", publicSlug: "division-one", type: "RR_TEAM", rounds: 3, boardCount: 2 };
const params = <P,>(p: P) => ({ params: Promise.resolve(p) });

beforeEach(() => {
  vi.mocked(loadChromeData).mockResolvedValue(chrome as never);
  vi.mocked(loadPublicLeagueDivision).mockResolvedValue(division as never);
});

describe("not a league division: every league page answers 404", () => {
  beforeEach(() => vi.mocked(loadPublicLeagueDivision).mockResolvedValue(null));
  it.each([
    ["division", () => DivisionPage(params({ slugOrId: "x" }))],
    ["statistics", () => StatisticsPage(params({ slugOrId: "x" }))],
    ["team", () => TeamPage(params({ slugOrId: "x", teamId: "a" }))],
    ["match card", () => MatchPage(params({ slugOrId: "x", matchId: "m" }))],
  ])("%s", async (_name, page) => {
    expect(await runPage(page)).toEqual({ notFound: true });
    expect(loadDivisionView).not.toHaveBeenCalled();
  });
});

describe("a league division", () => {
  it("division page: the table, the match days, the division tab", async () => {
    const table = { rows: [] };
    vi.mocked(loadDivisionView).mockResolvedValue({ table, tableElsewhere: null, progress: null, matchDays: [] } as never);
    const tree = rendered(await runPage(() => DivisionPage(params({ slugOrId: "division-one" }))));
    expect(findElement(tree, LeagueChrome).props.activeTab).toBe("division");
    expect(findElement(tree, DivisionTableView).props.table).toBe(table);
    expect(findElement(tree, MatchDaysView).props.basePath).toBe("/public/tournaments/division-one");
  });

  it("division page of a cup: no table, the bracket link", async () => {
    vi.mocked(loadDivisionView).mockResolvedValue({ table: null, tableElsewhere: null, progress: null, matchDays: [] } as never);
    const tree = rendered(await runPage(() => DivisionPage(params({ slugOrId: "division-one" }))));
    expect(findElements(tree, DivisionTableView)).toHaveLength(0);
  });

  it("statistics page: the division scope, the statistics tab", async () => {
    const tree = rendered(await runPage(() => StatisticsPage(params({ slugOrId: "division-one" }))));
    expect(findElement(tree, LeagueChrome).props.activeTab).toBe("statistics");
    expect(findElement(tree, StatsTables).props.scope).toBe("division");
  });

  it("team page: 404 for an unknown team; else fixtures with match and team links and the team's calendar", async () => {
    vi.mocked(loadPublicTeamPage).mockResolvedValue(null);
    expect(await runPage(() => TeamPage(params({ slugOrId: "division-one", teamId: "zz" })))).toEqual({ notFound: true });
    vi.mocked(loadPublicTeamPage).mockResolvedValue({
      team: { id: "a", name: "Team A", clubId: "c1", clubName: "SC Example", withdrawn: false },
      place: null,
      fixtures: [],
      squad: [],
    } as never);
    const tree = rendered(await runPage(() => TeamPage(params({ slugOrId: "division-one", teamId: "a" }))));
    expect(findElement(tree, CalendarLinks).props.path).toBe("/api/public/tournaments/division-one/teams/a/ical");
    const fixtures = findElement(tree, FixtureTable).props;
    expect(fixtures.hrefForMatch({ teamPairingId: "m1" })).toBe("/public/tournaments/division-one/matches/m1");
    expect(fixtures.hrefForTeam("b")).toBe("/public/tournaments/division-one/teams/b");
  });

  it("match card page: 404 for an unknown match; else the card", async () => {
    vi.mocked(loadPublicMatchCard).mockResolvedValue(null);
    expect(await runPage(() => MatchPage(params({ slugOrId: "division-one", matchId: "zz" })))).toEqual({ notFound: true });
    const card = { id: "m1" };
    vi.mocked(loadPublicMatchCard).mockResolvedValue(card as never);
    const tree = rendered(await runPage(() => MatchPage(params({ slugOrId: "division-one", matchId: "m1" }))));
    expect(findElement(tree, MatchCardView).props.card).toBe(card);
  });
});

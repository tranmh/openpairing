/**
 * The public league components (docs/plans/team-leagues.md, Phase 6),
 * rendered for real (`prerender`, async server components awaited) with the
 * English bundle: the division table with zones, tiebreak names and notes,
 * the match card by its marks and the lineup rule, the statistics with the
 * counting rules, the Ligenplan, the match days and their empty states.
 */
import { describe, expect, it, vi } from "vitest";
import en from "../../../../../messages/en.json";

vi.mock("next/link", async () => ({ default: (await import("@/test/report-page-harness")).LinkStub }));
vi.mock("next-intl/server", async () => {
  const { bundleTranslator } = await import("@/test/bundle-translator");
  const bundle = (await import("../../../../../messages/en.json")).default as Record<string, unknown>;
  return {
    getTranslations: async (arg?: string | { namespace?: string }) => {
      const t = bundleTranslator(bundle, typeof arg === "string" ? arg : arg?.namespace);
      return (key: string, values?: Record<string, string | number>) => {
        try {
          return t(key, values);
        } catch {
          // ICU plurals are not formatted by the test translator: the raw message is enough here.
          return `[${key}]`;
        }
      };
    },
    getFormatter: async () => ({ dateTime: (d: Date) => d.toISOString().slice(0, 10) }),
    getLocale: async () => "en",
  };
});

const { renderPage } = await import("@/test/report-page-harness");
const { DivisionTableView } = await import("../division-table");
const { MatchCardView } = await import("../match-card-view");
const { StatsTables } = await import("../stats-tables");
const { SeasonLigenplan } = await import("../season-ligenplan");
const { MatchDaysView } = await import("../match-days");
import type { DivisionTable } from "@/lib/league/public-division-load";
import type { MatchCard } from "@/lib/league/match-card";
import type { StatsViewJson } from "@/lib/league/player-stats-view";

void en;

const row = (rank: number, teamId: string, name: string, mp: number, extra: Partial<DivisionTable["rows"][number]> = {}) => ({
  rank,
  teamId,
  name,
  clubId: null,
  averageRating: 1600,
  matchPoints: mp,
  gamePoints: mp * 1.5,
  tiebreaks: [mp * 2],
  withdrawn: false,
  deducted: false,
  zone: null,
  cells: null,
  ...extra,
});

const table: DivisionTable = {
  afterRound: 2,
  roundsCounted: 2,
  totalRounds: 3,
  tiebreakColumns: [{ type: "TEAM_BUCHHOLZ", abbreviation: "BH" }],
  rows: [
    row(1, "a", "Team A", 4, { zone: { zone: "PROMOTION", undecided: false } }),
    row(2, "b", "Team B", 2, { deducted: true }),
    row(3, "c", "Team C", 0, { zone: { zone: "RELEGATION", undecided: false }, withdrawn: true }),
  ],
  notes: [{ key: "withdrawnLast" } as never],
  zonesShown: true,
  crosstable: false,
} as unknown as DivisionTable;

const card = (over: Partial<MatchCard> = {}): MatchCard =>
  ({
    id: "m1",
    roundNumber: 2,
    home: { id: "a", name: "Team A", clubId: "c1", clubName: "SC Example" },
    away: { id: "b", name: "Team B", clubId: null, clubName: null },
    homeScore: 1.5,
    awayScore: 0.5,
    decided: true,
    report: null,
    official: false,
    lineupsPublic: true,
    boards: [
      {
        board: 1,
        home: { playerId: "p1", name: "Ada Home", title: "FM", rating: 2200 },
        away: { playerId: "p2", name: "Bo Away", title: null, rating: 1900 },
        homeColor: "white",
        result: "WHITE_WIN",
        officialResult: null,
        homePoints: 1,
        awayPoints: 0,
        forfeit: false,
      },
      {
        board: 2,
        home: { playerId: "p3", name: "Cy Home", title: null, rating: 1800 },
        away: null,
        homeColor: "black",
        result: "WHITE_FORFEIT",
        officialResult: null,
        homePoints: 0.5,
        awayPoints: 0.5,
        forfeit: true,
      },
    ],
    facts: { at: "2026-10-04T12:00:00.000Z", venue: { number: 1, name: "Club hall", address: "Main street 1" }, central: false, postponed: false, postponedFrom: null, clubRemark: "Entrance at the back", directorRemark: null },
    ...over,
  }) as unknown as MatchCard;

describe("DivisionTableView", () => {
  it("shows ranks with zones, the tiebreak column with its name, the deduction mark, the legends and the notes", async () => {
    const html = await renderPage(<DivisionTableView table={table} basePath="/public/tournaments/d1" />);
    expect(html).toContain("after round 2 of 3");
    expect(html).toContain('href="/public/tournaments/d1/teams/a"');
    expect(html).toContain('data-zone="PROMOTION"');
    expect(html).toContain('data-zone="RELEGATION"');
    expect(html).toContain('data-testid="zone-legend"');
    expect(html).toContain('data-testid="tiebreak-legend"');
    expect(html).toContain("BucT = ");
    expect(html).toContain('data-testid="deduction-mark"');
    expect(html).toContain('data-testid="league-table-notes"');
  });

  it("an empty division says so", async () => {
    const html = await renderPage(<DivisionTableView table={{ ...table, rows: [] }} basePath="/x" />);
    expect(html).toContain(en.leaguePublic.noTeams);
  });
});

describe("MatchCardView", () => {
  it("a decided match: score, venue, club remark, boards with titles, ratings, colours and the forfeit", async () => {
    const html = await renderPage(<MatchCardView card={card()} basePath="/public/tournaments/d1" />);
    expect(html).toContain("1.5 : 0.5");
    expect(html).toContain("Club hall, Main street 1");
    expect(html).toContain("Entrance at the back");
    expect(html).toContain("FM");
    expect(html).toContain("2200");
    expect(html).toContain(en.leaguePublic.forfeit);
    expect(html).toContain(en.leaguePublic.homeWhite);
    expect(html).not.toContain('data-testid="match-card-unconfirmed"');
  });

  it("an unconfirmed result is marked; an official score names the played result", async () => {
    const boards = card().boards.map((b, i) => (i === 0 ? { ...b, officialResult: "BLACK_WIN_FORFEIT" as const } : b));
    const html = await renderPage(<MatchCardView card={card({ report: "unconfirmed", official: true, boards })} basePath="/x" />);
    expect(html).toContain('data-testid="match-card-unconfirmed"');
    expect(html).toContain('data-testid="match-card-official"');
    expect(html).toContain('data-testid="board-official"');
  });

  it("a held result: awaiting approval, no score, no names", async () => {
    const boards = card().boards.map((b) => ({ ...b, home: null, away: null, result: null, homePoints: null, awayPoints: null, forfeit: false }));
    const html = await renderPage(
      <MatchCardView card={card({ report: "held", homeScore: null, awayScore: null, lineupsPublic: false, boards })} basePath="/x" />,
    );
    expect(html).toContain('data-testid="match-card-held"');
    expect(html).toContain('data-testid="match-card-lineups-hidden"');
    expect(html).not.toContain("Ada Home");
    expect(html).not.toContain("1.5 : 0.5");
  });

  it("no boards yet: the lineups are pending", async () => {
    const html = await renderPage(<MatchCardView card={card({ boards: [], decided: false, homeScore: 0, awayScore: 0 })} basePath="/x" />);
    expect(html).toContain(en.leaguePublic.lineupsPending);
  });
});

const stats: StatsViewJson = {
  minGames: 2,
  roundsCounted: 3,
  minGamesSet: false,
  topScorers: [
    { rank: 1, playerIds: ["p1"], name: "Ada Home", title: "FM", rating: 2200, teams: [{ id: "a", name: "Team A", tournamentId: "d1", clubId: null }], games: 3, points: 2.5, percentage: 83.3, forfeitWins: 1, forfeitLosses: 0, forfeitDraws: 1, appearances: 4, boards: [1], performance: 2310, official: true },
  ],
  bestPercentage: [],
  perBoard: [{ board: 1, entries: [{ rank: 1, playerId: "p1", name: "Ada Home", title: "FM", rating: 2200, teamId: "a", teamName: "Team A", games: 3, points: 2.5, percentage: 83.3 }] }],
  officialBoards: 1,
  struckBoards: 0,
};

describe("StatsTables", () => {
  it("top scorers with team link, the official mark, the minimum games and the counting rules", async () => {
    const html = await renderPage(<StatsTables stats={stats} scope="division" teamHref={(t) => `/public/tournaments/d1/teams/${t.id}`} />);
    expect(html).toContain('data-testid="top-scorers"');
    expect(html).toContain('href="/public/tournaments/d1/teams/a"');
    expect(html).toContain("2310");
    expect(html).toContain("†");
    expect(html).toContain('data-testid="best-percentage-empty"');
    expect(html).toContain('data-testid="per-board"');
    expect(html).toContain(en.leaguePublic.statsRuleForfeits);
    expect(html).not.toContain(en.leaguePublic.statsRuleSeason);
    // Review m6: a drawn forfeit is shown, not only counted.
    expect(html).toContain("+1 / =1 / −0");
  });

  it("a paged season list: previous / next with the page addresses (review m3)", async () => {
    const { perBoard: _perBoard, ...season } = stats;
    void _perBoard;
    const pages = {
      topScorers: { page: 2, pageSize: 50, total: 120, totalPages: 3 },
      bestPercentage: { page: 1, pageSize: 50, total: 10, totalPages: 1 },
    };
    const html = await renderPage(
      <StatsTables stats={{ ...season, pages }} scope="season" pageHref={(list, page) => `/s?${list}=${page}`} />,
    );
    expect(html).toContain('data-testid="top-scorers-pager"');
    expect(html).toContain('href="/s?topScorers=1"');
    expect(html).toContain('href="/s?topScorers=3"');
    expect(html).not.toContain('data-testid="best-percentage-pager"');
  });

  it("a season scope: no best-per-board table, the season rule in the footnote", async () => {
    const { perBoard: _perBoard, ...season } = stats;
    void _perBoard;
    const html = await renderPage(<StatsTables stats={season} scope="season" />);
    expect(html).not.toContain('data-testid="per-board"');
    expect(html).toContain(en.leaguePublic.statsRuleSeason);
  });
});

describe("SeasonLigenplan and MatchDaysView", () => {
  it("the tree: leader, rounds, next match day, promotion and relegation links", async () => {
    const top = {
      id: "d1", name: "Oberliga", key: "oberliga", type: "RR_TEAM", leagueLevel: 1, leaders: [{ teamId: "a", name: "Team A" }],
      roundsCounted: 2, totalRounds: 9, nextMatchDay: "2026-11-01T12:00:00.000Z", promotionTo: null,
      relegationTo: [{ id: "d2", name: "Verbandsliga", key: "verbandsliga" }], promotionSlots: 1, relegationSlots: 2, status: "IN_PROGRESS",
      tableWhere: "division" as const,
    };
    const below = { ...top, id: "d2", name: "Verbandsliga", key: "verbandsliga", leagueLevel: 2, leaders: [], relegationTo: [], promotionTo: { id: "d1", name: "Oberliga", key: "oberliga" }, nextMatchDay: null };
    const html = await renderPage(<SeasonLigenplan tree={[{ division: top, children: [{ division: below, children: [] }] }]} statisticsHref="/public/events/s/statistics" />);
    expect(html).toContain('href="/public/tournaments/oberliga/division"');
    expect(html).toContain("Leader: Team A");
    expect(html).toContain("2 of 9 rounds");
    expect(html).toContain("next match day: 2026-11-01");
    expect(html).toContain('data-testid="ligenplan-relegation"');
    expect(html).toContain('data-testid="ligenplan-promotion"');
    expect(html).toContain(en.leaguePublic.noLeader);
    expect(html).toContain('href="/public/events/s/statistics"');
  });

  it("a division whose table lives in groups: no leader, a link to its tables (review M2)", async () => {
    const grouped = {
      id: "d3", name: "Pokal", key: "pokal", type: "RR_TEAM", leagueLevel: 1, leaders: [], roundsCounted: 1, totalRounds: 3,
      nextMatchDay: null, promotionTo: null, relegationTo: [], promotionSlots: 0, relegationSlots: 0, status: "IN_PROGRESS",
      tableWhere: "groups" as const,
    };
    const html = await renderPage(<SeasonLigenplan tree={[{ division: grouped, children: [] }]} statisticsHref="/public/events/s/statistics" />);
    expect(html).toContain(en.leaguePublic.tableInGroupsShort);
    expect(html).toContain('href="/public/tournaments/pokal"');
    expect(html).not.toContain(en.leaguePublic.noLeader);
  });

  it("no match day yet: the empty state", async () => {
    const html = await renderPage(<MatchDaysView matchDays={[]} basePath="/x" />);
    expect(html).toContain(en.leaguePublic.noMatchDays);
  });
});

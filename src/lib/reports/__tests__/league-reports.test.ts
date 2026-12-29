/**
 * Team leagues, Phase 6: the data of the league reports (top scorers, team
 * season sheets) — the director's view of the statistics loader
 * (`loadLeagueStatsInput(…, { view: "director" })`: an unreleased captain
 * result counts there and is counted as unconfirmed, the public view holds it
 * back), the season sheet's fixtures and squad, and the footnotes.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({
  division: null as Record<string, unknown> | null,
  rounds: [] as Record<string, unknown>[],
  teams: [] as Record<string, unknown>[],
  fixtures: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findMany: vi.fn(async () => (store.division ? [store.division] : [])) },
    round: { findMany: vi.fn(async () => store.rounds) },
    teamMember: { findMany: vi.fn(async () => []) },
    team: { findMany: vi.fn(async () => store.teams) },
  },
}));
vi.mock("@/lib/tiebreak/struck-teams", () => ({ loadStruckTeamIds: vi.fn(async () => new Set<string>()) }));
vi.mock("@/lib/league/fixtures-load", () => ({ loadTournamentFixtures: vi.fn(async () => store.fixtures) }));

import { loadLeagueStatsInput } from "@/lib/league/player-stats-load";
import {
  isLeagueDivisionReport,
  leagueReportNotes,
  loadLeagueTeamSeason,
  loadLeagueTopScorers,
  minGamesNote,
} from "../league-reports";

const player = (id: string, name: string, rating: number) => ({
  id,
  name,
  title: null,
  ratingNational: rating,
  ratingInternational: 0,
  profileConsent: null,
  squadEntryId: null,
  birthDate: null,
  userId: null,
  fideId: null,
  nationalId: null,
  pkz: null,
  dwzIndex: null,
  email: null,
});
const P = {
  a1: player("a1", "Anna", 1900),
  a2: player("a2", "Arno", 1800),
  s1: player("s1", "Sepp", 1700), // sat for Adler without being on its roster
  b1: player("b1", "Berta", 1850),
  b2: player("b2", "Bodo", 1750),
};

const board = (n: number, white: ReturnType<typeof player>, black: ReturnType<typeof player>, result: string, whiteIsHome: boolean) => ({
  boardNumber: n,
  result,
  officialResult: null,
  whiteIsHome,
  whitePlayerId: white.id,
  blackPlayerId: black.id,
  whitePlayer: white,
  blackPlayer: black,
});

beforeEach(() => {
  store.division = {
    id: "d1",
    name: "Landesliga",
    publicSlug: null,
    type: "RR_TEAM",
    boardCount: 2,
    rounds: 3,
    sortingDisplay: "NATIONAL_RATING",
    // Captain results are not released before the director's approval.
    leagueReleaseResults: false,
    leagueStatsMinGames: null,
    leagueStrikeWithdrawnPercent: null,
    event: { kind: "LEAGUE_SEASON" },
    teams: [
      { id: "A", name: "Adler", active: true, leagueClubId: null },
      { id: "B", name: "Baeren", active: true, leagueClubId: null },
    ],
  };
  store.rounds = [
    {
      tournamentId: "d1",
      roundNumber: 1,
      status: "COMPLETED",
      stage: null,
      teamPairings: [
        {
          id: "m1",
          homeTeamId: "A",
          awayTeamId: "B",
          reportStatus: "APPROVED",
          boardPairings: [board(1, P.a1, P.b1, "WHITE_WIN", true), board(2, P.b2, P.a2, "DRAW", false)],
        },
      ],
    },
    {
      // A round under way: its match entered by a captain, not approved yet.
      tournamentId: "d1",
      roundNumber: 2,
      status: "IN_PROGRESS",
      stage: null,
      teamPairings: [
        {
          id: "m2",
          homeTeamId: "B",
          awayTeamId: "A",
          reportStatus: "ENTERED",
          boardPairings: [board(1, P.b1, P.a1, "BLACK_WIN", true), board(2, P.s1, P.b2, "WHITE_WIN", false)],
        },
      ],
    },
  ];
  store.teams = [
    {
      id: "A",
      name: "Adler",
      active: true,
      leagueClub: { name: "SK Adler" },
      members: [
        { boardNumber: 1, player: { id: "a1", name: "Anna", title: "FM", ratingNational: 1900, ratingInternational: 0, active: true } },
        { boardNumber: 2, player: { id: "a2", name: "Arno", title: null, ratingNational: 1800, ratingInternational: 0, active: true } },
        { boardNumber: 3, player: { id: "a3", name: "Alma", title: null, ratingNational: 0, ratingInternational: 0, active: false } },
      ],
    },
    { id: "B", name: "Baeren", active: false, leagueClub: null, members: [] },
  ];
  const facts = (at: Date | null, extra: Record<string, unknown> = {}) => ({
    at,
    dateSource: null,
    venue: null,
    venueId: null,
    venueSource: null,
    hostClubId: null,
    central: false,
    postponed: false,
    postponedFrom: null,
    clubRemark: null,
    directorRemark: null,
    sequence: 0,
    ...extra,
  });
  const team = (id: string, name: string) => ({ id, name, leagueClubId: null });
  store.fixtures = [
    {
      teamPairingId: "m1",
      tournamentId: "d1",
      tournamentName: "Landesliga",
      roundNumber: 1,
      home: team("A", "Adler"),
      away: team("B", "Baeren"),
      homeScore: 1.5,
      awayScore: 0.5,
      decided: true,
      facts: facts(new Date("2026-10-04T12:00:00Z"), { venue: { number: 1, name: "Clubheim", address: "Hauptstr. 1" } }),
      reportStatus: "APPROVED",
    },
    {
      teamPairingId: "m2",
      tournamentId: "d1",
      tournamentName: "Landesliga",
      roundNumber: 2,
      home: team("B", "Baeren"),
      away: team("A", "Adler"),
      homeScore: 0,
      awayScore: 2,
      decided: true,
      facts: facts(null, { postponed: true }),
      reportStatus: "ENTERED",
    },
    {
      teamPairingId: "m3",
      tournamentId: "d1",
      tournamentName: "Landesliga",
      roundNumber: 3,
      home: team("A", "Adler"),
      away: null,
      homeScore: 2,
      awayScore: 0,
      decided: true,
      facts: facts(null),
    },
  ];
});

describe("loadLeagueStatsInput: the public view and the director's view", () => {
  test("public (default): the unreleased captain result is held back", async () => {
    const input = await loadLeagueStatsInput(["d1"]);
    expect(input.boards.map((b) => b.teamPairingId)).toEqual(["m1", "m1"]);
    expect(input.divisions[0]).toMatchObject({ roundsCounted: 1, unconfirmedMatches: 0 });
  });

  test("director: every entered result counts, the captain's counted as unconfirmed", async () => {
    const input = await loadLeagueStatsInput(["d1"], { view: "director" });
    expect(input.boards.map((b) => b.teamPairingId)).toEqual(["m1", "m1", "m2", "m2"]);
    expect(input.divisions[0]).toMatchObject({ roundsCounted: 2, unconfirmedMatches: 1 });
  });

  test("released results: the public view counts the captain's result too (marked unconfirmed)", async () => {
    store.division!.leagueReleaseResults = true;
    const input = await loadLeagueStatsInput(["d1"]);
    expect(input.boards).toHaveLength(4);
    expect(input.divisions[0].unconfirmedMatches).toBe(1);
  });
});

describe("loadLeagueTopScorers", () => {
  test("the director's view: Anna 2 / 2 on top, the unconfirmed match counted", async () => {
    const data = await loadLeagueTopScorers("d1");
    expect(data.unconfirmedMatches).toBe(1);
    expect(data.stats.topScorers.map((l) => [l.rank, l.name, l.games, l.points])).toEqual([
      [1, "Anna", 2, 2],
      [2, "Sepp", 1, 1],
      [3, "Arno", 1, 0.5],
      [4, "Bodo", 2, 0.5],
      [5, "Berta", 2, 0],
    ]);
    // Two rounds counted: at least one game for the percentage lists.
    expect(data.stats.minGames).toBe(1);
  });
});

describe("loadLeagueTeamSeason", () => {
  test("fixtures from the team's side, the squad by board, then the substitutes", async () => {
    const data = await loadLeagueTeamSeason("d1");
    expect(data.unconfirmedMatches).toBe(1);
    expect(data.teams.map((t) => [t.name, t.clubName, t.withdrawn])).toEqual([
      ["Adler", "SK Adler", false],
      ["Baeren", null, true],
    ]);
    const adler = data.teams[0];
    expect(adler.fixtures).toEqual([
      {
        roundNumber: 1,
        at: new Date("2026-10-04T12:00:00Z"),
        venue: "Clubheim, Hauptstr. 1",
        home: true,
        opponent: "Baeren",
        ownScore: 1.5,
        opponentScore: 0.5,
        unconfirmed: false,
        postponed: false,
      },
      { roundNumber: 2, at: null, venue: null, home: false, opponent: "Baeren", ownScore: 2, opponentScore: 0, unconfirmed: true, postponed: true },
      { roundNumber: 3, at: null, venue: null, home: true, opponent: null, ownScore: null, opponentScore: null, unconfirmed: false, postponed: false },
    ]);
    expect(adler.squad.map((p) => [p.name, p.rosterBoard, p.active, p.stats?.games ?? null, p.stats?.points ?? null])).toEqual([
      ["Anna", 1, true, 2, 2],
      ["Arno", 2, true, 1, 0.5],
      ["Alma", 3, false, null, null],
      ["Sepp", null, true, 1, 1],
    ]);
    // Only the seats of the team: Baeren's players are not on Adler's sheet.
    expect(data.teams[1].squad.map((p) => p.name)).toEqual(["Berta", "Bodo"]);
    expect(data.teams[1].fixtures.map((f) => [f.roundNumber, f.home, f.opponent, f.ownScore])).toEqual([
      [1, false, "Adler", 0.5],
      [2, true, "Adler", 0],
    ]);
  });
});

describe("footnotes", () => {
  test("rules and performance always; minimum games for the top scorers; the facts only when they occur", () => {
    expect(leagueReportNotes({ officialBoards: 0, struckBoards: 0, unconfirmedMatches: 0 }).map((n) => n.key)).toEqual([
      "leagueStatsNoteRules",
      "leagueStatsNotePerformance",
    ]);
    expect(
      leagueReportNotes({
        minGames: { minGames: 3, minGamesSet: true, roundsCounted: 5 },
        officialBoards: 2,
        struckBoards: 4,
        unconfirmedMatches: 1,
      }),
    ).toEqual([
      { ns: "reports", key: "leagueStatsNoteRules" },
      { ns: "reports", key: "leagueStatsNotePerformance" },
      { ns: "reports", key: "leagueStatsNoteMinGamesSet", params: { minGames: 3, rounds: 5 } },
      { ns: "reports", key: "leagueStatsNoteOfficial", params: { count: 2 } },
      { ns: "reports", key: "leagueStatsNoteStruck", params: { count: 4 } },
      { ns: "league.notes", key: "unconfirmed", params: { count: 1 } },
    ]);
    expect(minGamesNote({ minGames: 2, minGamesSet: false, roundsCounted: 3 }).key).toBe("leagueStatsNoteMinGamesDefault");
  });

  test("a league division: a team type in an event of kind LEAGUE_SEASON", () => {
    expect(isLeagueDivisionReport({ type: "RR_TEAM", event: { kind: "LEAGUE_SEASON" } })).toBe(true);
    expect(isLeagueDivisionReport({ type: "KNOCKOUT_TEAM", event: { kind: "LEAGUE_SEASON" } })).toBe(true);
    expect(isLeagueDivisionReport({ type: "SWISS", event: { kind: "LEAGUE_SEASON" } })).toBe(false);
    expect(isLeagueDivisionReport({ type: "RR_TEAM", event: { kind: "STANDARD" } })).toBe(false);
    expect(isLeagueDivisionReport({ type: "RR_TEAM", event: null })).toBe(false);
  });
});

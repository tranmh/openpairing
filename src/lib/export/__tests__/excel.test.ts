// src/lib/export/__tests__/excel.test.ts
import { describe, it, expect } from "vitest";
import {
  buildStartingRankWorkbook,
  buildAlphabeticalWorkbook,
  buildPairingsWorkbook,
  buildResultsWorkbook,
  buildStandingsWorkbook,
  buildCrosstableWorkbook,
  buildStatisticsWorkbook,
  buildNormListWorkbook,
  buildIT1Workbook,
  buildIT3Workbook,
  buildArbiterReportWorkbook,
  buildPlayerCardsWorkbook,
} from "../excel";
import type {
  TournamentInfo,
  PlayerRow,
  IndividualPairing,
  IT3TournamentInfo,
  IT1TournamentInfo,
  TeamMatch,
} from "../excel";
import type { TitleCertificate } from "@/lib/fide/title-certificate";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import type { TiebreakType } from "@/generated/prisma/enums";
import type { CrosstableRow, TeamCrosstableRow } from "@/lib/reports/crosstable";
import type { TournamentStatistics } from "@/lib/reports/statistics";
import type { PlayerNormEligibility } from "@/lib/fide/title-norm";
import type { PlayerCardData } from "@/lib/reports/types";

const tournament: TournamentInfo = {
  name: "City Open 2026",
  type: "SWISS",
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-17"),
  location: "Berlin",
};

const players: PlayerRow[] = [
  {
    startingRank: 1,
    name: "Magnus Carlsen",
    title: "GM",
    rating: 2830,
    fideId: "1503014",
    federation: "NOR",
    club: "OSG",
  },
  {
    startingRank: 2,
    name: "Fabiano Caruana",
    title: "GM",
    rating: 2796,
    fideId: "2020009",
    federation: "USA",
    club: null,
  },
  {
    startingRank: 3,
    name: "Alireza Firouzja",
    title: "GM",
    rating: 2785,
    fideId: "12573981",
    federation: "FRA",
    club: null,
  },
];

describe("buildStartingRankWorkbook", () => {
  it("creates workbook with correct sheet, header, and data", async () => {
    const wb = await buildStartingRankWorkbook(tournament, players);
    const sheet = wb.getWorksheet("Starting Rank");
    expect(sheet).toBeDefined();

    // Header area
    expect(sheet!.getCell(1, 1).value).toBe("City Open 2026");
    expect(sheet!.getCell(3, 1).value).toBe("Starting Rank List");

    // Column headers at row 5
    expect(sheet!.getCell(5, 1).value).toBe("Rank");
    expect(sheet!.getCell(5, 2).value).toBe("Name");
    expect(sheet!.getCell(5, 3).value).toBe("Title");
    expect(sheet!.getCell(5, 4).value).toBe("Rating");
    expect(sheet!.getCell(5, 5).value).toBe("FIDE ID");
    expect(sheet!.getCell(5, 6).value).toBe("Fed");
    expect(sheet!.getCell(5, 7).value).toBe("Club");

    // Data rows sorted by starting rank
    expect(sheet!.getCell(6, 1).value).toBe(1);
    expect(sheet!.getCell(6, 2).value).toBe("Magnus Carlsen");
    expect(sheet!.getCell(6, 4).value).toBe(2830);
    expect(sheet!.getCell(7, 1).value).toBe(2);
    expect(sheet!.getCell(8, 1).value).toBe(3);
  });

  it("omits the Klassenstufe column for non-school tournaments", async () => {
    const wb = await buildStartingRankWorkbook(tournament, players);
    const sheet = wb.getWorksheet("Starting Rank")!;
    expect(sheet.getCell(5, 7).value).toBe("Club");
    // No 8th column header when the school flag is off.
    expect(sheet.getCell(5, 8).value).toBeNull();
  });

  it("appends a Klassenstufe column for school tournaments", async () => {
    const schoolPlayers: PlayerRow[] = [
      { ...players[0], klassenstufe: "5a" },
      { ...players[1], klassenstufe: "6" },
      { ...players[2], klassenstufe: null },
    ];
    const wb = await buildStartingRankWorkbook(tournament, schoolPlayers, undefined, true);
    const sheet = wb.getWorksheet("Starting Rank")!;
    // Header appended after Club.
    expect(sheet.getCell(5, 8).value).toBe("Klassenstufe");
    // Values aligned to the rank-sorted rows; null renders as empty string.
    expect(sheet.getCell(6, 8).value).toBe("5a");
    expect(sheet.getCell(7, 8).value).toBe("6");
    expect(sheet.getCell(8, 8).value).toBe("");
  });
});

describe("buildAlphabeticalWorkbook", () => {
  it("creates workbook with players sorted alphabetically", async () => {
    const wb = await buildAlphabeticalWorkbook(tournament, players);
    const sheet = wb.getWorksheet("Alphabetical");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Alphabetical List");

    // Row 6 should be Alireza (first alphabetically)
    expect(sheet!.getCell(6, 2).value).toBe("Alireza Firouzja");
    // Row 7 should be Fabiano
    expect(sheet!.getCell(7, 2).value).toBe("Fabiano Caruana");
    // Row 8 should be Magnus
    expect(sheet!.getCell(8, 2).value).toBe("Magnus Carlsen");
  });
});

// --- Pairings / Results test data ---

const pairings: IndividualPairing[] = [
  {
    boardNumber: 1,
    whitePlayer: { name: "Magnus Carlsen", startingRank: 1 },
    blackPlayer: { name: "Fabiano Caruana", startingRank: 2 },
    result: "WHITE_WIN",
  },
  {
    boardNumber: 2,
    whitePlayer: { name: "Alireza Firouzja", startingRank: 3 },
    blackPlayer: null,
    result: "BYE",
  },
];

describe("buildPairingsWorkbook", () => {
  it("creates workbook with board pairings", async () => {
    const wb = await buildPairingsWorkbook(tournament, pairings, 1, [], false);
    const sheet = wb.getWorksheet("Pairings Round 1");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Pairings \u2014 Round 1");

    // Column headers
    expect(sheet!.getCell(5, 1).value).toBe("Bd");
    expect(sheet!.getCell(5, 2).value).toBe("White");
    expect(sheet!.getCell(5, 3).value).toBe("Black");

    // Data
    expect(sheet!.getCell(6, 1).value).toBe(1);
    expect(sheet!.getCell(6, 2).value).toBe("1. Magnus Carlsen");
    expect(sheet!.getCell(6, 3).value).toBe("2. Fabiano Caruana");
    expect(sheet!.getCell(7, 3).value).toBe("bye");
  });

  it("adds a Chess960 note row with SP + FEN when a round position is set", async () => {
    const wb = await buildPairingsWorkbook(tournament, pairings, 1, [], false, undefined, {
      sp: 518,
      gameMode: false,
    });
    const sheet = wb.getWorksheet("Pairings Round 1")!;
    // Note row sits directly under the report header (row 4), data shifts down
    const note = String(sheet.getCell(4, 1).value);
    expect(note).toContain("Chess960");
    expect(note).toContain("518");
    expect(note).toContain("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR");
    // Headers + data shifted by one row
    expect(sheet.getCell(6, 1).value).toBe("Bd");
    expect(sheet.getCell(7, 2).value).toBe("1. Magnus Carlsen");
  });

  it("adds an SP column per game in GAME mode", async () => {
    const gamePairings: IndividualPairing[] = pairings.map((p, i) => ({
      ...p,
      chess960Sp: p.blackPlayer ? 100 + i : null,
    }));
    const wb = await buildPairingsWorkbook(tournament, gamePairings, 1, [], false, undefined, {
      sp: null,
      gameMode: true,
    });
    const sheet = wb.getWorksheet("Pairings Round 1")!;
    expect(sheet.getCell(5, 4).value).toBe("SP");
    expect(sheet.getCell(6, 4).value).toBe(100);
    // bye row has no SP
    expect(sheet.getCell(7, 4).value).toBeNull();
  });

  // All 7 tournament types: the team layout (SWISS_TEAM/RR_TEAM/KNOCKOUT_TEAM)
  // had zero coverage in this file despite being a first-class branch of
  // buildPairingsWorkbook (isTeam=true).
  describe("team pairings (isTeam=true)", () => {
    const teamMatches: TeamMatch[] = [
      {
        homeTeam: { name: "Team Alpha" },
        awayTeam: { name: "Team Beta" },
        homeScore: 3,
        awayScore: 1,
        boardPairings: [
          { boardNumber: 1, whitePlayer: { name: "A1" }, blackPlayer: { name: "B1" }, result: "WHITE_WIN" },
          { boardNumber: 2, whitePlayer: { name: "B2" }, blackPlayer: { name: "A2" }, result: "DRAW" },
        ],
      },
      {
        homeTeam: { name: "Team Gamma" },
        awayTeam: null,
        homeScore: 4,
        awayScore: 0,
        boardPairings: [],
      },
    ];

    it("renders one match header row per team pairing, plus a board table for real matches", async () => {
      const wb = await buildPairingsWorkbook(tournament, [], 1, teamMatches, true);
      const sheet = wb.getWorksheet("Pairings Round 1")!;
      expect(sheet.getCell(5, 1).value).toBe("Team Alpha vs Team Beta");
      expect(sheet.getCell(6, 1).value).toBe("Bd"); // board header row
      expect(sheet.getCell(7, 2).value).toBe("A1");
      expect(sheet.getCell(7, 3).value).toBe("B1");
      expect(sheet.getCell(8, 2).value).toBe("B2");
    });

    it("renders a bye row (no board table) for a team with no opponent", async () => {
      const wb = await buildPairingsWorkbook(tournament, [], 1, teamMatches, true);
      const sheet = wb.getWorksheet("Pairings Round 1")!;
      // Row 9 is the blank spacer after Alpha's table; row 10 is Gamma's bye header.
      expect(sheet.getCell(10, 1).value).toBe("Team Gamma — bye");
      // No board header/table follows a bye row (boardPairings is empty).
      expect(sheet.getCell(11, 1).value).toBeNull();
    });
  });
});

describe("buildResultsWorkbook", () => {
  it("creates workbook with results column", async () => {
    const wb = await buildResultsWorkbook(tournament, pairings, 1, [], false);
    const sheet = wb.getWorksheet("Results Round 1");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(5, 3).value).toBe("Result");
    expect(sheet!.getCell(5, 4).value).toBe("Black");

    // Result column
    expect(sheet!.getCell(6, 3).value).toBe("1 - 0");
    expect(sheet!.getCell(7, 3).value).toBe("1 - bye");
  });

  // H1 edge: a genuinely unplayed/not-yet-decided board (no black player AND
  // result NOT_PLAYED) must render blank, not the "bye" label — the code's
  // ternary (`p.result !== "NOT_PLAYED" ? "bye" : ""`) had no test for its
  // false branch anywhere in this file.
  it("renders a blank Black cell (not 'bye') for a genuinely unplayed board", async () => {
    const unplayedPairings: IndividualPairing[] = [
      {
        boardNumber: 1,
        whitePlayer: { name: "Magnus Carlsen", startingRank: 1 },
        blackPlayer: null,
        result: "NOT_PLAYED",
      },
    ];
    const wb = await buildResultsWorkbook(tournament, unplayedPairings, 1, [], false);
    const sheet = wb.getWorksheet("Results Round 1")!;
    expect(sheet.getCell(6, 4).value).toBe("");
  });

  describe("team results (isTeam=true)", () => {
    const teamMatches: TeamMatch[] = [
      {
        homeTeam: { name: "Team Alpha" },
        awayTeam: { name: "Team Beta" },
        homeScore: 3,
        awayScore: 1,
        boardPairings: [
          { boardNumber: 1, whitePlayer: { name: "A1" }, blackPlayer: { name: "B1" }, result: "WHITE_WIN" },
        ],
      },
      {
        homeTeam: { name: "Team Gamma" },
        awayTeam: null,
        homeScore: 4,
        awayScore: 0,
        boardPairings: [],
      },
    ];

    it("renders the match score in the header row and formatted results per board", async () => {
      const wb = await buildResultsWorkbook(tournament, [], 1, teamMatches, true);
      const sheet = wb.getWorksheet("Results Round 1")!;
      expect(sheet.getCell(5, 1).value).toBe("Team Alpha 3 - 1 Team Beta");
      expect(sheet.getCell(7, 3).value).toBe("1 - 0"); // board result cell (formatResult)
    });

    it("renders a bye row for a team with no opponent", async () => {
      const wb = await buildResultsWorkbook(tournament, [], 1, teamMatches, true);
      const sheet = wb.getWorksheet("Results Round 1")!;
      expect(sheet.getCell(9, 1).value).toBe("Team Gamma — bye");
    });
  });
});

// --- Standings test data ---

const standings: StandingsResult = {
  rows: [
    {
      rank: 1,
      playerId: "p1",
      name: "Magnus Carlsen",
      rating: 2830,
      currentRating: 2830,
      startingRank: 1,
      score: 2.5,
      tiebreaks: [
        { type: "BUCHHOLZ" as TiebreakType, value: 5.0 },
        { type: "SONNEBORN_BERGER" as TiebreakType, value: 4.5 },
      ],
    },
    {
      rank: 2,
      playerId: "p2",
      name: "Fabiano Caruana",
      rating: 2796,
      currentRating: 2796,
      startingRank: 2,
      score: 2.0,
      tiebreaks: [
        { type: "BUCHHOLZ" as TiebreakType, value: 4.5 },
        { type: "SONNEBORN_BERGER" as TiebreakType, value: 3.0 },
      ],
    },
  ],
  tiebreakColumns: [
    { type: "BUCHHOLZ" as TiebreakType, abbreviation: "Buc" },
    { type: "SONNEBORN_BERGER" as TiebreakType, abbreviation: "SB" },
  ],
  ratingPreviewOrder: "DWZ_FIRST",
};

const teamStandings: TeamStandingsResult = {
  rows: [
    {
      rank: 1,
      teamId: "t1",
      name: "Team Alpha",
      shortName: "ALP",
      averageRating: 2500,
      startingRank: 1,
      matchPoints: 6,
      gamePoints: 12.5,
      tiebreaks: [
        { type: "TEAM_SONNEBORN_BERGER" as TiebreakType, value: 12.25 },
        { type: "BUCHHOLZ" as TiebreakType, value: 18 },
      ],
    },
  ],
  tiebreakColumns: [
    { type: "TEAM_SONNEBORN_BERGER" as TiebreakType, abbreviation: "SB" },
    { type: "BUCHHOLZ" as TiebreakType, abbreviation: "Buc" },
  ],
};

describe("buildStandingsWorkbook", () => {
  it("creates workbook with standings and tiebreak columns", async () => {
    const wb = await buildStandingsWorkbook(tournament, standings, null, false, 3);
    const sheet = wb.getWorksheet("Standings R3");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Standings after Round 3");

    // Column headers: Rank, Name, Rating, Score, Buc, SB
    expect(sheet!.getCell(5, 1).value).toBe("Rank");
    expect(sheet!.getCell(5, 2).value).toBe("Name");
    expect(sheet!.getCell(5, 3).value).toBe("Rating");
    expect(sheet!.getCell(5, 4).value).toBe("Score");
    expect(sheet!.getCell(5, 5).value).toBe("Buc");
    expect(sheet!.getCell(5, 6).value).toBe("SB");

    // Data
    expect(sheet!.getCell(6, 1).value).toBe(1);
    expect(sheet!.getCell(6, 2).value).toBe("Magnus Carlsen");
    expect(sheet!.getCell(6, 4).value).toBe(2.5);
    expect(sheet!.getCell(6, 5).value).toBe(5);
  });

  it("applies two-decimal number format to individual tiebreak cells", async () => {
    const wb = await buildStandingsWorkbook(tournament, standings, null, false, 3);
    const sheet = wb.getWorksheet("Standings R3")!;

    // Raw numeric value is preserved (comparison-safe)
    expect(sheet.getCell(6, 5).value).toBe(5);
    expect(sheet.getCell(6, 6).value).toBe(4.5);

    // Display format forces two decimals: Excel renders "5.00" and "4.50"
    expect(sheet.getCell(6, 5).numFmt).toBe("0.00");
    expect(sheet.getCell(6, 6).numFmt).toBe("0.00");
    expect(sheet.getCell(7, 5).numFmt).toBe("0.00");
    expect(sheet.getCell(7, 6).numFmt).toBe("0.00");
  });

  it("applies two-decimal number format to team tiebreak cells", async () => {
    const wb = await buildStandingsWorkbook(tournament, null, teamStandings, true, 3);
    const sheet = wb.getWorksheet("Standings R3")!;

    // Team layout: tiebreaks start at column 6 (Rank, Team, Avg, MP, GP, TB1, TB2)
    expect(sheet.getCell(6, 6).value).toBe(12.25);
    expect(sheet.getCell(6, 7).value).toBe(18);
    expect(sheet.getCell(6, 6).numFmt).toBe("0.00");
    expect(sheet.getCell(6, 7).numFmt).toBe("0.00");
  });
});

// --- Crosstable test data ---

const crosstableRows: CrosstableRow[] = [
  {
    playerId: "p1",
    name: "Magnus Carlsen",
    rating: 2830,
    rank: 1,
    score: 1.5,
    cells: [
      null, // self
      { results: [{ score: "1", roundNumber: 1 }] },
    ],
  },
  {
    playerId: "p2",
    name: "Fabiano Caruana",
    rating: 2796,
    rank: 2,
    score: 0.5,
    cells: [
      { results: [{ score: "0", roundNumber: 1 }] },
      null, // self
    ],
  },
];

describe("buildCrosstableWorkbook", () => {
  it("creates NxN matrix with player data", async () => {
    const wb = await buildCrosstableWorkbook(tournament, crosstableRows, [], false);
    const sheet = wb.getWorksheet("Crosstable");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Crosstable");

    // Column headers: Rk, Name, Rtg, Pts, 1, 2
    expect(sheet!.getCell(5, 1).value).toBe("Rk");
    expect(sheet!.getCell(5, 2).value).toBe("Name");
    expect(sheet!.getCell(5, 5).value).toBe("1");
    expect(sheet!.getCell(5, 6).value).toBe("2");

    // Player 1 row: self = "X", vs player 2 = "1"
    expect(sheet!.getCell(6, 5).value).toBe("X");
    expect(sheet!.getCell(6, 6).value).toBe("1");

    // Player 2 row: vs player 1 = "0", self = "X"
    expect(sheet!.getCell(7, 5).value).toBe("0");
    expect(sheet!.getCell(7, 6).value).toBe("X");
  });

  // Team crosstable (isTeam=true) had ZERO coverage in this file — every
  // assertion above only exercises the individual branch.
  it("creates a team NxN matrix with match-score cells (isTeam=true)", async () => {
    const teamRows: TeamCrosstableRow[] = [
      {
        teamId: "team1",
        name: "Team Alpha",
        rank: 1,
        matchPoints: 4,
        gamePoints: 6,
        cells: [null, { results: [{ homeScore: 3, awayScore: 1, roundNumber: 1 }] }],
      },
      {
        teamId: "team2",
        name: "Team Beta",
        rank: 2,
        matchPoints: 2,
        gamePoints: 4,
        cells: [{ results: [{ homeScore: 1, awayScore: 3, roundNumber: 1 }] }, null],
      },
    ];
    const wb = await buildCrosstableWorkbook(tournament, [], teamRows, true);
    const sheet = wb.getWorksheet("Crosstable")!;

    // Column headers: Rk, Team, MP, GP, 1, 2
    expect(sheet.getCell(5, 1).value).toBe("Rk");
    expect(sheet.getCell(5, 2).value).toBe("Team");
    expect(sheet.getCell(5, 3).value).toBe("MP");
    expect(sheet.getCell(5, 4).value).toBe("GP");
    expect(sheet.getCell(5, 5).value).toBe("1");
    expect(sheet.getCell(5, 6).value).toBe("2");

    // Team Alpha row: self = "X", vs Beta = "3-1" (formatScore-joined)
    expect(sheet.getCell(6, 3).value).toBe(4);
    expect(sheet.getCell(6, 5).value).toBe("X");
    expect(sheet.getCell(6, 6).value).toBe("3-1");

    // Team Beta row: vs Alpha = "1-3", self = "X"
    expect(sheet.getCell(7, 5).value).toBe("1-3");
    expect(sheet.getCell(7, 6).value).toBe("X");
  });

  it("falls back to the individual layout when isTeam=true but teamRows is empty", async () => {
    // Guards the `isTeam && teamRows.length > 0` gate — a team tournament
    // with an empty snapshot must not crash into an empty team sheet.
    const wb = await buildCrosstableWorkbook(tournament, crosstableRows, [], true);
    const sheet = wb.getWorksheet("Crosstable")!;
    expect(sheet.getCell(5, 2).value).toBe("Name"); // individual header, not "Team"
  });
});

// --- Statistics test data ---

const stats: TournamentStatistics = {
  playerCounts: {
    total: 3,
    active: 3,
    titled: 3,
    ratedFide: 3,
    ratedNational: 0,
    unrated: 0,
    male: 3,
    female: 0,
  },
  ratingStats: {
    fide: { min: 2785, max: 2830, average: 2804, median: 2796 },
    national: null,
  },
  ratingDistribution: [
    { bucket: "2600-2799", count: 2 },
    { bucket: "2800+", count: 1 },
  ],
  federationBreakdown: [
    { federation: "NOR", count: 1 },
    { federation: "USA", count: 1 },
    { federation: "FRA", count: 1 },
  ],
  titleDistribution: [{ title: "GM", count: 3 }],
};

describe("buildStatisticsWorkbook", () => {
  it("creates workbook with statistics sheet and player counts", async () => {
    const wb = await buildStatisticsWorkbook(tournament, stats);
    const sheet = wb.getWorksheet("Statistics");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Tournament Statistics");
    expect(sheet!.getCell(5, 1).value).toBe("Player Counts");
    expect(sheet!.getCell(6, 1).value).toBe("Total Players");
    expect(sheet!.getCell(6, 2).value).toBe(3);
  });
});

// --- Norm List test data ---

const normEligibilities: PlayerNormEligibility[] = [
  {
    playerName: "Magnus Carlsen",
    playerId: "p1",
    fideRating: 2830,
    score: 7,
    gameCount: 9,
    norms: [
      {
        normType: "GM",
        achieved: true,
        performanceRating: 2700,
        checks: [],
      },
      {
        normType: "IM",
        achieved: true,
        performanceRating: 2700,
        checks: [],
      },
    ],
  },
  {
    playerName: "Fabiano Caruana",
    playerId: "p2",
    fideRating: 2796,
    score: 5,
    gameCount: 9,
    norms: [
      {
        normType: "GM",
        achieved: false,
        performanceRating: 2550,
        checks: [],
      },
      {
        normType: "IM",
        achieved: true,
        performanceRating: 2550,
        checks: [],
      },
    ],
  },
];

describe("buildNormListWorkbook", () => {
  it("creates workbook with norm eligibility data", async () => {
    const wb = await buildNormListWorkbook(tournament, normEligibilities);
    const sheet = wb.getWorksheet("Norm List");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Norm Eligibility List");
    expect(sheet!.getCell(5, 1).value).toBe("#");
    expect(sheet!.getCell(5, 6).value).toBe("GM");
    expect(sheet!.getCell(6, 2).value).toBe("Magnus Carlsen");
    // GM achieved for Carlsen
    expect(sheet!.getCell(6, 6).value).toBe("\u2713");
    // GM not achieved for Caruana
    expect(sheet!.getCell(7, 6).value).toBe("\u2717");
  });
});

// --- IT3 test data ---

const it3Tournament: IT3TournamentInfo = {
  ...tournament,
  federation: "GER",
  timeControl: "90/40+30+30",
  timeControlType: "Standard",
  rounds: 9,
  chiefArbiter: "IA John Smith",
  chiefArbiterFideId: "9999999",
  deputyChiefArbiter: "FA Jane Doe",
  arbiters: ["FA Bob Brown"],
};

describe("buildIT3Workbook", () => {
  it("creates workbook with IT3 sections", async () => {
    const normAchievers = [
      { name: "Magnus Carlsen", rating: 2830, performance: 2700, norm: "GM" },
    ];
    const wb = await buildIT3Workbook(it3Tournament, stats, normAchievers);
    const sheet = wb.getWorksheet("IT3");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("IT3 Tournament Report");
    expect(sheet!.getCell(5, 1).value).toBe("A. Tournament Information");
    expect(sheet!.getCell(6, 2).value).toBe("City Open 2026");
  });
});

// --- IT1 test data ---

const it1Tournament: IT1TournamentInfo = {
  ...tournament,
  federation: "GER",
  timeControl: "90/40+30+30",
  timeControlType: "STANDARD",
  rounds: 9,
  chiefArbiter: "IA Jane Smith",
  chiefArbiterFideId: "12345678",
};

const it1Certificate: TitleCertificate = {
  playerId: "p1",
  playerName: "Magnus Carlsen",
  fideId: "1503014",
  federation: "NOR",
  title: null,
  rating: 2300,
  birthDate: new Date("1990-11-30"),
  gameCount: 2,
  score: 1.5,
  averageOpponentRating: 2450,
  performanceRating: 2605,
  games: [
    {
      round: 1,
      opponentName: "Opponent A",
      opponentFideId: "2000001",
      opponentFederation: "USA",
      opponentTitle: "IM",
      opponentRating: 2450,
      color: "white",
      score: 1,
    },
    {
      round: 2,
      opponentName: "Opponent B",
      opponentFideId: "2000002",
      opponentFederation: "FRA",
      opponentTitle: "GM",
      opponentRating: 2450,
      color: "black",
      score: 0.5,
    },
  ],
  achievedNorms: [
    { normType: "IM", performanceRating: 2605, requiredPerformance: 2450 },
  ],
};

describe("buildIT1Workbook", () => {
  it("creates one worksheet per certificate with player + games sections", async () => {
    const wb = await buildIT1Workbook(it1Tournament, [it1Certificate]);
    const sheet = wb.getWorksheet("IT1 - Magnus Carlsen");
    expect(sheet).toBeDefined();
    expect(sheet!.getCell(3, 1).value).toBe("Certificate of Title Result (IT1)");
    expect(sheet!.getCell(5, 1).value).toBe("Player");
    expect(sheet!.getCell(6, 2).value).toBe("Magnus Carlsen");
  });

  it("falls back to a single placeholder sheet when there are no achievers", async () => {
    const wb = await buildIT1Workbook(it1Tournament, []);
    const sheet = wb.getWorksheet("IT1");
    expect(sheet).toBeDefined();
    expect(sheet!.getCell(5, 1).value).toBe("No title results");
  });

  it("does not throw on player names with Excel-forbidden characters", async () => {
    // Excel worksheet names cannot contain * ? : \ / [ ] — a player name
    // carrying any of these must not break the whole export.
    const cert: TitleCertificate = {
      ...it1Certificate,
      playerId: "weird",
      playerName: "A/B[C]:D?E*F\\G",
    };
    const wb = await buildIT1Workbook(it1Tournament, [cert]);
    expect(wb.worksheets).toHaveLength(1);
    const sheet = wb.worksheets[0];
    // Sheet name is sanitized but the player name is preserved in the body.
    expect(sheet.name).not.toMatch(/[*?:\\/[\]]/);
    expect(sheet.getCell(6, 2).value).toBe("A/B[C]:D?E*F\\G");
  });

  it("produces unique sheets for names that collide case-insensitively", async () => {
    // Excel treats sheet names case-insensitively for uniqueness.
    const a: TitleCertificate = { ...it1Certificate, playerId: "a", playerName: "John Doe" };
    const b: TitleCertificate = { ...it1Certificate, playerId: "b", playerName: "JOHN DOE" };
    const wb = await buildIT1Workbook(it1Tournament, [a, b]);
    expect(wb.worksheets).toHaveLength(2);
    const names = wb.worksheets.map((s) => s.name.toLowerCase());
    expect(new Set(names).size).toBe(2);
  });

  it("does not throw on an empty player name", async () => {
    const cert: TitleCertificate = { ...it1Certificate, playerId: "empty", playerName: "   " };
    const wb = await buildIT1Workbook(it1Tournament, [cert]);
    expect(wb.worksheets).toHaveLength(1);
    expect(wb.worksheets[0].name.trim().length).toBeGreaterThan(0);
  });

  it("does not throw on names with leading/trailing single quotes", async () => {
    const cert: TitleCertificate = { ...it1Certificate, playerId: "quote", playerName: "'Quoted'" };
    const wb = await buildIT1Workbook(it1Tournament, [cert]);
    expect(wb.worksheets).toHaveLength(1);
    const name = wb.worksheets[0].name;
    expect(name.startsWith("'")).toBe(false);
    expect(name.endsWith("'")).toBe(false);
  });
});

describe("buildArbiterReportWorkbook", () => {
  it("creates workbook with tournament and arbiter details", async () => {
    const wb = await buildArbiterReportWorkbook(it3Tournament, 42, 30);
    const sheet = wb.getWorksheet("Arbiter Report");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(3, 1).value).toBe("Arbiter Report");
    expect(sheet!.getCell(5, 1).value).toBe("Tournament Details");
    expect(sheet!.getCell(6, 1).value).toBe("Name");
    expect(sheet!.getCell(6, 2).value).toBe("City Open 2026");
  });
});

// --- Player Cards test data ---

const playerCards: PlayerCardData[] = [
  {
    name: "Magnus Carlsen",
    title: "GM",
    ratingInternational: 2830,
    ratingNational: 0,
    dwzIndex: null,
    fideId: "1503014",
    nationalId: null,
    federation: "NOR",
    club: "OSG",
    birthDate: null,
    startingRank: 1,
    totalScore: 2.5,
    gameCount: 3,
    performanceRating: 2750,
    norms: null,
    rounds: [
      {
        roundNumber: 1,
        opponentName: "Fabiano Caruana",
        opponentRating: 2796,
        color: "W",
        result: "WHITE_WIN",
      },
      {
        roundNumber: 2,
        opponentName: "Alireza Firouzja",
        opponentRating: 2785,
        color: "B",
        result: "DRAW",
      },
      {
        roundNumber: 3,
        opponentName: null,
        opponentRating: null,
        color: null,
        result: "BYE",
      },
    ],
  },
];

describe("buildPlayerCardsWorkbook", () => {
  it("creates one sheet per player with round data", async () => {
    const wb = await buildPlayerCardsWorkbook(tournament, playerCards);
    const sheet = wb.getWorksheet("1 - Magnus Carlsen");
    expect(sheet).toBeDefined();

    expect(sheet!.getCell(1, 1).value).toBe("GM Magnus Carlsen");
    // Round table header
    expect(sheet!.getCell(4, 1).value).toBe("Rd");
    expect(sheet!.getCell(4, 2).value).toBe("Opponent");
    // First round data
    expect(sheet!.getCell(5, 2).value).toBe("Fabiano Caruana");
    expect(sheet!.getCell(5, 5).value).toBe("1 - 0");
  });

  it("appends the DWZ evaluation index to the national rating in the info row", async () => {
    const cardWithDwz: PlayerCardData[] = [
      {
        ...playerCards[0],
        name: "Vincent Keymer",
        title: "GM",
        ratingInternational: 0,
        ratingNational: 2650,
        dwzIndex: 42,
        fideId: null,
      },
    ];
    const wb = await buildPlayerCardsWorkbook(tournament, cardWithDwz);
    const sheet = wb.getWorksheet("1 - Vincent Keymer");
    expect(sheet).toBeDefined();
    // Info row is the second row; national rating carries its evaluation index.
    expect(sheet!.getCell(2, 1).value).toContain("Nat: 2650 - 42");
  });
});

// src/app/api/tournaments/[id]/export/__tests__/helpers/excel-characterization-fixtures.ts
//
// Deterministic fixtures for excel-characterization.test.ts (maintainability
// refactoring, Issue 3 step C0). Small factories rather than one literal per
// tournament type, so the 7-type × report-type matrix stays a table.
//
// Shape follows the route's `db.tournament.findUnique` include: players,
// teams (with members), roundsList (with pairings + teamPairings).

import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { buildProgressTable, buildTeamProgressTable } from "@/lib/reports/progress";
import { buildKnockoutProgressTable } from "@/lib/reports/knockout-progress";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";

export const TOURNAMENT_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
] as const;
export type TournamentTypeName = (typeof TOURNAMENT_TYPES)[number];

export const TEAM_TYPES: readonly TournamentTypeName[] = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];
export const isTeamType = (type: TournamentTypeName) => TEAM_TYPES.includes(type);

// ─── Players ────────────────────────────────────────────────────────────────

interface PlayerSeed {
  id: string;
  name: string;
  title: string | null;
  ratingNational: number;
  ratingInternational: number;
  federation: string | null;
  sex: string | null;
  active: boolean;
  birthYear: number;
}

const PLAYER_SEEDS: PlayerSeed[] = [
  { id: "p1", name: "Alpha, Ada", title: "IM", ratingNational: 2310, ratingInternational: 2405, federation: "GER", sex: "F", active: true, birthYear: 1990 },
  { id: "p2", name: "Bravo, Bert", title: "FM", ratingNational: 2250, ratingInternational: 2302, federation: "AUT", sex: "M", active: true, birthYear: 2008 },
  { id: "p3", name: "Charlie, Cleo", title: null, ratingNational: 2105, ratingInternational: 2150, federation: "GER", sex: "F", active: true, birthYear: 1962 },
  { id: "p4", name: "Delta, Dirk", title: "GM", ratingNational: 2480, ratingInternational: 2511, federation: "SUI", sex: "M", active: true, birthYear: 1985 },
  { id: "p5", name: "Echo, Ella", title: null, ratingNational: 1820, ratingInternational: 0, federation: null, sex: "F", active: true, birthYear: 2012 },
  // Withdrawn: still on the roster, filtered out of `activePlayers`.
  { id: "p6", name: "Foxtrot, Finn", title: "CM", ratingNational: 1990, ratingInternational: 2040, federation: "GER", sex: "M", active: false, birthYear: 1999 },
];

export function makePlayers() {
  return PLAYER_SEEDS.map((seed, i) => ({
    id: seed.id,
    name: seed.name,
    title: seed.title,
    ratingNational: seed.ratingNational,
    ratingInternational: seed.ratingInternational,
    dwzIndex: 40 + i,
    fideId: seed.ratingInternational > 0 ? String(24_000_000 + i) : null,
    nationalId: `N-${i + 1}`,
    federation: seed.federation,
    club: i % 2 === 0 ? "SC Stuttgart" : null,
    klassenstufe: i % 2 === 0 ? `${5 + i}a` : null,
    sex: seed.sex,
    active: seed.active,
    birthDate: new Date(Date.UTC(seed.birthYear, i, 10 + i)),
    startingRank: i + 1,
    kFactor: i === 4 ? 40 : 20,
    ratingInternationalAtStart: i === 0 ? 2398 : null,
  }));
}

type Player = ReturnType<typeof makePlayers>[number];

const ref = (p: Player) => ({ id: p.id, name: p.name, startingRank: p.startingRank });

// ─── Rounds ─────────────────────────────────────────────────────────────────

function roundRow(roundNumber: number, status: string, stageId: string, over: Record<string, unknown> = {}) {
  return {
    id: `r${roundNumber}`,
    tournamentId: "t1",
    roundNumber,
    status,
    stageId,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    chess960Sp: null as number | null,
    pairings: [] as unknown[],
    teamPairings: [] as unknown[],
    ...over,
  };
}

function pairing(
  roundNumber: number,
  boardNumber: number,
  white: Player,
  black: Player | null,
  result: string,
  chess960Sp: number | null = null,
) {
  return {
    id: `pr${roundNumber}-${boardNumber}`,
    roundId: `r${roundNumber}`,
    boardNumber,
    whitePlayerId: white.id,
    blackPlayerId: black?.id ?? null,
    whitePlayer: ref(white),
    blackPlayer: black ? ref(black) : null,
    result,
    chess960Sp,
  };
}

/**
 * Individual rounds: R1 + R2 COMPLETED, R3 PAIRED (unplayed). Covers a win, a
 * draw, a forfeit, a double forfeit, a full bye, a half-point bye, a zero-point
 * bye and NOT_PLAYED, and a withdrawn player (p6) who played round 1 only.
 */
export function makeIndividualRounds(players: Player[], stageIds: [string, string, string] = ["s0", "s0", "s0"]) {
  const [p1, p2, p3, p4, p5, p6] = players;
  return [
    roundRow(1, "COMPLETED", stageIds[0], {
      chess960Sp: 518,
      pairings: [
        pairing(1, 1, p1, p2, "WHITE_WIN", 101),
        pairing(1, 2, p3, p4, "DRAW", 102),
        pairing(1, 3, p5, p6, "WHITE_WIN_FORFEIT", 103),
      ],
    }),
    roundRow(2, "COMPLETED", stageIds[1], {
      chess960Sp: 12,
      pairings: [
        pairing(2, 1, p4, p1, "BLACK_WIN"),
        pairing(2, 2, p2, p3, "DOUBLE_FORFEIT"),
        pairing(2, 3, p5, null, "HALF_POINT_BYE"),
      ],
    }),
    roundRow(3, "PAIRED", stageIds[2], {
      pairings: [
        pairing(3, 1, p1, p3, "NOT_PLAYED"),
        pairing(3, 2, p4, p5, "NOT_PLAYED"),
        pairing(3, 3, p2, null, "ZERO_POINT_BYE"),
      ],
    }),
  ];
}

// ─── Teams ──────────────────────────────────────────────────────────────────

export function makeTeams(players: Player[]) {
  const names = ["Adler Nord", "Bären Süd", "Club Ost"];
  return names.map((name, i) => ({
    id: `team${i + 1}`,
    tournamentId: "t1",
    name,
    shortName: name.slice(0, 3).toUpperCase(),
    startingRank: i + 1,
    members: [players[i * 2], players[i * 2 + 1]].map((p, board) => ({
      id: `m${i + 1}-${board + 1}`,
      teamId: `team${i + 1}`,
      playerId: p.id,
      boardNumber: board + 1,
      player: { id: p.id, name: p.name },
    })),
  }));
}

type Team = ReturnType<typeof makeTeams>[number];

function board(boardNumber: number, white: Player | null, black: Player | null, result: string) {
  return {
    id: `bp-${boardNumber}-${white?.id ?? "x"}`,
    boardNumber,
    whitePlayerId: white?.id ?? null,
    blackPlayerId: black?.id ?? null,
    whitePlayer: white ? { id: white.id, name: white.name } : null,
    blackPlayer: black ? { id: black.id, name: black.name } : null,
    result,
    chess960Sp: null,
  };
}

function match(
  roundNumber: number,
  home: Team,
  away: Team | null,
  homeScore: number,
  awayScore: number,
  boards: ReturnType<typeof board>[],
) {
  return {
    id: `tp${roundNumber}-${home.id}`,
    roundId: `r${roundNumber}`,
    homeTeamId: home.id,
    awayTeamId: away?.id ?? null,
    homeTeam: { id: home.id, name: home.name },
    awayTeam: away ? { id: away.id, name: away.name } : null,
    homeScore,
    awayScore,
    boardPairings: boards,
  };
}

/** Team rounds: three teams, so one team has a bye each round. */
export function makeTeamRounds(players: Player[], teams: Team[], stageIds: [string, string, string] = ["s0", "s0", "s0"]) {
  const [p1, p2, p3, p4, p5, p6] = players;
  const [a, b, c] = teams;
  return [
    roundRow(1, "COMPLETED", stageIds[0], {
      teamPairings: [
        match(1, a, b, 1.5, 0.5, [board(1, p1, p3, "WHITE_WIN"), board(2, p4, p2, "DRAW")]),
        match(1, c, null, 2, 0, []),
      ],
    }),
    roundRow(2, "COMPLETED", stageIds[1], {
      teamPairings: [
        match(2, b, c, 1, 1, [board(1, p3, p5, "BLACK_WIN_FORFEIT"), board(2, p6, p4, "WHITE_WIN")]),
        match(2, a, null, 2, 0, []),
      ],
    }),
    roundRow(3, "PAIRED", stageIds[2], {
      teamPairings: [
        match(3, c, a, 0, 0, [board(1, p5, p1, "NOT_PLAYED"), board(2, p2, p6, "NOT_PLAYED")]),
      ],
    }),
  ];
}

// ─── Tournament ─────────────────────────────────────────────────────────────

export interface TournamentOptions {
  type: TournamentTypeName;
  chess960?: false | "TOURNAMENT" | "ROUND" | "GAME";
  isSchoolTournament?: boolean;
  /** Stage id per round (pipeline fixtures put round 3 in a second stage). */
  stageIds?: [string, string, string];
}

export function makeTournament({ type, chess960 = false, isSchoolTournament = false, stageIds }: TournamentOptions) {
  const players = makePlayers();
  const teams = isTeamType(type) ? makeTeams(players) : [];
  const roundsList = isTeamType(type)
    ? makeTeamRounds(players, teams, stageIds)
    : makeIndividualRounds(players, stageIds);
  return {
    id: "t1",
    name: "Characterization Open 2026",
    type,
    dateFrom: new Date("2026-05-01T00:00:00.000Z"),
    dateTo: new Date("2026-05-05T00:00:00.000Z"),
    location: "Stuttgart",
    rounds: 3,
    sortingDisplay: "NATIONAL_RATING",
    isSchoolTournament,
    chess960: chess960 !== false,
    chess960Mode: chess960 === false ? null : chess960,
    chess960Sp: chess960 === "TOURNAMENT" ? 314 : null,
    koTotalRounds: type.startsWith("KNOCKOUT") ? 2 : null,
    federation: "GER",
    timeControl: "90/40+30",
    timeControlType: "CLASSICAL",
    chiefArbiter: "Ref, Rita",
    chiefArbiterFideId: "4600001",
    deputyChiefArbiter: "Deputy, Dan",
    arbiters: "Arb One, , Arb Two ",
    boardCount: isTeamType(type) ? 2 : 1,
    // FIDE-rated, so the FIDE-only reports (norm list, IT1, IT3, rating
    // report) are available (src/lib/reports/availability.ts).
    ratedFide: true,
    players,
    teams,
    roundsList,
  };
}

export type TournamentFixture = ReturnType<typeof makeTournament>;

export function makeStage(over: Record<string, unknown> = {}) {
  return {
    id: "s0",
    tournamentId: "t1",
    index: 0,
    name: "Hauptturnier",
    pairingSystem: "SWISS",
    status: "ACTIVE",
    isPlayoff: false,
    parentStageId: null,
    rounds: 3,
    ...over,
  };
}

// ─── Calculator outputs (mocked, fixed) ─────────────────────────────────────

const TIEBREAK_COLUMNS = [
  { type: "BUCHHOLZ", abbreviation: "BH" },
  { type: "SONNEBORN_BERGER", abbreviation: "SB" },
] as StandingsResult["tiebreakColumns"];

export function makeStandings(): StandingsResult {
  const players = makePlayers();
  const scores: Record<string, number> = { p1: 2, p4: 1.5, p5: 1.5, p3: 0.5, p2: 0, p6: 0 };
  const order = ["p1", "p4", "p5", "p3", "p2", "p6"];
  return {
    rows: order.map((id, i) => {
      const p = players.find((x) => x.id === id)!;
      return {
        rank: i + 1,
        playerId: id,
        name: p.name,
        rating: p.ratingNational,
        currentRating: p.ratingNational,
        startingRank: p.startingRank,
        score: scores[id],
        tiebreaks: [
          { type: "BUCHHOLZ", value: 3.5 - i * 0.5 },
          { type: "SONNEBORN_BERGER", value: 2.25 - i * 0.25 },
        ] as StandingsResult["rows"][number]["tiebreaks"],
        ...(p.active ? {} : { withdrawn: true }),
      };
    }),
    tiebreakColumns: TIEBREAK_COLUMNS,
    ratingPreviewOrder: "DWZ_FIRST",
  };
}

export function makeTeamStandings(): TeamStandingsResult {
  const rows = [
    { teamId: "team1", name: "Adler Nord", mp: 4, gp: 3.5, avg: 2354 },
    { teamId: "team3", name: "Club Ost", mp: 3, gp: 3, avg: 2015 },
    { teamId: "team2", name: "Bären Süd", mp: 1, gp: 1.5, avg: 2368 },
  ];
  return {
    rows: rows.map((r, i) => ({
      rank: i + 1,
      teamId: r.teamId,
      name: r.name,
      shortName: r.name.slice(0, 3).toUpperCase(),
      averageRating: r.avg,
      startingRank: Number(r.teamId.slice(4)),
      matchPoints: r.mp,
      gamePoints: r.gp,
      tiebreaks: [{ type: "BUCHHOLZ", value: 5 - i }] as TeamStandingsResult["rows"][number]["tiebreaks"],
    })),
    tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }] as TeamStandingsResult["tiebreakColumns"],
  };
}

export function makeProgressTable() {
  return buildProgressTable(
    [
      { playerId: "p1", name: "Alpha, Ada", rank: 1, score: 2 },
      { playerId: "p4", name: "Delta, Dirk", rank: 2, score: 1.5 },
      { playerId: "p2", name: "Bravo, Bert", rank: 3, score: 0 },
    ],
    [
      { roundNumber: 1, pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" }] },
      { roundNumber: 2, pairings: [{ whitePlayerId: "p4", blackPlayerId: "p1", result: "BLACK_WIN" }] },
    ],
  );
}

export function makeTeamProgressTable() {
  return buildTeamProgressTable(
    [
      { teamId: "team1", name: "Adler Nord", rank: 1, matchPoints: 4, gamePoints: 3.5 },
      { teamId: "team2", name: "Bären Süd", rank: 2, matchPoints: 1, gamePoints: 1.5 },
    ],
    [{ roundNumber: 1, teamPairings: [{ homeTeamId: "team1", awayTeamId: "team2", homeScore: 1.5, awayScore: 0.5, boardPairings: [] }] }],
    { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2, pointsForBye: 0.5, boardCount: 2 },
  );
}

/**
 * A knockout's progress table (F-C3): a semi-final round (p1 beat p2 in one
 * game; p4 and p3 drew 1–1 over two games and p4 won the rapid tiebreak) and
 * the final (p1 beat p4). Teams: one semi-final, then a final by the
 * arbiter's pick of a level match.
 */
export function makeKnockoutProgressTable(team: boolean) {
  const base = { koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null } as const;
  if (team) {
    const g = (slot: number, a: string, b: string | null, aScore: number, bScore: number) => ({
      slot,
      matchNumber: 1,
      a,
      b,
      aScore,
      bScore,
      open: 0,
    });
    return buildKnockoutProgressTable({
      entrants: [
        { id: "team1", name: "Adler Nord" },
        { id: "team2", name: "Bären Süd" },
        { id: "team3", name: "Club Ost" },
      ],
      rounds: [
        { ...base, roundNumber: 1, koBracketType: "WINNER", koRoundIndex: 0, games: [g(1, "team1", null, 0, 0), g(2, "team2", "team3", 1.5, 0.5)] },
        {
          ...base,
          roundNumber: 2,
          koBracketType: "WINNER",
          koRoundIndex: 1,
          koManualResolutions: [{ slotNumber: 1, winnerId: "team2" }],
          games: [g(1, "team1", "team2", 1, 1)],
        },
      ],
      ranks: new Map([
        ["team2", 1],
        ["team1", 2],
        ["team3", 3],
      ]),
      team: true,
      koTotalRounds: 2,
    });
  }
  const g = (slot: number, a: string, b: string, result: string, aScore: number, bScore: number, matchNumber = 1) => ({
    slot,
    matchNumber,
    a,
    b,
    aScore,
    bScore,
    open: 0,
    result,
  });
  return buildKnockoutProgressTable({
    entrants: [
      { id: "p1", name: "Alpha, Ada" },
      { id: "p2", name: "Bravo, Bert" },
      { id: "p3", name: "Charlie, Cleo", withdrawn: true },
      { id: "p4", name: "Delta, Dirk" },
    ],
    rounds: [
      {
        ...base,
        roundNumber: 1,
        koBracketType: "WINNER",
        koRoundIndex: 0,
        games: [g(1, "p1", "p2", "WHITE_WIN", 1, 0), g(2, "p4", "p3", "WHITE_WIN", 1, 0, 1), g(2, "p3", "p4", "WHITE_WIN", 1, 0, 2)],
      },
      {
        ...base,
        roundNumber: 2,
        koBracketType: "WINNER",
        koRoundIndex: 0,
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 1,
        games: [g(2, "p4", "p3", "WHITE_WIN", 1, 0)],
      },
      { ...base, roundNumber: 3, koBracketType: "WINNER", koRoundIndex: 1, games: [g(1, "p1", "p4", "WHITE_WIN", 1, 0)] },
    ],
    ranks: new Map([
      ["p1", 1],
      ["p4", 2],
      ["p2", 3],
      ["p3", 3],
    ]),
    team: false,
    koTotalRounds: 2,
  });
}

// ─── Workbook dump ──────────────────────────────────────────────────────────

function normaliseValue(value: ExcelJS.CellValue): unknown {
  if (value instanceof Date) return { date: value.toISOString() };
  if (value && typeof value === "object") {
    if ("richText" in value) return { richText: value.richText.map((t) => t.text).join("") };
    if ("formula" in value || "sharedFormula" in value) return { formula: value };
    if ("hyperlink" in value) return { hyperlink: value.hyperlink, text: value.text };
    if ("error" in value) return { error: value.error };
  }
  return value;
}

export interface SheetDump {
  name: string;
  merges: string[];
  columnWidths: (number | null)[];
  views: unknown;
  cells: [string, unknown, string | null][];
}

/** Normalised, byte-independent dump of a workbook: names, values, numFmt, merges, widths. */
export async function dumpWorkbook(buffer: ArrayBuffer): Promise<SheetDump[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb.worksheets.map((ws) => {
    const cells: [string, unknown, string | null][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        cells.push([cell.address, normaliseValue(cell.value), cell.numFmt ?? null]);
      });
    });
    const merges = [...((ws.model as { merges?: string[] }).merges ?? [])].sort();
    return {
      name: ws.name,
      merges,
      columnWidths: (ws.columns ?? []).map((c) => c.width ?? null),
      views: (ws.views ?? []).map((v) => ({ state: v.state, ...("ySplit" in v ? { ySplit: v.ySplit } : {}) })),
      cells,
    };
  });
}

export function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

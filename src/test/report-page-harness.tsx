// src/test/report-page-harness.tsx
//
// Shared harness for the HTML report-page characterization tests
// (docs/plans/maintainability-refactoring.md, Issue 3, step C0):
//
//   - src/app/(dashboard)/tournaments/[id]/reports/__tests__/reports-page-characterization.test.tsx
//   - src/app/(dashboard)/tournaments/[id]/standings/__tests__/standings-page-characterization.test.tsx
//   - src/app/public/tournaments/[slugOrId]/__tests__/public-standings-characterization.test.tsx
//   - src/app/public/tournaments/[slugOrId]/crosstable/__tests__/public-crosstable-characterization.test.tsx
//
// The pages are async Server Components with nested async sub-views. They are
// rendered for real through `prerender` (react-dom/static), which awaits async
// components, against:
//
//   - a small in-memory fake of the Prisma client (`fakeDb`) that understands the
//     `where` / `select` / `include` / `orderBy` / `_count` shapes the pages use, so
//     a page sees exactly the fields it selected (an unselected field is undefined,
//     as with Prisma);
//   - deterministic stand-ins for the standings / progress / stage calculators,
//     derived from the fixture (scores are summed from the fixture's results, so a
//     different `round` or `scope` argument changes the output);
//   - a call log of every db query and calculator call.
//
// Nothing here is production code; the test files `vi.mock` the real modules onto
// the exports below. This module must not import `@/lib/db` (it IS the db mock).

import React from "react";
import { groupWamPlayers } from "@/lib/wam/group-order";
import { createHash } from "node:crypto";
import { prerender } from "react-dom/static";
import { getScoreForBlack, getScoreForWhite } from "@/lib/tiebreak/score";
import { buildProgressTable, buildTeamProgressTable } from "@/lib/reports/progress";
import { slotEntrantId } from "@/lib/stages/slot-entrant";
import {
  isBracketSystem,
  isKnockoutTournament,
  isSystem,
  isTeamSystem,
  isTeamTournament,
} from "@/lib/tournament-types";

// ─── Fixture graph ──────────────────────────────────────────────────────────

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


type Row = Record<string, unknown>;

export interface Fixture {
  tournament: Row;
  players: Row[];
  teams: Row[];
  rounds: Row[];
  stages: Row[];
  stageSlots: Row[];
  stageGroups: Row[];
  categoryConfigs: Row[];
  prizeConfigs: Row[];
  reportLayouts: Row[];
}

export type FixtureVariant =
  /** One implicit stage (every classic tournament after the stage backfill). */
  | "single"
  /** SWISS(s0, done) → ROUND_ROBIN(s1, done, index 1, scoped roster) → KNOCKOUT(s2, active). */
  | "pipeline"
  /** Same pipeline with the terminal bracket COMPLETED, so the Endstand exists. */
  | "pipeline-final"
  /**
   * GROUPS_TO_KO in its group phase (open issues A12): the tournament's type
   * (ROUND_ROBIN or RR_TEAM) as a grouped stage 0 "Gruppenphase" (rounds 1–2
   * COMPLETED, 3 PAIRED; groups stored B before A) → a PENDING knockout
   * "Finale" without rounds. Individual: p1, p3, p5 in "Gruppe A", p2, p4, p6
   * in "Gruppe B"; team: T1, T3 / T2, T4.
   */
  | "groups"
  /**
   * The same groups, rounds and roster on a SINGLE-stage round robin (open
   * issues A12, review finding 2): the implicit stage "Hauptturnier" carries
   * the groups; there is no knockout stage.
   */
  | "groups-single";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function player(
  n: number,
  name: string,
  over: Partial<Row>,
): Row {
  return {
    id: `p${n}`,
    tournamentId: "t1",
    name,
    title: null,
    ratingNational: 0,
    ratingInternational: 0,
    ratingInternationalAtStart: null,
    dwzIndex: null,
    fideId: null,
    nationalId: null,
    federation: "GER",
    club: null,
    clubNumber: null,
    klassenstufe: null,
    publicRemark: null,
    staffRemark: null,
    sex: "M",
    active: true,
    birthDate: null,
    startingRank: n,
    kFactor: 20,
    group: null,
    pointsAdd: null,
    ...over,
  };
}

function basePlayers(): Row[] {
  return [
    player(1, "Alpha, Anna", { title: "WFM", ratingNational: 2105, ratingInternational: 2150, ratingInternationalAtStart: 2140, dwzIndex: 12, fideId: "1001", nationalId: "N1", club: "SC Alpha", sex: "F", birthDate: d("2010-03-04"), group: "A", clubNumber: "C1" }),
    player(2, "Beta, Bernd", { title: "FM", ratingNational: 2010, ratingInternational: 2050, dwzIndex: 40, fideId: "1002", federation: "AUT", club: "SV Beta", sex: "M", birthDate: d("1960-07-08"), group: "A", kFactor: 10 }),
    player(3, "Gamma, Gerd", { ratingNational: 1950, ratingInternational: 1980, fideId: "1003", club: "SC Alpha", sex: "M", birthDate: d("1990-11-12"), group: "A" }),
    player(4, "Delta, Dora", { ratingNational: 1800, ratingInternational: 0, club: "TSV Delta", sex: "F", birthDate: d("2008-01-02"), group: "B", kFactor: 40 }),
    player(5, "Epsilon, Emil", { ratingNational: 1700, ratingInternational: 1720, fideId: "1005", sex: "M", birthDate: d("1975-05-06"), group: "B" }),
    player(6, "Zeta, Zoe", { ratingNational: 1600, ratingInternational: 0, sex: "F", birthDate: d("2012-09-10"), group: "B", active: false }),
  ];
}

function teamPlayers(): Row[] {
  return [
    ...basePlayers(),
    player(7, "Eta, Egon", { ratingNational: 1550, ratingInternational: 0, sex: "M", birthDate: d("1985-02-03") }),
    player(8, "Theta, Tina", { ratingNational: 1500, ratingInternational: 0, sex: "F", birthDate: d("1999-04-05") }),
  ];
}

function pairingRow(
  roundId: string,
  boardNumber: number,
  white: Row,
  black: Row | null,
  result: string,
): Row {
  return {
    id: `${roundId}-b${boardNumber}`,
    roundId,
    boardNumber,
    whitePlayerId: white.id,
    blackPlayerId: black ? black.id : null,
    whitePlayer: white,
    blackPlayer: black,
    result,
  };
}

function roundRow(n: number, status: string, stageId: string, over: Partial<Row> = {}): Row {
  return {
    id: `r${n}`,
    tournamentId: "t1",
    roundNumber: n,
    status,
    stageId,
    chess960Sp: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    pairings: [],
    teamPairings: [],
    ...over,
  };
}

function teamRow(n: number, name: string, members: Row[]): Row {
  return {
    id: `T${n}`,
    tournamentId: "t1",
    name,
    shortName: null,
    startingRank: n,
    members: members.map((p, i) => ({
      id: `T${n}-m${i + 1}`,
      teamId: `T${n}`,
      playerId: p.id,
      boardNumber: i + 1,
      player: p,
    })),
  };
}

function teamPairingRow(
  roundId: string,
  idx: number,
  home: Row,
  away: Row | null,
  homeScore: number,
  awayScore: number,
  boards: [Row, Row | null, string][],
): Row {
  const id = `${roundId}-tp${idx}`;
  return {
    id,
    roundId,
    homeTeamId: home.id,
    awayTeamId: away ? away.id : null,
    homeTeam: home,
    awayTeam: away,
    homeScore,
    awayScore,
    boardPairings: boards.map(([w, b, result], i) => ({
      id: `${id}-b${i + 1}`,
      teamPairingId: id,
      boardNumber: i + 1,
      whitePlayerId: w.id,
      blackPlayerId: b ? b.id : null,
      whitePlayer: w,
      blackPlayer: b,
      result,
    })),
  };
}

export function buildFixture(
  type: TournamentTypeName,
  variant: FixtureVariant = "single",
): Fixture {
  const isTeam = isTeamTournament(type);
  const players = isTeam ? teamPlayers() : basePlayers();
  const P = Object.fromEntries(players.map((p) => [p.id as string, p]));
  const teams = isTeam
    ? [
        teamRow(1, "SK Nord", [P.p1, P.p2]),
        teamRow(2, "SV Ost", [P.p3, P.p4]),
        teamRow(3, "TSV Sued", [P.p5, P.p6]),
        teamRow(4, "SC West", [P.p7, P.p8]),
      ]
    : [];
  const T = Object.fromEntries(teams.map((t) => [t.id as string, t]));

  let rounds: Row[];
  let stages: Row[];
  let stageSlots: Row[] = [];

  if (variant === "single") {
    if (isTeam) {
      rounds = [
        roundRow(1, "COMPLETED", "s0", {
          teamPairings: [
            teamPairingRow("r1", 1, T.T1, T.T2, 1.5, 0.5, [[P.p1, P.p3, "WHITE_WIN"], [P.p4, P.p2, "DRAW"]]),
            teamPairingRow("r1", 2, T.T3, T.T4, 0.5, 1.5, [[P.p5, P.p7, "DRAW"], [P.p8, P.p6, "WHITE_WIN_FORFEIT"]]),
          ],
        }),
        roundRow(2, "COMPLETED", "s0", {
          teamPairings: [
            teamPairingRow("r2", 1, T.T1, T.T3, 2, 0, [[P.p1, P.p5, "WHITE_WIN"], [P.p6, P.p2, "BLACK_WIN"]]),
            teamPairingRow("r2", 2, T.T2, T.T4, 1, 1, [[P.p3, P.p7, "BLACK_WIN"], [P.p8, P.p4, "BLACK_WIN"]]),
          ],
        }),
        roundRow(3, "PAIRED", "s0", {
          teamPairings: [
            teamPairingRow("r3", 1, T.T1, T.T4, 0, 0, [[P.p1, P.p7, "NOT_PLAYED"], [P.p8, P.p2, "NOT_PLAYED"]]),
            teamPairingRow("r3", 2, T.T2, null, 0, 0, []),
          ],
        }),
      ];
    } else {
      rounds = [
        roundRow(1, "COMPLETED", "s0", {
          pairings: [
            pairingRow("r1", 1, P.p1, P.p2, "WHITE_WIN"),
            pairingRow("r1", 2, P.p3, P.p4, "DRAW"),
            pairingRow("r1", 3, P.p5, P.p6, "BLACK_WIN_FORFEIT"),
          ],
        }),
        roundRow(2, "COMPLETED", "s0", {
          pairings: [
            pairingRow("r2", 1, P.p2, P.p3, "BLACK_WIN"),
            pairingRow("r2", 2, P.p4, P.p1, "DRAW"),
            pairingRow("r2", 3, P.p5, null, "BYE"),
          ],
        }),
        roundRow(3, "PAIRED", "s0", {
          pairings: [
            pairingRow("r3", 1, P.p1, P.p3, "NOT_PLAYED"),
            pairingRow("r3", 2, P.p2, P.p5, "NOT_PLAYED"),
            pairingRow("r3", 3, P.p4, null, "HALF_POINT_BYE"),
          ],
        }),
      ];
    }
    stages = [
      {
        id: "s0",
        tournamentId: "t1",
        index: 0,
        name: "Main",
        pairingSystem: type,
        status: "ACTIVE",
        isPlayoff: false,
        rounds: 5,
      },
    ];
  } else if (variant === "groups" || variant === "groups-single") {
    if (isTeam) {
      rounds = [
        roundRow(1, "COMPLETED", "s0", {
          teamPairings: [
            teamPairingRow("r1", 1, T.T1, T.T3, 1.5, 0.5, [[P.p1, P.p5, "WHITE_WIN"], [P.p6, P.p2, "DRAW"]]),
            teamPairingRow("r1", 2, T.T2, T.T4, 0.5, 1.5, [[P.p3, P.p7, "DRAW"], [P.p8, P.p4, "WHITE_WIN"]]),
          ],
        }),
        roundRow(2, "COMPLETED", "s0", {
          teamPairings: [
            teamPairingRow("r2", 1, T.T3, T.T1, 1, 1, [[P.p5, P.p1, "DRAW"], [P.p2, P.p6, "DRAW"]]),
            teamPairingRow("r2", 2, T.T4, T.T2, 2, 0, [[P.p7, P.p3, "WHITE_WIN"], [P.p4, P.p8, "BLACK_WIN"]]),
          ],
        }),
        roundRow(3, "PAIRED", "s0", { teamPairings: [] }),
      ];
      stageSlots = ["T1", "T2", "T3", "T4"].map((tid, i) => ({
        id: `s0-slot${i + 1}`, stageId: "s0", seed: i + 1, playerId: null, teamId: tid, groupId: i % 2 === 0 ? "gA" : "gB",
      }));
    } else {
      rounds = [
        roundRow(1, "COMPLETED", "s0", {
          pairings: [
            pairingRow("r1", 1, P.p1, P.p3, "WHITE_WIN"),
            pairingRow("r1", 2, P.p2, P.p4, "DRAW"),
            pairingRow("r1", 3, P.p5, null, "BYE"),
            pairingRow("r1", 4, P.p6, null, "BYE"),
          ],
        }),
        roundRow(2, "COMPLETED", "s0", {
          pairings: [
            pairingRow("r2", 1, P.p5, P.p1, "BLACK_WIN"),
            pairingRow("r2", 2, P.p6, P.p2, "BLACK_WIN"),
            pairingRow("r2", 3, P.p3, null, "BYE"),
            pairingRow("r2", 4, P.p4, null, "BYE"),
          ],
        }),
        roundRow(3, "PAIRED", "s0", {
          pairings: [
            pairingRow("r3", 1, P.p3, P.p5, "NOT_PLAYED"),
            pairingRow("r3", 2, P.p4, P.p6, "NOT_PLAYED"),
          ],
        }),
      ];
      stageSlots = ["p1", "p2", "p3", "p4", "p5", "p6"].map((pid, i) => ({
        id: `s0-slot${i + 1}`, stageId: "s0", seed: i + 1, playerId: pid, teamId: null, groupId: i % 2 === 0 ? "gA" : "gB",
      }));
    }
    stages =
      variant === "groups-single"
        ? [{ id: "s0", tournamentId: "t1", index: 0, name: "Hauptturnier", pairingSystem: type, status: "ACTIVE", isPlayoff: false, rounds: 3 }]
        : [
            { id: "s0", tournamentId: "t1", index: 0, name: "Gruppenphase", pairingSystem: type, status: "ACTIVE", isPlayoff: false, rounds: 3 },
            { id: "s1", tournamentId: "t1", index: 1, name: "Finale", pairingSystem: isTeam ? "KNOCKOUT_TEAM" : "KNOCKOUT", status: "PENDING", isPlayoff: false, rounds: 0 },
          ];
  } else {
    // Pipeline (individual only): Swiss qualifier → round robin (index 1, scoped
    // roster) → knockout final.
    const final = variant === "pipeline-final";
    rounds = [
      roundRow(1, "COMPLETED", "s0", {
        pairings: [
          pairingRow("r1", 1, P.p1, P.p2, "WHITE_WIN"),
          pairingRow("r1", 2, P.p3, P.p4, "DRAW"),
          pairingRow("r1", 3, P.p5, P.p6, "BLACK_WIN_FORFEIT"),
        ],
      }),
      roundRow(2, "COMPLETED", "s0", {
        pairings: [
          pairingRow("r2", 1, P.p2, P.p3, "BLACK_WIN"),
          pairingRow("r2", 2, P.p4, P.p1, "DRAW"),
          pairingRow("r2", 3, P.p5, null, "BYE"),
        ],
      }),
      roundRow(3, "COMPLETED", "s1", {
        pairings: [
          pairingRow("r3", 1, P.p1, P.p4, "DRAW"),
          pairingRow("r3", 2, P.p3, P.p2, "WHITE_WIN"),
        ],
      }),
      roundRow(4, final ? "COMPLETED" : "PAIRED", "s2", {
        koRoundIndex: 0,
        pairings: [pairingRow("r4", 1, P.p1, P.p3, final ? "WHITE_WIN" : "NOT_PLAYED")],
      }),
    ];
    stages = [
      { id: "s0", tournamentId: "t1", index: 0, name: "Vorrunde", pairingSystem: "SWISS", status: "COMPLETED", isPlayoff: false, rounds: 2 },
      { id: "s1", tournamentId: "t1", index: 1, name: "Zwischenrunde", pairingSystem: "ROUND_ROBIN", status: "COMPLETED", isPlayoff: false, rounds: 1 },
      { id: "s2", tournamentId: "t1", index: 2, name: "Finale", pairingSystem: "KNOCKOUT", status: final ? "COMPLETED" : "ACTIVE", isPlayoff: false, rounds: 0 },
    ];
    stageSlots = [
      ...["p1", "p2", "p3", "p4"].map((pid, i) => ({ id: `s1-slot${i + 1}`, stageId: "s1", seed: i + 1, playerId: pid, teamId: null, groupId: null })),
      ...["p1", "p3"].map((pid, i) => ({ id: `s2-slot${i + 1}`, stageId: "s2", seed: i + 1, playerId: pid, teamId: null, groupId: null })),
    ];
  }

  // Stage → its rounds (for loadPublicStagePipeline's nested select).
  for (const stage of stages) {
    stage.roundsList = rounds.filter((r) => r.stageId === stage.id);
  }

  const categoryConfigs: Row[] = [
    { id: "c-u18", tournamentId: "t1", type: "AGE", name: "U18", maxValue: 18, minValue: null, genderFilter: null, priority: 1 },
    { id: "c-w2000", tournamentId: "t1", type: "RATING", name: "Damen U2000", maxValue: 2000, minValue: null, genderFilter: "F", priority: 0 },
  ];
  const prizeConfigs: Row[] = [
    { id: "pz1", tournamentId: "t1", place: 1, amount: 100 },
    { id: "pz2", tournamentId: "t1", place: 2, amount: 50 },
  ];

  const tournament: Row = {
    id: "t1",
    name: "Characterization Open",
    type,
    status: "IN_PROGRESS",
    publicSlug: "char-open",
    eventId: null,
    rounds: 5,
    timeControl: "90/40+30",
    timeControlType: "CLASSICAL",
    federation: "GER",
    registrationOpen: false,
    checkInEnabled: false,
    sortingDisplay: "NATIONAL_RATING",
    boardCount: isTeam ? 2 : 1,
    dateFrom: d("2026-05-01"),
    // Age classes (src/lib/category/age-class.ts): none configured.
    ageGroups: null,
    cutoffDate: null,
    dateTo: d("2026-05-05"),
    location: "Stuttgart",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    ratedFide: true,
    fideRatingType: "FIDE_STANDARD",
    ratedNational: true,
    prizeCurrency: "EUR",
    prizeSplitMethod: "HORT",
    chiefArbiter: "IA Chief Arbiter",
    chiefArbiterFideId: "9001",
    deputyChiefArbiter: "FA Deputy",
    arbiters: "NA One, NA Two",
    isSchoolTournament: false,
    organizer: "Characterization Club",
    director: null,
    remarks: null,
    descriptionDe: null,
    descriptionEn: null,
    koTotalRounds: isKnockoutTournament(type) ? 3 : null,
    pointsForBye: 1,
    matchPointsForBye: 2,
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    players,
    teams,
    roundsList: rounds,
    categoryConfigs,
    prizeConfigs,
    stages,
  };

  return {
    tournament,
    players,
    teams,
    rounds,
    stages,
    stageSlots,
    stageGroups:
      variant === "groups" || variant === "groups-single"
        ? [
            { id: "gB", stageId: "s0", index: 1, label: "Gruppe B" },
            { id: "gA", stageId: "s0", index: 0, label: "Gruppe A" },
          ]
        : [],
    categoryConfigs,
    prizeConfigs,
    reportLayouts: [],
  };
}

// ─── Harness state + call log ───────────────────────────────────────────────

export const harness: { fixture: Fixture; calls: string[] } = {
  fixture: buildFixture("SWISS"),
  calls: [],
};

export function loadFixture(fixture: Fixture): void {
  harness.fixture = fixture;
  harness.calls = [];
}

/** Deterministic JSON: sorted keys, Dates as ISO strings, functions dropped. */
export function stable(value: unknown): string {
  return JSON.stringify(value, function replacer(this: unknown, key, val) {
    const raw = (this as Record<string, unknown>)[key];
    if (raw instanceof Date) return raw.toISOString();
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return Object.fromEntries(
        Object.keys(val as object)
          .sort()
          .map((k) => [k, (val as Record<string, unknown>)[k]]),
      );
    }
    if (typeof val === "function") return undefined;
    return val;
  });
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function logDb(fn: string, args: Row | undefined) {
  const where = args && "where" in args ? stable(args.where) : "";
  harness.calls.push(`db.${fn}(${where}) #${sha256(stable(args ?? null)).slice(0, 12)}`);
}

function logCall(fn: string, args: unknown[]) {
  harness.calls.push(`${fn}(${args.map((a) => (a === undefined ? "undefined" : stable(a))).join(", ")})`);
}

// ─── Fake Prisma client ─────────────────────────────────────────────────────

function isPlainObject(v: unknown): v is Row {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
}

function matchValue(actual: unknown, cond: unknown): boolean {
  if (isPlainObject(cond)) {
    const ops = cond as Record<string, unknown>;
    for (const [op, v] of Object.entries(ops)) {
      const a = actual as number;
      switch (op) {
        case "lte": if (!(a <= (v as number))) return false; break;
        case "lt": if (!(a < (v as number))) return false; break;
        case "gte": if (!(a >= (v as number))) return false; break;
        case "gt": if (!(a > (v as number))) return false; break;
        case "in": if (!(v as unknown[]).includes(actual)) return false; break;
        case "not": if (matchValue(actual, v)) return false; break;
        case "equals": if ((actual ?? null) !== (v ?? null)) return false; break;
        default: throw new Error(`fakeDb: unsupported where operator ${op}`);
      }
    }
    return true;
  }
  return (actual ?? null) === (cond ?? null);
}

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, cond]) => {
    if (k === "AND") return (cond as Row[]).every((c) => matches(row, c));
    if (k === "OR") return (cond as Row[]).some((c) => matches(row, c));
    return matchValue(row[k], cond);
  });
}

function sortRows(rows: Row[], orderBy: unknown): Row[] {
  if (!orderBy) return rows;
  const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]) as Row[];
  return [...rows].sort((a, b) => {
    for (const spec of keys) {
      for (const [field, dir] of Object.entries(spec)) {
        const av = a[field] as number | string;
        const bv = b[field] as number | string;
        if (av === bv) continue;
        const cmp = av < bv ? -1 : 1;
        return dir === "desc" ? -cmp : cmp;
      }
    }
    return 0;
  });
}

function scalars(row: Row): Row {
  return Object.fromEntries(
    Object.entries(row).filter(([, v]) => !Array.isArray(v) && !isPlainObject(v)),
  );
}

interface Spec {
  select?: Row;
  include?: Row;
  where?: Row;
  orderBy?: unknown;
}

function project(row: Row | null | undefined, spec: Spec | undefined): Row | null {
  if (row === null || row === undefined) return null;
  if (spec?.select) {
    const out: Row = {};
    for (const [key, v] of Object.entries(spec.select)) {
      if (!v) continue;
      if (key === "_count") {
        out._count = Object.fromEntries(
          Object.entries((v as Spec).select ?? {}).map(([rel]) => [rel, (row[rel] as Row[]).length]),
        );
        continue;
      }
      if (v === true) {
        const raw = row[key];
        out[key] = Array.isArray(raw)
          ? raw.map((r) => scalars(r as Row))
          : isPlainObject(raw)
            ? scalars(raw)
            : raw;
        continue;
      }
      out[key] = projectRelation(row[key], v as Spec);
    }
    return out;
  }
  const out = scalars(row);
  if (spec?.include) {
    for (const [key, v] of Object.entries(spec.include)) {
      if (!v) continue;
      if (key === "_count") {
        out._count = Object.fromEntries(
          Object.entries((v as Spec).select ?? {}).map(([rel]) => [rel, (row[rel] as Row[]).length]),
        );
        continue;
      }
      out[key] = v === true
        ? projectRelation(row[key], {})
        : projectRelation(row[key], v as Spec);
    }
  }
  return out;
}

function projectRelation(value: unknown, spec: Spec): unknown {
  if (Array.isArray(value)) {
    const filtered = (value as Row[]).filter((r) => matches(r, spec.where));
    return sortRows(filtered, spec.orderBy).map((r) => project(r, spec));
  }
  return project(value as Row | null, spec);
}

type Table = () => Row[];

function model(name: string, table: Table) {
  return {
    findUnique: async (args: Spec) => {
      logDb(`${name}.findUnique`, args as Row);
      const row = table().find((r) => matches(r, args.where));
      return project(row, args);
    },
    findUniqueOrThrow: async (args: Spec) => {
      logDb(`${name}.findUniqueOrThrow`, args as Row);
      const row = table().find((r) => matches(r, args.where));
      if (!row) throw new Error(`no ${name}`);
      return project(row, args);
    },
    findFirst: async (args: Spec = {}) => {
      logDb(`${name}.findFirst`, args as Row);
      const rows = sortRows(table().filter((r) => matches(r, args.where)), args.orderBy);
      return project(rows[0], args);
    },
    findMany: async (args: Spec = {}) => {
      logDb(`${name}.findMany`, args as Row);
      const rows = sortRows(table().filter((r) => matches(r, args.where)), args.orderBy);
      return rows.map((r) => project(r, args));
    },
    count: async (args: Spec = {}) => {
      logDb(`${name}.count`, args as Row);
      return table().filter((r) => matches(r, args.where)).length;
    },
  };
}

const f = () => harness.fixture;

export const fakeDb = {
  tournament: model("tournament", () => [f().tournament]),
  player: model("player", () => f().players),
  team: model("team", () => f().teams),
  registration: model("registration", () => []),
  round: model("round", () => f().rounds),
  pairing: model("pairing", () => f().rounds.flatMap((r) => r.pairings as Row[])),
  teamPairing: model("teamPairing", () => f().rounds.flatMap((r) => r.teamPairings as Row[])),
  categoryConfig: model("categoryConfig", () => f().categoryConfigs),
  prizeConfig: model("prizeConfig", () => f().prizeConfigs),
  reportLayout: model("reportLayout", () => f().reportLayouts),
  stage: model("stage", () => f().stages),
  stageSlot: model("stageSlot", () => f().stageSlots),
  stageGroup: model("stageGroup", () => f().stageGroups),
  broadcastGame: model("broadcastGame", () => []),
  // Team leagues (Phase 3): the match facts' round days and club venues (none in the fixtures).
  roundSchedule: model("roundSchedule", () => []),
  clubVenue: model("clubVenue", () => []),
  // Further stages as linked tournaments: none in the fixtures, and no call to record.
  tournamentFollowUp: { count: async () => 0, findUnique: async () => null, findMany: async () => [], findFirst: async () => null },
};

// ─── Deterministic calculator stand-ins ─────────────────────────────────────

interface Scope {
  stageId?: string;
  entrantIds?: string[];
}

function completedRounds(upToRound: number | undefined, scope: Scope | undefined): Row[] {
  return f().rounds.filter(
    (r) =>
      r.status === "COMPLETED" &&
      (upToRound === undefined || (r.roundNumber as number) <= upToRound) &&
      (!scope?.stageId || r.stageId === scope.stageId),
  );
}

function individualStandings(upToRound: number | undefined, scope: Scope | undefined, roster?: Row[]) {
  const rounds = completedRounds(upToRound, scope);
  const pool = (roster ?? f().players).filter(
    (p) => !scope?.entrantIds || scope.entrantIds.includes(p.id as string),
  );
  const scored = pool.map((p) => {
    let score = 0;
    for (const round of rounds) {
      for (const pairing of round.pairings as Row[]) {
        if (pairing.whitePlayerId === p.id) score += getScoreForWhite(pairing.result as never);
        else if (pairing.blackPlayerId === p.id) score += getScoreForBlack(pairing.result as never);
      }
    }
    return { p, score };
  });
  scored.sort((a, b) => b.score - a.score || (a.p.startingRank as number) - (b.p.startingRank as number));
  return {
    rows: scored.map(({ p, score }, i) => ({
      rank: i + 1,
      playerId: p.id as string,
      name: p.name as string,
      rating: p.ratingNational as number,
      currentRating: p.id === "p2" ? (p.ratingNational as number) + 15 : (p.ratingNational as number),
      startingRank: p.startingRank as number,
      score,
      tiebreaks: [
        { type: "BUCHHOLZ", value: score * 2 + 0.5 },
        { type: "SONNEBORN_BERGER", value: score * 1.25 },
      ],
      withdrawn: !p.active,
    })),
    tiebreakColumns: [
      { type: "BUCHHOLZ", abbreviation: "BH" },
      { type: "SONNEBORN_BERGER", abbreviation: "SB" },
    ],
    ratingPreviewOrder: "DWZ_FIRST" as const,
  };
}

function teamStandings(upToRound: number | undefined, scope: Scope | undefined) {
  const rounds = completedRounds(upToRound, scope);
  const pool = f().teams.filter((t) => !scope?.entrantIds || scope.entrantIds.includes(t.id as string));
  const scored = pool.map((t) => {
    let mp = 0;
    let gp = 0;
    for (const round of rounds) {
      for (const tp of round.teamPairings as Row[]) {
        const home = tp.homeTeamId === t.id;
        const away = tp.awayTeamId === t.id;
        if (!home && !away) continue;
        if (tp.awayTeamId === null) { mp += 2; gp += 1; continue; }
        const own = (home ? tp.homeScore : tp.awayScore) as number;
        const opp = (home ? tp.awayScore : tp.homeScore) as number;
        gp += own;
        mp += own > opp ? 2 : own === opp ? 1 : 0;
      }
    }
    const members = t.members as Row[];
    const avg = Math.round(
      members.reduce((s, m) => s + ((m.player as Row).ratingNational as number), 0) / members.length,
    );
    return { t, mp, gp, avg };
  });
  scored.sort((a, b) => b.mp - a.mp || b.gp - a.gp || (a.t.startingRank as number) - (b.t.startingRank as number));
  return {
    rows: scored.map(({ t, mp, gp, avg }, i) => ({
      rank: i + 1,
      teamId: t.id as string,
      name: t.name as string,
      shortName: null,
      averageRating: avg,
      startingRank: t.startingRank as number,
      matchPoints: mp,
      gamePoints: gp,
      tiebreaks: [{ type: "BUCHHOLZ", value: mp * 3 + 0.5 }],
    })),
    tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }],
  };
}

export const fakeCalculators = {
  calculateStandings: async (...args: unknown[]) => {
    logCall("calculateStandings", args);
    return individualStandings(args[1] as number | undefined, args[2] as Scope | undefined);
  },
  calculateTeamStandings: async (...args: unknown[]) => {
    logCall("calculateTeamStandings", args);
    return teamStandings(args[1] as number | undefined, args[2] as Scope | undefined);
  },
  calculateWamStandings: async (...args: unknown[]) => {
    logCall("calculateWamStandings", args);
    // One group per player label, in the WAM group order (the real derivation).
    const groups = groupWamPlayers(f().players as { group: string | null }[]).map(({ label: groupName }) => {
      const roster = f().players.filter((p) => p.group === groupName);
      return {
        groupName,
        playerCount: roster.length,
        totalRounds: 3,
        completedRounds: 2,
        standings: individualStandings(undefined, undefined, roster),
      };
    });
    return { groups };
  },
  calculateKoStandings: async (...args: unknown[]) => {
    logCall("calculateKoStandings", args);
    const ranks = [1, 2, 3, 3, 5, 5, 5, 5];
    return {
      entries: f().players.map((p, i) => ({
        rank: ranks[i] ?? 9,
        playerId: p.id,
        playerName: p.name,
        eliminatedInRound: i < 1 ? null : `round-${Math.min(i, 3)}`,
      })),
      isComplete: false,
    };
  },
  calculateTeamKoStandings: async (...args: unknown[]) => {
    logCall("calculateTeamKoStandings", args);
    const ranks = [1, 2, 3, 3];
    return {
      entries: f().teams.map((t, i) => ({
        rank: ranks[i] ?? 9,
        playerId: t.id,
        playerName: t.name,
        eliminatedInRound: i < 1 ? null : `round-${i}`,
      })),
      isComplete: false,
    };
  },
  loadProgressTable: async (...args: unknown[]) => {
    logCall("loadProgressTable", args);
    const opts = (args[1] ?? {}) as { upToRound?: number; scope?: Scope };
    const standings = individualStandings(opts.upToRound, opts.scope);
    return buildProgressTable(
      standings.rows.map((r) => ({ playerId: r.playerId, name: r.name, rating: r.rating, rank: r.rank, score: r.score, withdrawn: r.withdrawn })),
      completedRounds(opts.upToRound, opts.scope).map((r) => ({
        roundNumber: r.roundNumber as number,
        pairings: (r.pairings as Row[]).map((p) => ({
          whitePlayerId: p.whitePlayerId as string,
          blackPlayerId: p.blackPlayerId as string | null,
          result: p.result as string,
        })),
      })),
    );
  },
  loadTeamProgressTable: async (...args: unknown[]) => {
    logCall("loadTeamProgressTable", args);
    const opts = (args[1] ?? {}) as { upToRound?: number; scope?: Scope };
    const standings = teamStandings(opts.upToRound, opts.scope);
    return buildTeamProgressTable(
      standings.rows.map((r) => ({ teamId: r.teamId, name: r.name, rank: r.rank, matchPoints: r.matchPoints, gamePoints: r.gamePoints })),
      completedRounds(opts.upToRound, opts.scope).map((r) => ({
        roundNumber: r.roundNumber as number,
        teamPairings: (r.teamPairings as Row[]).map((tp) => ({
          homeTeamId: tp.homeTeamId as string,
          awayTeamId: tp.awayTeamId as string | null,
          homeScore: tp.homeScore as number,
          awayScore: tp.awayScore as number,
          boardPairings: (tp.boardPairings as Row[]).map((bp) => ({
            result: bp.result as string,
            blackPlayerId: bp.blackPlayerId as string | null,
          })),
        })),
      })),
      { pairingsAccordingTo: "GAME_POINTS_1_HALF_0", matchPointsForBye: 2, pointsForBye: 1, boardCount: 2 },
    );
  },
  loadStageStandings: async (...args: unknown[]) => {
    const [tournament, stage, opts] = args as [Row, Row, Row | undefined];
    logCall("loadStageStandings", [tournament.id, stage.id, opts ? { upToRound: opts.upToRound } : undefined]);
    if (isBracketSystem(stage.pairingSystem as string)) {
      const slots = f().stageSlots.filter((s) => s.stageId === stage.id);
      return {
        variant: "bracket",
        kind: "individual",
        decided: stage.status === "COMPLETED",
        rows: slots.map((s, i) => ({
          entrantId: s.playerId,
          rank: i + 1,
          name: f().players.find((p) => p.id === s.playerId)?.name,
        })),
      };
    }
    // A WAM stage: its WAM group tables, as the real loader answers them.
    if (isSystem(stage.pairingSystem as string, "WAM")) {
      const wam = groupWamPlayers(f().players as { id: string; group: string | null }[]);
      return {
        variant: "grouped",
        kind: "individual",
        groups: wam.map(({ label, members }, index) => ({
          groupId: label,
          index,
          label,
          standings: individualStandings(undefined, undefined, members as Row[]),
        })),
      };
    }
    // A grouped round-robin stage: one table per StageGroup, its slots' entrants.
    const groups = f()
      .stageGroups.filter((g) => g.stageId === stage.id)
      .sort((a, b) => (a.index as number) - (b.index as number));
    if (groups.length > 0) {
      const team = isTeamSystem(stage.pairingSystem as string);
      return {
        variant: "grouped",
        kind: team ? "team" : "individual",
        groups: groups.map((g) => {
          const entrantIds = f()
            .stageSlots.filter((s) => s.stageId === stage.id && s.groupId === g.id)
            .map((s) => slotEntrantId(s as { playerId: string | null; teamId: string | null }, team ? "team" : "individual") as string);
          const scope = { stageId: stage.id as string, entrantIds };
          const upTo = opts?.upToRound as number | undefined;
          return {
            groupId: g.id,
            index: g.index,
            label: g.label,
            standings: team ? teamStandings(upTo, scope) : individualStandings(upTo, scope),
          };
        }),
      };
    }
    return { variant: "score", kind: "individual", standings: individualStandings(opts?.upToRound as number | undefined, { stageId: stage.id as string }) };
  },
  loadFinalRanking: async (...args: unknown[]) => {
    const [tournament] = args as [Row];
    logCall("loadFinalRanking", [tournament.id]);
    const final = f().stages.every((s) => s.status === "COMPLETED");
    return {
      status: final ? "FINAL" : "PARTIAL",
      kind: "individual",
      // One point less per place: prizes are shared on equal points (D6),
      // so a ranking of equal scores would pool every prize.
      entries: f().players.map((p, i) => ({
        rank: i + 1,
        entrantId: p.id,
        score: f().players.length - i,
        exitStageId: i < 2 ? "stage-final" : i < 4 ? "stage-mid" : "stage-pre",
        exitStageName: i < 2 ? "Finale" : i < 4 ? "Zwischenrunde" : "Vorrunde",
        exitRank: i + 1,
        withdrawn: !p.active,
        stillCompeting: false,
      })),
    };
  },
  loadChromeData: async (...args: unknown[]) => {
    logCall("loadChromeData", args);
    const t = f().tournament;
    return {
      tournament: scalars(t),
      basePath: `/public/tournaments/${t.publicSlug as string}`,
      currentRound: 3,
      roundsPlayed: 2,
      event: null,
      editHref: undefined,
      playerCount: f().players.filter((p) => p.active).length,
      hasBroadcastGames: false,
    };
  },
};

// ─── Component stubs (page chrome that is not part of the characterization) ──

/** Renders a component's props as JSON so the chrome inputs are still pinned. */
export function propsStub(name: string) {
  return function Stub(props: Record<string, unknown>) {
    const { tournament, children, ...rest } = props as Record<string, unknown> & { children?: React.ReactNode };
    const shown = tournament && typeof tournament === "object"
      ? { ...rest, tournament: (tournament as Row).id }
      : rest;
    return (
      <div data-stub={name}>
        {stable(shown)}
        {children}
      </div>
    );
  };
}

export function LinkStub({ href, children, prefetch: _prefetch, ...rest }: Record<string, unknown> & { href: unknown; children?: React.ReactNode }) {
  void _prefetch;
  return (
    <a href={typeof href === "string" ? href : stable(href)} {...(rest as Record<string, string>)}>
      {children}
    </a>
  );
}

// Interpolation-aware translation mock: the values are part of the pinned text
// (e.g. "after round X of Y"), which the global setup mock drops.
export function translator(ns?: string) {
  return (key: string, values?: Record<string, unknown>) =>
    `${ns ? `${ns}.` : ""}${key}${values ? stable(values) : ""}`;
}

// ─── Rendering ──────────────────────────────────────────────────────────────

export async function renderPage(node: React.ReactNode): Promise<string> {
  const errors: unknown[] = [];
  const { prelude } = await prerender(node as React.ReactElement, {
    onError(err) {
      errors.push(err);
    },
  });
  const html = await new Response(prelude as ReadableStream).text();
  if (errors.length > 0) throw errors[0];
  return html;
}

/** One tag per line, for readable full-markup snapshots. */
export function pretty(html: string): string {
  return html.replace(/></g, ">\n<");
}

/**
 * Pins `Date.prototype.toLocale*String` to en-US / UTC when called without an
 * explicit locale or time zone: several report components format birth dates with
 * the MACHINE's default locale and time zone, which would make the snapshot depend
 * on where the tests run.
 */
export function pinLocaleDates(): () => void {
  const originals = {
    toLocaleDateString: Date.prototype.toLocaleDateString,
    toLocaleString: Date.prototype.toLocaleString,
    toLocaleTimeString: Date.prototype.toLocaleTimeString,
  };
  for (const name of Object.keys(originals) as (keyof typeof originals)[]) {
    const orig = originals[name];
    Date.prototype[name] = function pinned(
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return orig.call(this, locales ?? "en-US", { timeZone: "UTC", ...options });
    };
  }
  return () => {
    Object.assign(Date.prototype, originals);
  };
}

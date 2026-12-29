import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Characterization of the kiosk snapshot builders (maintainability refactoring,
 * Issue 3 / step C0, docs/plans/maintainability-refactoring.md).
 *
 * Pins TODAY's full output objects of `getStandingsSnapshot`,
 * `getCrosstableSnapshot` and `getPairingsSnapshot` for all seven tournament
 * types, together with every DB query and calculator call they make (arguments
 * and arity — `(id, round)` vs `(id, round, scope)`), so the later moves of the
 * standings dispatch (C2), category filter (C3) and crosstable loading
 * sequence (C4) can be proven output-identical.
 *
 * The DB is a small in-memory fake that honours the `where` filters the module
 * uses (tournamentId / status / stageId / roundNumber.lte / roundId / active),
 * so a moved loader that narrows or widens a query changes the snapshot. The
 * calculators are mocked with fixed outputs; the crosstable builders are REAL
 * (pure functions), so the crosstable rows are pinned end to end.
 *
 * Nothing here is "correct by design" — oddities are pinned as they are (see
 * the comments on the individual cases).
 */

// The league regulation option (struck matches) is off in these fixtures.
vi.mock("@/lib/tiebreak/struck-teams", () => ({ loadStruckTeamIds: vi.fn(async () => new Set<string>()) }));
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    categoryConfig: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    // Team leagues (Phase 3): the match facts' round days and club venues (none).
    roundSchedule: { findMany: vi.fn(async () => []) },
    clubVenue: { findMany: vi.fn(async () => []) },
    broadcastGame: { findMany: vi.fn() },
    stage: { findMany: vi.fn() },
    stageSlot: { findMany: vi.fn() },
    stageGroup: { findMany: vi.fn() },
  },
}));
vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: vi.fn() }));
vi.mock("@/lib/tiebreak/team-calculator", () => ({ calculateTeamStandings: vi.fn() }));
vi.mock("@/lib/wam/wam-calculator", () => ({ calculateWamStandings: vi.fn() }));

import { db } from "@/lib/db";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import {
  getCrosstableSnapshot,
  getMatchDaySnapshot,
  getPairingsSnapshot,
  getStandingsSnapshot,
} from "@/lib/kiosk/snapshots";

const FROZEN_NOW = new Date("2026-03-15T12:00:00.000Z");

const TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
] as const;
type Type = (typeof TYPES)[number];

// ─── Fixture data ──────────────────────────────────────────────────────────

interface FakeRound {
  id: string;
  tournamentId: string;
  roundNumber: number;
  status: "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED";
  stageId: string | null;
  chess960Sp: number | null;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
}

interface FakeStage {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: string;
  isPlayoff: boolean;
}

interface Store {
  meta: Record<string, unknown>;
  rounds: FakeRound[];
  stages: FakeStage[];
  slots: Record<string, { playerId: string | null; teamId: string | null }[]>;
  wam: boolean;
}

function meta(type: Type) {
  const ko = type === "KNOCKOUT" || type === "KNOCKOUT_TEAM";
  return {
    id: "t1",
    name: `Kiosk ${type}`,
    type,
    rounds: 5,
    koBracketFormat: ko ? "SINGLE_ELIMINATION" : null,
    koGrandFinalMode: null,
    ratedFide: type === "SWISS",
    fideRatingType: type === "SWISS" ? "STANDARD" : "NONE",
    sortingDisplay: "NATIONAL_RATING",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    koTotalRounds: ko ? 3 : null,
  };
}

function round(
  n: number,
  status: FakeRound["status"],
  over: Partial<FakeRound> = {},
): FakeRound {
  return {
    id: `r${n}`,
    tournamentId: "t1",
    roundNumber: n,
    status,
    stageId: null,
    chess960Sp: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    ...over,
  };
}

/** Classic tournament: rounds 1–2 completed, round 3 paired. */
function classicStore(type: Type): Store {
  return {
    meta: meta(type),
    rounds: [round(1, "COMPLETED"), round(2, "COMPLETED"), round(3, "PAIRED")],
    stages: [],
    slots: {},
    wam: type === "WAM",
  };
}

/**
 * Two-stage pipeline: SWISS qualifier (rounds 1–2, completed) → active stage 1
 * of `system` (round 3 completed, round 4 paired). The terminal stage is not
 * COMPLETED, so no final ranking is loaded.
 */
function pipelineStore(system: "ROUND_ROBIN" | "KNOCKOUT"): Store {
  const ko = system === "KNOCKOUT";
  return {
    meta: meta("SWISS"),
    rounds: [
      round(1, "COMPLETED", { stageId: "s0" }),
      round(2, "COMPLETED", { stageId: "s0" }),
      round(3, "COMPLETED", {
        stageId: "s1",
        ...(ko ? { koBracketType: "MAIN", koRoundIndex: 0 } : {}),
      }),
      round(4, "PAIRED", {
        stageId: "s1",
        ...(ko ? { koBracketType: "MAIN", koRoundIndex: 1 } : {}),
      }),
    ],
    stages: [
      { id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS", status: "COMPLETED", isPlayoff: false },
      { id: "s1", index: 1, name: "Finale", pairingSystem: system, status: "ACTIVE", isPlayoff: false },
    ],
    slots: {
      s1: [
        { playerId: "p1", teamId: null },
        { playerId: "p3", teamId: null },
      ],
    },
    wam: false,
  };
}

const PLAYERS = [
  { id: "p1", name: "Anna Alpha", birthDate: new Date("2012-06-15T00:00:00Z"), ratingNational: 1500, ratingInternational: 1600, sex: "F", active: true, group: "B" },
  { id: "p2", name: "Bert Beta", birthDate: new Date("1980-06-15T00:00:00Z"), ratingNational: 2100, ratingInternational: 2200, sex: "M", active: true, group: "B" },
  { id: "p3", name: "Cleo Gamma", birthDate: new Date("2011-06-15T00:00:00Z"), ratingNational: 1700, ratingInternational: 0, sex: "F", active: true, group: "A" },
  { id: "p4", name: "Dirk Delta", birthDate: new Date("2013-06-15T00:00:00Z"), ratingNational: 1200, ratingInternational: 0, sex: "M", active: false, group: "A" },
];
const playerById = new Map(PLAYERS.map((p) => [p.id, p]));

/** Individual pairings per round number. */
const PAIRINGS: Record<number, { white: string; black: string | null; result: string }[]> = {
  1: [
    { white: "p1", black: "p2", result: "WHITE_WIN" },
    { white: "p3", black: "p4", result: "DRAW" },
  ],
  2: [
    { white: "p3", black: "p1", result: "BLACK_WIN" },
    { white: "p2", black: "p4", result: "WHITE_WIN_FORFEIT" },
  ],
  3: [
    { white: "p1", black: "p3", result: "HALF_POINT_BYE" },
    { white: "p2", black: null, result: "BYE" },
  ],
  4: [{ white: "p1", black: "p3", result: "NOT_PLAYED" }],
};

const TEAMS = [
  { id: "T1", name: "SK Alpha" },
  { id: "T2", name: "SV Beta" },
  { id: "T3", name: "TSV Gamma" },
];
const teamById = new Map(TEAMS.map((t) => [t.id, t]));

/** Team matches per round number (null away = bye). */
const TEAM_MATCHES: Record<number, { home: string; away: string | null; hs: number | null; as: number | null; boards: string[] }[]> = {
  1: [
    { home: "T1", away: "T2", hs: 3, as: 1, boards: ["WHITE_WIN", "DRAW", "WHITE_WIN", "DRAW"] },
    { home: "T3", away: null, hs: 2, as: 0, boards: [] },
  ],
  2: [{ home: "T2", away: "T3", hs: 2, as: 2, boards: ["DRAW", "BLACK_WIN_FORFEIT", "WHITE_WIN", "DRAW"] }],
  3: [{ home: "T3", away: "T1", hs: null, as: null, boards: ["NOT_PLAYED", "NOT_PLAYED"] }],
  4: [{ home: "T1", away: "T3", hs: null, as: null, boards: ["NOT_PLAYED"] }],
};

// ─── Calculator outputs (fixed) ────────────────────────────────────────────

function individualStandings() {
  return {
    rows: [
      { rank: 1, playerId: "p1", name: "Anna Alpha", rating: 1500, score: 2, tiebreaks: [{ type: "BUCHHOLZ", value: 3.5 }], withdrawn: false, ratingNational: 1500, ratingInternational: 1600 },
      // Tied rank 2 — the category filter re-numbers ranks 1..n and loses ties.
      { rank: 2, playerId: "p3", name: "Cleo Gamma", rating: 1700, score: 1.5, tiebreaks: [{ type: "BUCHHOLZ", value: 3 }], ratingNational: 1700, ratingInternational: 0 },
      { rank: 2, playerId: "p2", name: "Bert Beta", rating: 2100, score: 1.5, tiebreaks: [{ type: "BUCHHOLZ", value: 3 }], withdrawn: false, ratingNational: 2100, ratingInternational: 2200 },
      { rank: 4, playerId: "p4", name: "Dirk Delta", rating: 1200, score: 0.5, tiebreaks: [{ type: "BUCHHOLZ", value: 2 }], withdrawn: true, ratingNational: 1200, ratingInternational: 0 },
    ],
    tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "Bh", label: "Buchholz" }],
    droppedTiebreaks: [],
    ratingPreviewOrder: "DWZ_FIRST",
  };
}

function teamStandings() {
  return {
    rows: [
      { rank: 1, teamId: "T1", name: "SK Alpha", shortName: "SKA", averageRating: 1900, matchPoints: 4, gamePoints: 5, tiebreaks: [{ type: "TEAM_BUCHHOLZ", value: 6 }], extra: "dropped" },
      { rank: 2, teamId: "T3", name: "TSV Gamma", shortName: null, averageRating: 1700, matchPoints: 3, gamePoints: 4, tiebreaks: [{ type: "TEAM_BUCHHOLZ", value: 5 }] },
      { rank: 3, teamId: "T2", name: "SV Beta", shortName: "SVB", averageRating: 1800, matchPoints: 1, gamePoints: 3, tiebreaks: [{ type: "TEAM_BUCHHOLZ", value: 4 }] },
    ],
    tiebreakColumns: [{ type: "TEAM_BUCHHOLZ", abbreviation: "MBh", label: "x" }],
  };
}

function wamStandings() {
  return {
    groups: [
      {
        groupName: "A",
        completedRounds: 2,
        totalRounds: 5,
        standings: {
          rows: [individualStandings().rows[1], individualStandings().rows[3]],
          tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "Bh" }],
          droppedTiebreaks: ["SONNEBORN_BERGER"],
        },
      },
      {
        groupName: "B",
        completedRounds: 2,
        totalRounds: 5,
        standings: {
          rows: [individualStandings().rows[0], individualStandings().rows[2]],
          tiebreakColumns: [],
          droppedTiebreaks: [],
        },
      },
    ],
  };
}

// ─── In-memory DB fake ─────────────────────────────────────────────────────

type Where = Record<string, unknown>;

function project<T extends Record<string, unknown>>(row: T, select?: Record<string, unknown>) {
  if (!select) return row;
  const out: Record<string, unknown> = {};
  for (const [key, on] of Object.entries(select)) if (on === true) out[key] = row[key];
  return out;
}

function individualPairings(store: Store, roundNumber: number) {
  return (PAIRINGS[roundNumber] ?? []).map((p, i) => {
    const w = playerById.get(p.white)!;
    const b = p.black ? playerById.get(p.black)! : null;
    return {
      id: `pr-${roundNumber}-${i + 1}`,
      roundId: `r${roundNumber}`,
      boardNumber: i + 1,
      whitePlayerId: w.id,
      blackPlayerId: b?.id ?? null,
      result: p.result,
      chess960Sp: null,
      whitePlayer: { id: w.id, name: w.name, group: store.wam ? w.group : null },
      blackPlayer: b ? { id: b.id, name: b.name, group: store.wam ? b.group : null } : null,
    };
  });
}

function teamPairings(roundNumber: number) {
  return (TEAM_MATCHES[roundNumber] ?? []).map((m, i) => ({
    id: `tp-${roundNumber}-${i + 1}`,
    roundId: `r${roundNumber}`,
    homeTeamId: m.home,
    awayTeamId: m.away,
    homeScore: m.hs,
    awayScore: m.as,
    homeTeam: teamById.get(m.home)!,
    awayTeam: m.away ? teamById.get(m.away)! : null,
    boardPairings: m.boards.map((result, b) => ({
      id: `bp-${roundNumber}-${i + 1}-${b + 1}`,
      boardNumber: b + 1,
      result,
      chess960Sp: null,
      whitePlayer: { name: `${m.home} board ${b + 1}` },
      blackPlayer: m.away ? { name: `${m.away} board ${b + 1}` } : null,
    })),
  }));
}

function installStore(store: Store) {
  vi.mocked(db.tournament.findUnique).mockImplementation((async () => store.meta) as never);
  vi.mocked(db.stage.findMany).mockImplementation((async () =>
    store.stages.map((s) => ({
      ...s,
      roundsList: store.rounds
        .filter((r) => r.stageId === s.id)
        .map((r) => ({ roundNumber: r.roundNumber, status: r.status })),
    }))) as never);
  vi.mocked(db.stageSlot.findMany).mockImplementation((async (args: { where: { stageId: string } }) =>
    store.slots[args.where.stageId] ?? []) as never);
  vi.mocked(db.stageGroup.findMany).mockImplementation((async () => []) as never);

  vi.mocked(db.round.findMany).mockImplementation((async (args: {
    where: Where & { roundNumber?: { lte?: number } };
    select?: Record<string, unknown>;
    include?: Record<string, unknown>;
  }) => {
    const where = args.where;
    const rows = store.rounds.filter(
      (r) =>
        r.tournamentId === where.tournamentId &&
        (where.status === undefined || r.status === where.status) &&
        (where.stageId === undefined || r.stageId === where.stageId) &&
        (where.roundNumber?.lte === undefined || r.roundNumber <= where.roundNumber.lte),
    );
    return rows.map((r) => {
      const base = project(r as unknown as Record<string, unknown>, args.select);
      // The knockout calculators (F-A8: the bracket ranking of a knockout's
      // table) select the rows of the round with their bracket slot.
      if (args.select?.pairings) {
        return {
          ...base,
          pairings: individualPairings(store, r.roundNumber).map((p, i) => ({
            koBracketSlot: i + 1,
            koMatchNumber: 1,
            whitePlayerId: p.whitePlayerId,
            blackPlayerId: p.blackPlayerId,
            result: p.result,
          })),
        };
      }
      if (args.select?.teamPairings) {
        return {
          ...base,
          teamPairings: teamPairings(r.roundNumber).map((tp, i) => ({
            koBracketSlot: i + 1,
            koMatchNumber: 1,
            homeTeamId: tp.homeTeamId,
            awayTeamId: tp.awayTeamId,
            homeScore: tp.homeScore ?? 0,
            awayScore: tp.awayScore ?? 0,
            boardPairings: tp.boardPairings.map((b) => ({ result: b.result })),
          })),
        };
      }
      if (args.include?.pairings) {
        return {
          ...base,
          pairings: individualPairings(store, r.roundNumber).map((p) => ({
            whitePlayerId: p.whitePlayerId,
            blackPlayerId: p.blackPlayerId,
            result: p.result,
          })),
        };
      }
      if (args.include?.teamPairings) {
        return {
          ...base,
          teamPairings: teamPairings(r.roundNumber).map((tp) => ({
            homeTeamId: tp.homeTeamId,
            awayTeamId: tp.awayTeamId,
            homeScore: tp.homeScore,
            awayScore: tp.awayScore,
          })),
        };
      }
      return base;
    });
  }) as never);

  const roundNumberOf = (roundId: string) =>
    store.rounds.find((r) => r.id === roundId)?.roundNumber ?? -1;
  vi.mocked(db.pairing.findMany).mockImplementation((async (args: { where: { roundId: string } }) =>
    individualPairings(store, roundNumberOf(args.where.roundId))) as never);
  vi.mocked(db.teamPairing.findMany).mockImplementation((async (args: { where: { roundId: string } }) =>
    teamPairings(roundNumberOf(args.where.roundId))) as never);
  vi.mocked(db.broadcastGame.findMany).mockImplementation((async (args: { where: { roundId: string } }) =>
    args.where.roundId === "r3" || args.where.roundId === "r4"
      ? [
          { id: "bg-live", status: "LIVE", pairingId: `pr-${roundNumberOf(args.where.roundId)}-1`, boardPairingId: null },
          { id: "bg-done", status: "FINISHED", pairingId: null, boardPairingId: `bp-${roundNumberOf(args.where.roundId)}-1-1` },
        ]
      : []) as never);

  vi.mocked(db.categoryConfig.findUnique).mockImplementation((async (args: { where: { id: string } }) => {
    switch (args.where.id) {
      case "cat-u14":
        return { tournamentId: "t1", type: "AGE", minValue: null, maxValue: 2011, genderFilter: null };
      case "cat-rating":
        return { tournamentId: "t1", type: "RATING", minValue: null, maxValue: 2200, genderFilter: null };
      case "cat-rating-f":
        return { tournamentId: "t1", type: "RATING", minValue: 1600, maxValue: 2000, genderFilter: "F" };
      case "cat-foreign":
        return { tournamentId: "other", type: "AGE", minValue: null, maxValue: 2012, genderFilter: null };
      default:
        return null;
    }
  }) as never);
  vi.mocked(db.player.findMany).mockImplementation((async (args: { where: Where }) =>
    PLAYERS.filter(
      (p) => args.where.active === undefined || p.active === args.where.active,
    ).map(({ id, birthDate, ratingNational, ratingInternational, sex, name }) => ({
      id,
      name,
      birthDate,
      ratingNational,
      ratingInternational,
      sex,
    }))) as never);
  vi.mocked(db.team.findMany).mockImplementation((async () => TEAMS) as never);

  vi.mocked(calculateStandings).mockImplementation((async () => individualStandings()) as never);
  vi.mocked(calculateTeamStandings).mockImplementation((async () => teamStandings()) as never);
  vi.mocked(calculateWamStandings).mockImplementation((async () => wamStandings()) as never);
}

/** Every DB / calculator call made, in call order per function. */
function callLog() {
  const log: Record<string, unknown[]> = {};
  for (const [model, methods] of Object.entries(db as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>)) {
    for (const [method, fn] of Object.entries(methods)) {
      if (fn.mock.calls.length) log[`db.${model}.${method}`] = fn.mock.calls;
    }
  }
  const calculators = { calculateStandings, calculateTeamStandings, calculateWamStandings };
  for (const [name, fn] of Object.entries(calculators)) {
    const calls = vi.mocked(fn).mock.calls;
    if (calls.length) log[name] = calls.map((args) => ({ arity: args.length, args }));
  }
  return log;
}

/**
 * What a case pins: the snapshot object, its top-level key ORDER (the snapshot
 * serializer sorts keys, but the polling endpoints send `JSON.stringify` order),
 * and every DB / calculator call made while building it.
 */
function pin(snapshot: object) {
  return { keyOrder: Object.keys(snapshot), snapshot, calls: callLog() };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FROZEN_NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── getStandingsSnapshot ──────────────────────────────────────────────────

type StandingsCase = { label: string; upToRound?: number; categoryId?: string };
const STANDINGS_CASES: StandingsCase[] = [
  { label: "default" },
  { label: "upToRound=1", upToRound: 1 },
  // Born 2011 or later: p1, p3 and the inactive p4 — p4 is dropped because
  // the player query only loads active players.
  { label: "category AGE (born >= 2011)", categoryId: "cat-u14" },
];

describe("getStandingsSnapshot — classic tournaments", () => {
  const matrix = TYPES.flatMap((type) =>
    STANDINGS_CASES.map((c) => ({ type, ...c })),
  );

  test.each(matrix)("$type · $label", async ({ type, upToRound, categoryId }) => {
    installStore(classicStore(type));
    const snapshot = await getStandingsSnapshot("t1", upToRound, categoryId);
    expect(pin(snapshot)).toMatchSnapshot();
  });

  test.each(TYPES)("%s · no completed round", async (type) => {
    const store = classicStore(type);
    store.rounds = [round(1, "PAIRED")];
    installStore(store);
    const snapshot = await getStandingsSnapshot("t1", undefined, "cat-u14");
    expect(pin(snapshot)).toMatchSnapshot();
  });

  test.each([
    // p1/p2/p3 match; the tied rank 2 (p3, p2) stays shared (F-B6).
    { label: "RATING under 2200 (ties kept)", categoryId: "cat-rating" },
    { label: "RATING band 1600–1999 + female", categoryId: "cat-rating-f" },
    { label: "category of another tournament (ignored)", categoryId: "cat-foreign" },
    { label: "unknown category id (ignored)", categoryId: "cat-missing" },
  ])("SWISS · $label", async ({ categoryId }) => {
    installStore(classicStore("SWISS"));
    const snapshot = await getStandingsSnapshot("t1", undefined, categoryId);
    expect(pin(snapshot)).toMatchSnapshot();
  });
});

describe("getStandingsSnapshot — multi-stage pipeline", () => {
  test.each(["ROUND_ROBIN", "KNOCKOUT"] as const)(
    "SWISS → %s (active stage 1) · with category",
    async (system) => {
      installStore(pipelineStore(system));
      const snapshot = await getStandingsSnapshot("t1", undefined, "cat-u14");
      expect(pin(snapshot)).toMatchSnapshot();
    },
  );
});

// ─── getCrosstableSnapshot ─────────────────────────────────────────────────

describe("getCrosstableSnapshot", () => {
  test.each(TYPES)("%s · classic", async (type) => {
    installStore(classicStore(type));
    const snapshot = await getCrosstableSnapshot("t1");
    expect(pin(snapshot)).toMatchSnapshot();
  });

  test.each(TYPES)("%s · no completed round", async (type) => {
    const store = classicStore(type);
    store.rounds = [round(1, "PAIRED")];
    installStore(store);
    const snapshot = await getCrosstableSnapshot("t1");
    expect(pin(snapshot)).toMatchSnapshot();
  });

  test.each(["ROUND_ROBIN", "KNOCKOUT"] as const)(
    "multi-stage SWISS → %s (active stage 1)",
    async (system) => {
      installStore(pipelineStore(system));
      const snapshot = await getCrosstableSnapshot("t1");
      expect(pin(snapshot)).toMatchSnapshot();
    },
  );
});

// ─── getPairingsSnapshot ───────────────────────────────────────────────────

describe("getPairingsSnapshot", () => {
  const matrix = TYPES.flatMap((type) => [
    { type, label: "default round", selectedRound: undefined as number | undefined },
    { type, label: "selectedRound=1", selectedRound: 1 },
  ]);

  test.each(matrix)("$type · $label", async ({ type, selectedRound }) => {
    installStore(classicStore(type));
    const snapshot = await getPairingsSnapshot("t1", selectedRound);
    expect(pin(snapshot)).toMatchSnapshot();
  });

  // An unknown round falls back to the last paired round (round 3 here).
  test("SWISS · selectedRound=9 (no such round)", async () => {
    installStore(classicStore("SWISS"));
    const snapshot = await getPairingsSnapshot("t1", 9);
    expect(pin(snapshot)).toMatchSnapshot();
  });

  test.each(TYPES)("%s · nothing paired yet (empty variant)", async (type) => {
    const store = classicStore(type);
    store.rounds = [round(1, "PENDING")];
    installStore(store);
    const snapshot = await getPairingsSnapshot("t1");
    expect(pin(snapshot)).toMatchSnapshot();
  });

  test.each(["ROUND_ROBIN", "KNOCKOUT"] as const)(
    "multi-stage SWISS → %s (active stage 1)",
    async (system) => {
      installStore(pipelineStore(system));
      const snapshot = await getPairingsSnapshot("t1");
      expect(pin(snapshot)).toMatchSnapshot();
    },
  );
});

// ─── getMatchDaySnapshot (team leagues, Phase 6 item 8) ────────────────────

describe("getMatchDaySnapshot", () => {
  // None of these fixtures is a division of a league season (no event): every
  // type answers the `unsupported` variant after its one tournament read.
  test.each(TYPES)("%s · outside a league season (unsupported variant)", async (type) => {
    installStore(classicStore(type));
    const snapshot = await getMatchDaySnapshot("t1");
    expect(pin(snapshot)).toMatchSnapshot();
  });
});

// src/app/api/tournaments/[id]/export/__tests__/excel-sheet-names.test.ts
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Worksheet names of `GET /api/tournaments/[id]/export/excel`
 * (docs/plans/maintainability-refactoring.md, Issue 3 follow-up 1).
 *
 * ExcelJS throws on a duplicate (case-insensitive), an empty name, any of
 * `\ / ? * [ ] :`, a leading/trailing apostrophe and the reserved "History";
 * a throw inside a builder is the route's admin-alerting 500. Excel itself
 * also refuses a name over 31 characters (ExcelJS silently truncates, which
 * can create a duplicate). This file checks, through the real route and real
 * builders, that every workbook it answers has legal, unique sheet names:
 * every report type × every tournament type, single and bulk, multi-stage
 * pipelines, repeated bulk entries, hostile player and stage names, and long
 * hostile translations (the progress sheet and the stage overall sheet take
 * their names from the locale).
 *
 * Mocks follow excel-characterization.test.ts: db, guard, translations and
 * the standings / progress / stage loaders. Every builder is real.
 */

/** "keys": namespaced keys like the characterization; "hostile": long, illegal. */
let translationMode: "keys" | "hostile" = "keys";
const HOSTILE_TRANSLATION =
  "'Ein: sehr/langer \\ Titel? [mit] *allen* verbotenen Zeichen'";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => {
    return (key: string, values?: Record<string, unknown>) =>
      translationMode === "hostile"
        ? `${HOSTILE_TRANSLATION} ${values ? JSON.stringify(values) : ""}`
        : `${ns ? `${ns}.` : ""}${key}${values ? JSON.stringify(values) : ""}`;
  }),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const calculateStandings = vi.fn();
const calculateTeamStandings = vi.fn();
const loadProgressTable = vi.fn();
const loadTeamProgressTable = vi.fn();
const loadKnockoutProgressTable = vi.fn();
const loadStageStandings = vi.fn();
const loadEntrantNames = vi.fn();
const loadFinalRanking = vi.fn();

vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: (...a: unknown[]) => calculateStandings(...a),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: (...a: unknown[]) => calculateTeamStandings(...a),
}));
vi.mock("@/lib/reports/progress-data", () => ({
  loadProgressTable: (...a: unknown[]) => loadProgressTable(...a),
  loadTeamProgressTable: (...a: unknown[]) => loadTeamProgressTable(...a),
}));
// A knockout's progress table (F-C3): the bracket fixture of the helpers.
vi.mock("@/lib/reports/knockout-progress-data", () => ({
  loadKnockoutProgressTable: (...a: unknown[]) => loadKnockoutProgressTable(...a),
}));
vi.mock("@/lib/stages/standings", () => ({
  loadStageStandings: (...a: unknown[]) => loadStageStandings(...a),
  loadEntrantNames: (...a: unknown[]) => loadEntrantNames(...a),
}));
vi.mock("@/lib/stages/final-ranking", () => ({
  loadFinalRanking: (...a: unknown[]) => loadFinalRanking(...a),
}));
// A knockout's score tables are ranked by the bracket (F-B6): an empty
// bracket ranking (every row unranked) is enough for the sheet names.
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: async () => ({ entries: [], isComplete: false }),
  calculateTeamKoStandings: async () => ({ entries: [], isComplete: false }),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
    // Team leagues (Phase 3): the match facts' round days and club venues (none).
    roundSchedule: { findMany: async () => [] },
    clubVenue: { findMany: async () => [] },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/export/excel/route";
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import { isReportAvailable } from "@/lib/reports/availability";
import { bulkDialogReportTypes } from "@/components/reports/bulk-output-logic";
import { EXCEL_REPORTS } from "@/lib/export/excel-reports";
import {
  TOURNAMENT_TYPES,
  dumpWorkbook,
  isTeamType,
  makeKnockoutProgressTable,
  makeProgressTable,
  makeStage,
  makeStandings,
  makeTeamProgressTable,
  makeTeamStandings,
  makeTournament,
  type SheetDump,
  type TournamentFixture,
  type TournamentTypeName,
} from "./helpers/excel-characterization-fixtures";

const params = Promise.resolve({ id: "t1" });
const REPORT_KEYS = REPORT_TYPES.map((r) => r.key);
const KO_TYPES: readonly TournamentTypeName[] = ["KNOCKOUT", "KNOCKOUT_TEAM"];
const NON_KO_TYPES = TOURNAMENT_TYPES.filter((t) => !KO_TYPES.includes(t));
/** Print-only types: single mode answers 400 (it was a 500, follow-up 2). */
const WITHOUT_BUILDER = REPORT_KEYS.filter((k) => EXCEL_REPORTS[k] === null);

// ─── Harness ────────────────────────────────────────────────────────────────

interface RunResult {
  status: number;
  sheets: SheetDump[] | null;
  text: string;
}

async function run(
  query: string,
  fixture: TournamentFixture,
  stages: unknown[] = [makeStage()],
): Promise<RunResult> {
  tournamentFindUnique.mockResolvedValue(fixture);
  stageFindMany.mockResolvedValue(stages);
  vi.mocked(console.error).mockClear();
  const res = await GET(
    new Request(`https://x/api/tournaments/t1/export/excel${query}`),
    { params },
  );
  if (res.headers.get("Content-Type")?.includes("spreadsheetml")) {
    return { status: res.status, sheets: await dumpWorkbook(await res.arrayBuffer()), text: "" };
  }
  // A 500 body is the translated generic message; the thrown error is logged.
  const logged = vi.mocked(console.error).mock.calls.map((c) => String(c[1] ?? c[0]));
  return { status: res.status, sheets: null, text: `${await res.text()} ${logged.join(" | ")}` };
}

/** Every Excel rule a worksheet name must satisfy; [] = legal. */
function sheetNameViolations(name: string): string[] {
  const out: string[] = [];
  if (name.trim().length === 0) out.push("empty");
  if (name.length > 31) out.push(`longer than 31 (${name.length})`);
  if (/[\\/?*[\]:]/.test(name)) out.push("illegal character");
  if (/^'|'$/.test(name)) out.push("leading/trailing apostrophe");
  if (name.toLowerCase() === "history") out.push("reserved name History");
  return out;
}

/** Legal and unique (case-insensitive) sheet names; returns the names. */
function expectLegalUniqueNames(result: RunResult, label: string): string[] {
  expect(result.status, `${label}: ${result.text}`).toBe(200);
  const names = (result.sheets ?? []).map((s) => s.name);
  for (const name of names) {
    expect(sheetNameViolations(name), `${label}: sheet ${JSON.stringify(name)}`).toEqual([]);
  }
  const lower = names.map((n) => n.toLowerCase());
  expect(new Set(lower).size, `${label}: duplicate sheet names in ${JSON.stringify(names)}`).toBe(
    lower.length,
  );
  return names;
}

/** The fixture's tournament offers the report (the fixture is FIDE-rated). */
const offered = (type: TournamentTypeName, report: ReportType) =>
  isReportAvailable(report, { tournamentType: type, ratedFide: true });

/**
 * The bulk dialog's "everything" Excel request: every type its Excel mode
 * lists for the tournament, round-specific types for rounds 1+2.
 */
function allReportsBulk(type: TournamentTypeName, rounds: number[] = [1, 2]) {
  return bulkDialogReportTypes("excel", { tournamentType: type, ratedFide: true }).flatMap((r) =>
    r.roundSpecific ? rounds.map((n) => `${r.key}:${n}`) : [r.key],
  ).join(",");
}

/**
 * Player names that break naive sheet naming in player-cards and IT1:
 * illegal characters, an apostrophe exactly on the 31-char cut, a name that is
 * only illegal characters, and a long name.
 */
const HOSTILE_PLAYER_NAMES = [
  "O'Brien: Seán/Sean [GM]*?",
  // "2 - " + 26 chars puts the apostrophe at index 30, the last kept char.
  `${"A".repeat(26)}'s-Gravenhage, Jan`,
  "[]:*?/\\",
  "Maximilian-Alexander von Hohenzollern-Sigmaringen",
  "History",
  "Foxtrot, Finn",
];

function hostileFixture(type: TournamentTypeName, stageIds?: [string, string, string]) {
  const fixture = makeTournament({ type, stageIds });
  const rename = new Map(fixture.players.map((p, i) => [p.id, HOSTILE_PLAYER_NAMES[i]]));
  const renameRef = <T extends { id: string; name: string } | null>(ref: T): T =>
    ref ? { ...ref, name: rename.get(ref.id) ?? ref.name } : ref;
  return {
    ...fixture,
    players: fixture.players.map((p) => ({ ...p, name: rename.get(p.id) ?? p.name })),
    roundsList: fixture.roundsList.map((round) => ({
      ...round,
      pairings: (round.pairings as { whitePlayer: { id: string; name: string } | null; blackPlayer: { id: string; name: string } | null }[]).map((p) => ({
        ...p,
        whitePlayer: renameRef(p.whitePlayer),
        blackPlayer: renameRef(p.blackPlayer),
      })),
    })),
  } as TournamentFixture;
}

function mockStageLoaders(kind: "individual" | "team") {
  const team = kind === "team";
  loadStageStandings.mockImplementation(
    async (_t: unknown, stage: { id: string; index: number; name: string; pairingSystem: string; status: string; isPlayoff: boolean }) => {
      const meta = {
        stageId: stage.id,
        stageIndex: stage.index,
        stageName: stage.name,
        pairingSystem: stage.pairingSystem,
        stageStatus: stage.status,
        isPlayoff: stage.isPlayoff,
        kind,
      };
      if (stage.pairingSystem.includes("KNOCKOUT") || stage.pairingSystem.includes("BRACKET")) {
        const rows = team
          ? [{ rank: 1, entrantId: "team1", teamId: "team1", name: "Adler Nord" }]
          : [{ rank: 1, entrantId: "p1", playerId: "p1", name: "Alpha, Ada" }];
        return { ...meta, variant: "bracket", decided: false, rows, tiebreakColumns: [] };
      }
      return { ...meta, variant: "score", standings: team ? makeTeamStandings() : makeStandings() };
    },
  );
  loadFinalRanking.mockImplementation(async () => ({
    status: "PARTIAL",
    multiStage: true,
    terminalStageId: "s1",
    terminalStageComplete: false,
    kind,
    stages: [],
    entries: (team ? ["team1", "team2"] : ["p1", "p2"]).map((id, i) => ({
      entrantId: id,
      rank: i + 1,
      exitStageId: "s0",
      exitStageIndex: 0,
      exitStageName: "Vorrunde",
      exitStageSystem: "SWISS",
      exitRank: i + 1,
      boundaryStageIndex: 0,
      boundaryRank: i + 1,
      score: 2 - i,
      tiebreaks: [],
    })),
  }));
  loadEntrantNames.mockImplementation(async () =>
    team ? { team1: "Adler Nord", team2: "Bären Süd" } : { p1: "Alpha, Ada", p2: "Bravo, Bert" },
  );
}

/** Pipelines per family; stage names collide with report sheets or are illegal. */
function pipelineStages(type: TournamentTypeName, names: [string, string]) {
  const team = isTeamType(type);
  const first = team ? "SWISS_TEAM" : "SWISS";
  const second = team ? "KNOCKOUT_TEAM" : "KNOCKOUT";
  return [
    makeStage({ id: "s0", index: 0, name: names[0], pairingSystem: first, status: "COMPLETED" }),
    makeStage({ id: "s1", index: 1, name: names[1], pairingSystem: second, status: "ACTIVE" }),
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  translationMode = "keys";
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  calculateStandings.mockImplementation(async () => makeStandings());
  calculateTeamStandings.mockImplementation(async () => makeTeamStandings());
  loadProgressTable.mockImplementation(async () => makeProgressTable());
  loadTeamProgressTable.mockImplementation(async () => makeTeamProgressTable());
  loadKnockoutProgressTable.mockImplementation(async (_id: string, system: string) =>
    makeKnockoutProgressTable(system === "KNOCKOUT_TEAM"),
  );
});

afterEach(() => {
  translationMode = "keys";
});

// ─── Follow-up 1: standings + standings-2col in one bulk workbook ───────────

describe("bulk standings + standings-2col", () => {
  test.each(NON_KO_TYPES)("%s: 200 with both sheets, the second one suffixed", async (type) => {
    const result = await run("?bulk=true&reports=standings:1,standings-2col:1", makeTournament({ type }));
    expect(result.status, result.text).toBe(200);
    const sheets = result.sheets ?? [];
    expect(sheets.map((s) => s.name)).toEqual(["Standings R1", "Standings R1 (2)"]);
    // standings-2col shares the standings builder (follow-up 7): same content.
    const { name: _a, ...first } = sheets[0];
    const { name: _b, ...second } = sheets[1];
    expect(second).toEqual(first);
  });

  test.each(NON_KO_TYPES)("%s: the bulk dialog's all-reports request answers 200", async (type) => {
    const result = await run(`?bulk=true&reports=${allReportsBulk(type)}`, makeTournament({ type }));
    const names = expectLegalUniqueNames(result, type);
    expect(names).toEqual(
      expect.arrayContaining(["Standings R1", "Standings R2", "Standings R1 (2)", "Standings R2 (2)"]),
    );
  });

  test.each(KO_TYPES)("%s: both are built, ranked by the bracket (F-B6), alone or mixed", async (type) => {
    const alone = await run("?bulk=true&reports=standings:1,standings-2col:1", makeTournament({ type }));
    expect(alone.status, alone.text).toBe(200);
    expect((alone.sheets ?? []).map((s) => s.name)).toEqual(["Standings R1", "Standings R1 (2)"]);
    const mixed = await run("?bulk=true&reports=standings:1,standings-2col:1,starting-rank", makeTournament({ type }));
    expect(mixed.status, mixed.text).toBe(200);
    expect((mixed.sheets ?? []).map((s) => s.name)).toEqual(["Standings R1", "Standings R1 (2)", "Starting Rank"]);
  });

});

// ─── Repeated and flooding bulk entries ─────────────────────────────────────
//
// Duplicate names no longer throw, so a repeated entry would be built again
// for every repetition (`player-cards` × 1,000 on a 500-player tournament is
// half a million worksheets). Identical entries — same type, same round once
// parsed; the round is dropped for types that are not round-specific — are
// built once, and the number of distinct built entries is capped by what a
// tournament can legitimately offer.

/** Report types with an Excel builder (print-only types are skipped in bulk). */
const BUILDABLE = REPORT_TYPES.filter((r) => EXCEL_REPORTS[r.key] !== null);
const NOT_ROUND_SPECIFIC = BUILDABLE.filter((r) => !r.roundSpecific).map((r) => r.key);

/**
 * The most distinct entries an honest request can name: one per report type
 * that ignores the round, and per round-specific type one per existing round
 * (a round-less entry of such a type is refused with 400).
 */
/** The fixtures are no league divisions: the two league reports are not offered and do not count. */
const LEAGUE_ONLY = new Set(["league-top-scorers", "league-team-season"]);
function legitimateEntryCount(roundCount: number) {
  return BUILDABLE.filter((r) => !LEAGUE_ONLY.has(r.key)).reduce((n, r) => n + (r.roundSpecific ? roundCount : 1), 0);
}

describe("repeated bulk entries are built once", () => {
  test.each(NON_KO_TYPES)("%s: standings:1 × 200 → one Standings R1 sheet", async (type) => {
    const reports = Array.from({ length: 200 }, () => "standings:1").join(",");
    const result = await run(`?bulk=true&reports=${reports}`, makeTournament({ type }));
    expect(result.status, result.text).toBe(200);
    expect((result.sheets ?? []).map((s) => s.name)).toEqual(["Standings R1"]);
    const calc = isTeamType(type) ? calculateTeamStandings : calculateStandings;
    expect(calc).toHaveBeenCalledTimes(1);
  });

  test("a round is compared after parsing: standings:1 and standings:01 are one entry", async () => {
    const result = await run("?bulk=true&reports=standings:1,standings:01", makeTournament({ type: "SWISS" }));
    expect((result.sheets ?? []).map((s) => s.name)).toEqual(["Standings R1"]);
  });

  test.each(TOURNAMENT_TYPES.filter((t) => offered(t, "player-cards")))("%s: repeated player-cards are built once", async (type) => {
    const fixture = makeTournament({ type });
    const single = await run("?bulk=true&reports=player-cards", fixture);
    const once = expectLegalUniqueNames(single, `${type} once`);
    expect(once.length).toBeGreaterThan(0);
    // A round on a type that is not round-specific changes nothing either.
    const repeated = [
      ...Array.from({ length: 300 }, () => "player-cards"),
      "player-cards:1",
      "player-cards:2",
    ].join(",");
    const result = await run(`?bulk=true&reports=${repeated}`, fixture);
    expect(expectLegalUniqueNames(result, type)).toEqual(once);
    expect(result.sheets).toEqual(single.sheets);
  });

  // Why the round can be dropped from those entries: their builders ignore it.
  const ignoresRound = TOURNAMENT_TYPES.flatMap((type) =>
    NOT_ROUND_SPECIFIC.map((report) => [type, report] as const),
  ).filter(([type, report]) => offered(type, report));
  test.each(ignoresRound)("%s × %s: the workbook does not depend on the round", async (type, report) => {
    const fixture = makeTournament({ type });
    const r1 = await run(`?type=${report}&round=1`, fixture);
    const r2 = await run(`?type=${report}&round=2`, fixture);
    expect(r1.status, r1.text).toBe(200);
    expect(r2.sheets).toEqual(r1.sheets);
  });
});

describe("the number of distinct bulk entries is bounded", () => {
  test("the bound for the 3-round fixture is 11 + 4 × 3 = 23 (no league division: the league reports do not count)", () => {
    expect(makeTournament({ type: "SWISS" }).roundsList).toHaveLength(3);
    expect(legitimateEntryCount(3)).toBe(23);
  });

  test.each(NON_KO_TYPES)("%s: exactly the bound answers 200 with one sheet each", async (type) => {
    const fixture = makeTournament({ type });
    const max = legitimateEntryCount(fixture.roundsList.length);
    const reports = Array.from({ length: max }, (_, i) => `standings:${i + 1}`).join(",");
    const result = await run(`?bulk=true&reports=${reports}`, fixture);
    expect(expectLegalUniqueNames(result, type)).toHaveLength(max);
  });

  test.each(NON_KO_TYPES)("%s: one more distinct entry answers 400", async (type) => {
    const fixture = makeTournament({ type });
    const max = legitimateEntryCount(fixture.roundsList.length);
    const reports = Array.from({ length: max + 1 }, (_, i) => `standings:${i + 1}`).join(",");
    const result = await run(`?bulk=true&reports=${reports}`, fixture);
    expect(result.status).toBe(400);
    expect(result.text).toContain(`apiError.bulkReportsLimit${JSON.stringify({ count: max + 1, max })}`);
    expect(calculateStandings).not.toHaveBeenCalled();
    expect(calculateTeamStandings).not.toHaveBeenCalled();
  });

  test("unknown and print-only entries are refused by name before the bound is checked", async () => {
    const reports = [
      ...Array.from({ length: 300 }, (_, i) => `no-such-report-${i}`),
      "name-cards",
      "game-protocols:1",
      "game-protocols:2",
      "prize-list",
      "starting-rank",
    ].join(",");
    const result = await run(`?bulk=true&reports=${reports}`, makeTournament({ type: "SWISS" }));
    expect(result.status, result.text).toBe(400);
    expect(result.text).toMatch(/^apiError\.invalidReportType: no-such-report-0, /);
    // Each type named once, in request order.
    expect(result.text.trim()).toMatch(/no-such-report-299, name-cards, game-protocols, prize-list$/);
    expect(result.text).not.toContain("starting-rank");
  });


  // A round that does not exist builds the empty sheet (as bulk print prints
  // the empty report), so such entries count against the bound.
  test("entries for rounds that do not exist count", async () => {
    const reports = Array.from({ length: 300 }, (_, i) => `pairings:${i + 100}`).join(",");
    const result = await run(`?bulk=true&reports=${reports}`, makeTournament({ type: "SWISS" }));
    expect(result.status).toBe(400);
    expect(result.text).toContain("apiError.bulkReportsLimit");
  });

  test("the bulk dialog's largest request (every type, every round) stays under the bound", async () => {
    const fixture = makeTournament({ type: "SWISS" });
    const rounds = fixture.roundsList.map((r) => r.roundNumber);
    expectLegalUniqueNames(await run(`?bulk=true&reports=${allReportsBulk("SWISS", rounds)}`, fixture), "SWISS");
  });
});

// ─── Property: every combination yields legal, unique names ─────────────────

describe("sheet names are legal and unique in every workbook", () => {
  const families = [
    ["plain data, namespaced keys", (type: TournamentTypeName) => makeTournament({ type }), "keys"],
    ["hostile player names, hostile translations", hostileFixture, "hostile"],
  ] as const;

  describe.each(families)("%s", (_label, fixtureFor, mode) => {
    beforeEach(() => {
      translationMode = mode;
    });

    test.each(TOURNAMENT_TYPES)("%s: bulk with every report type (rounds 1+2)", async (type) => {
      expectLegalUniqueNames(await run(`?bulk=true&reports=${allReportsBulk(type)}`, fixtureFor(type)), type);
    });

    // Identical entries are built once: requesting everything twice yields the
    // same sheets as requesting it once (it used to add a " (2)" copy of each).
    test.each(TOURNAMENT_TYPES)("%s: bulk with every entry requested twice", async (type) => {
      const once = expectLegalUniqueNames(
        await run(`?bulk=true&reports=${allReportsBulk(type)}`, fixtureFor(type)),
        `${type} once`,
      );
      const twice = `${allReportsBulk(type)},${allReportsBulk(type)}`;
      const names = expectLegalUniqueNames(await run(`?bulk=true&reports=${twice}`, fixtureFor(type)), type);
      expect(names).toEqual(once);
    });

    const singles = TOURNAMENT_TYPES.flatMap((type) => REPORT_KEYS.map((report) => [type, report] as const));
    test.each(singles)("%s × %s: single report", async (type, report) => {
      const result = await run(`?type=${report}&round=1`, fixtureFor(type));
      if (WITHOUT_BUILDER.includes(report)) {
        expect(result.status).toBe(400); // no Excel builder (was a 500, follow-up 2)
        return;
      }
      if (!offered(type, report)) {
        expect(result.status).toBe(400); // not offered for the tournament
        return;
      }
      expectLegalUniqueNames(result, `${type} × ${report}`);
    });
  });

  const stageNameSets: [string, [string, string]][] = [
    ["stage names equal to report sheets", ["Statistics", "Starting Rank"]],
    ["two stages with the same name", ["Stichkampf", "STICHKAMPF"]],
    ["illegal, long and reserved stage names", ["Vorrunde: Gruppe A/B [Elo*?] — sehr langer Name", "History"]],
    ["blank-after-sanitizing stage names", ["[]:*?/\\", "''"]],
  ];

  describe.each(stageNameSets)("multi-stage pipeline: %s", (_label, names) => {
    test.each(TOURNAMENT_TYPES.filter((t) => t === "SWISS" || t === "SWISS_TEAM"))(
      "%s: bulk with every report type, namespaced and hostile translations",
      async (type) => {
        mockStageLoaders(isTeamType(type) ? "team" : "individual");
        const fixture = makeTournament({ type, stageIds: ["s0", "s0", "s1"] });
        const stages = pipelineStages(type, names);
        for (const mode of ["keys", "hostile"] as const) {
          translationMode = mode;
          expectLegalUniqueNames(
            await run(`?bulk=true&reports=${allReportsBulk(type, [1, 2, 3])}`, fixture, stages),
            `${type} ${mode} bulk`,
          );
          expectLegalUniqueNames(
            await run("?type=standings&round=1", fixture, stages),
            `${type} ${mode} single stage workbook`,
          );
        }
      },
    );
  });
});

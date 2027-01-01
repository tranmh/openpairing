// src/app/api/tournaments/[id]/export/__tests__/excel-characterization.test.ts
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Characterization of `GET /api/tournaments/[id]/export/excel`
 * (docs/plans/maintainability-refactoring.md, Issue 3, step C0).
 *
 * Pins TODAY's output — including its oddities — so the report-registry move
 * (C1) and the shared standings/crosstable loaders (C2/C4) can be proven
 * output-identical. Nothing here asserts that the behaviour is right.
 *
 * What is real and what is mocked:
 *  - REAL: every workbook builder in `src/lib/export/excel.ts`, the stage
 *    workbook assembler (`src/lib/export/stage-workbook.ts`), the crosstable /
 *    statistics / IT1 / norm / rating-report computations.
 *  - MOCKED with fixed outputs: the DB, translations (keys come back
 *    namespaced), the read guard, the standings calculators, the progress-table
 *    loaders and the stage standings / final-ranking loaders. Their call
 *    arguments are part of every snapshot — arity matters (`(id)` vs
 *    `(id, round)`).
 *
 * Each response is re-read with ExcelJS and dumped per sheet (name, every cell
 * value + numFmt, merged ranges, column widths, frozen views). Raw bytes are
 * never compared (zip metadata is unstable).
 *
 * Snapshot size: the full 7-type matrix of full dumps is too large for one
 * snapshot file, so the matrix snapshots a sha256 digest of each normalised
 * dump, and full dumps are kept for one representative type per family
 * (SWISS for individual types, SWISS_TEAM for team types). Any digest change
 * means the workbook content changed.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => {
    return (key: string, values?: Record<string, unknown>) =>
      `${ns ? `${ns}.` : ""}${key}${values ? JSON.stringify(values) : ""}`;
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
const calculateWamStandings = vi.fn();
const calculateKoStandings = vi.fn();
const calculateTeamKoStandings = vi.fn();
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
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: (...a: unknown[]) => calculateWamStandings(...a),
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: (...a: unknown[]) => calculateKoStandings(...a),
  calculateTeamKoStandings: (...a: unknown[]) => calculateTeamKoStandings(...a),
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
import { bulkDialogReportTypes } from "@/components/reports/bulk-output-logic";
import { REPORT_TYPES } from "@/lib/reports/format";
import {
  TOURNAMENT_TYPES,
  dumpWorkbook,
  makeKnockoutProgressTable,
  makeProgressTable,
  makeStage,
  makeStandings,
  makeTeamProgressTable,
  makeTeamStandings,
  makeTournament,
  sha256,
  type TournamentFixture,
  type TournamentOptions,
  type TournamentTypeName,
} from "./helpers/excel-characterization-fixtures";

const params = Promise.resolve({ id: "t1" });
const REPORT_KEYS = REPORT_TYPES.map((r) => r.key);
/** One representative type per family gets full dumps; the rest a digest. */
const FULL_DUMP_TYPES: readonly TournamentTypeName[] = ["SWISS", "SWISS_TEAM"];

// ─── Harness ────────────────────────────────────────────────────────────────

const CALCULATORS = {
  calculateStandings,
  calculateTeamStandings,
  calculateWamStandings,
  calculateKoStandings,
  calculateTeamKoStandings,
  loadProgressTable,
  loadTeamProgressTable,
} as const;

/** Every mocked loader's call args; stage loaders are summarised by ids. */
function recordedCalls() {
  const calls: Record<string, unknown[]> = {};
  for (const [name, fn] of Object.entries(CALCULATORS)) {
    if (fn.mock.calls.length > 0) calls[name] = fn.mock.calls;
  }
  if (loadStageStandings.mock.calls.length > 0) {
    calls.loadStageStandings = loadStageStandings.mock.calls.map((call: unknown[]) => {
      const [tournament, stage, options] = call as [{ id: string }, { id: string }, Record<string, unknown>?];
      return [tournament.id, stage.id, Object.keys(options ?? {}).sort()];
    });
  }
  if (loadFinalRanking.mock.calls.length > 0) {
    calls.loadFinalRanking = loadFinalRanking.mock.calls.map((call: unknown[]) => [(call[0] as { id: string }).id]);
  }
  if (loadEntrantNames.mock.calls.length > 0) {
    calls.loadEntrantNames = loadEntrantNames.mock.calls.map((c: unknown[]) => c.slice(0, 2));
  }
  return calls;
}

interface RunResult {
  status: number;
  contentType: string | null;
  contentDisposition: string | null;
  body: unknown;
  calls: Record<string, unknown[]>;
}

async function run(
  query: string,
  options: TournamentOptions | TournamentFixture,
  stages: unknown[] = [makeStage()],
): Promise<RunResult> {
  const fixture = "players" in options ? options : makeTournament(options);
  tournamentFindUnique.mockResolvedValue(fixture);
  stageFindMany.mockResolvedValue(stages);
  const res = await GET(new Request(`https://x/api/tournaments/t1/export/excel${query}`), { params });
  const contentType = res.headers.get("Content-Type");
  let body: unknown;
  if (contentType?.includes("spreadsheetml")) {
    body = await dumpWorkbook(await res.arrayBuffer());
  } else if (contentType?.includes("json")) {
    body = { json: await res.json() };
  } else {
    body = { text: await res.text() };
  }
  return {
    status: res.status,
    contentType,
    contentDisposition: res.headers.get("Content-Disposition"),
    body,
    calls: recordedCalls(),
  };
}

/** Digest for the matrix; the representative types keep the full dump. */
function forSnapshot(result: RunResult, type: TournamentTypeName) {
  if (FULL_DUMP_TYPES.includes(type) || !Array.isArray(result.body)) return result;
  const sheets = result.body as { name: string }[];
  return {
    ...result,
    body: { sheetNames: sheets.map((s) => s.name), sha256: sha256(result.body) },
  };
}

/** Every type the bulk dialog's Excel mode lists for the (FIDE-rated) tournament. */
function bulkParamForAllReports(type: TournamentTypeName, rounds: number[], exclude: string[] = []) {
  return bulkDialogReportTypes("excel", { tournamentType: type, ratedFide: true })
    .filter((r) => !exclude.includes(r.key))
    .flatMap((r) => (r.roundSpecific ? rounds.map((n) => `${r.key}:${n}`) : [r.key]))
    .join(",");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T10:00:00.000Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  calculateStandings.mockImplementation(async () => makeStandings());
  calculateTeamStandings.mockImplementation(async () => makeTeamStandings());
  calculateWamStandings.mockImplementation(async () => {
    throw new Error("calculateWamStandings must not be reached by the Excel route");
  });
  // A knockout's score tables are ranked by the bracket (F-B6). The bracket
  // here ranks the score table's rows in reverse, so the change shows.
  const reversedBracket = (ids: string[]) => ({
    entries: [...ids].reverse().map((playerId, i) => ({ playerId, rank: i + 1, playerName: playerId, eliminatedInRound: null })),
    isComplete: true,
  });
  calculateKoStandings.mockImplementation(async () =>
    reversedBracket(makeStandings().rows.map((r: { playerId: string }) => r.playerId)),
  );
  calculateTeamKoStandings.mockImplementation(async () =>
    reversedBracket(makeTeamStandings().rows.map((r: { teamId: string }) => r.teamId)),
  );
  loadProgressTable.mockImplementation(async () => makeProgressTable());
  loadTeamProgressTable.mockImplementation(async () => makeTeamProgressTable());
  loadKnockoutProgressTable.mockImplementation(async (_id: string, system: string) =>
    makeKnockoutProgressTable(system === "KNOCKOUT_TEAM"),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── The DB query the route issues ──────────────────────────────────────────

test("the tournament + stage queries (pinned: C1/C2 move the loaders)", async () => {
  await run("?type=starting-rank", { type: "SWISS" });
  expect({
    tournament: tournamentFindUnique.mock.calls,
    stage: stageFindMany.mock.calls,
  }).toMatchSnapshot();
});

// ─── Single report: every report type × every tournament type ───────────────

describe("single report (?type=, default round = last COMPLETED round)", () => {
  const cases = TOURNAMENT_TYPES.flatMap((type) => REPORT_KEYS.map((report) => [type, report] as const));
  test.each(cases)("%s × %s", async (type, report) => {
    const result = await run(`?type=${report}`, { type });
    expect(forSnapshot(result, type)).toMatchSnapshot();
  });
});

// ─── Bulk: every report type × every tournament type, `type:round` form ─────

describe("bulk (?bulk=true&reports=<type>:2)", () => {
  const cases = TOURNAMENT_TYPES.flatMap((type) => REPORT_KEYS.map((report) => [type, report] as const));
  test.each(cases)("%s × %s", async (type, report) => {
    const result = await run(`?bulk=true&reports=${report}:2`, { type });
    expect(forSnapshot(result, type)).toMatchSnapshot();
  });
});

// ─── All-reports bulk workbook per tournament type ──────────────────────────

describe("all-reports bulk workbook (as the bulk dialog builds it, rounds 1+2)", () => {
  // standings:N and standings-2col:N share a builder and both name their sheet
  // "Standings RN". This was a 500 (ExcelJS throws on the duplicate) until
  // Issue 3 follow-up 1: the bulk workbook now suffixes the second one
  // "Standings RN (2)". Sheet-name rules: excel-sheet-names.test.ts.
  test.each(TOURNAMENT_TYPES)("%s: every report type", async (type) => {
    const result = await run(`?bulk=true&reports=${bulkParamForAllReports(type, [1, 2])}`, { type });
    expect(forSnapshot(result, type)).toMatchSnapshot();
  });

  test.each(TOURNAMENT_TYPES)(
    "%s: every report type except standings-2col (pins sheet order + per-round sheet names)",
    async (type) => {
      const result = await run(
        `?bulk=true&reports=${bulkParamForAllReports(type, [1, 2], ["standings-2col"])}`,
        { type },
      );
      expect(forSnapshot(result, type)).toMatchSnapshot();
    },
  );
});

// ─── Headers ────────────────────────────────────────────────────────────────

describe("Content-Type / Content-Disposition", () => {
  test.each([
    ["?type=starting-rank", "SWISS"],
    ["?type=pairings", "SWISS"],
    ["?type=pairings&round=1", "SWISS"],
    ["?type=standings&round=2", "SWISS_TEAM"],
    ["?type=crosstable", "RR_TEAM"],
    ["?bulk=true&reports=starting-rank", "SWISS"],
  ] as const)("%s (%s)", async (query, type) => {
    const result = await run(query, { type });
    expect({
      status: result.status,
      contentType: result.contentType,
      contentDisposition: result.contentDisposition,
    }).toMatchSnapshot();
  });

  test("the file name spells umlauts and ß out (ö → oe, ß → ss; decision D5/8)", async () => {
    const fixture = { ...makeTournament({ type: "SWISS" }), name: "Größtes Turnier: Ü-50 / Bad Cannstatt!" };
    const result = await run("?type=statistics", fixture);
    expect(result.contentDisposition).toBe(
      'attachment; filename="groesstes-turnier-ue-50-bad-cannstatt-statistics.xlsx"',
    );
  });
});

// ─── 4xx / 5xx paths ────────────────────────────────────────────────────────

describe("error paths", () => {
  test.each([
    ["no type at all", ""],
    ["unknown type", "?type=nope"],
    ["empty type", "?type="],
    ["bulk=false still needs a type", "?bulk=false&reports=starting-rank"],
  ])("400 invalidReportType: %s", async (_label, query) => {
    const result = await run(query, { type: "SWISS" });
    expect(result).toMatchSnapshot();
  });

  // F-B6: a knockout's standings, two-column standings and crosstable are
  // built, ranked by the bracket (the 400 standingsCrosstableNotForKnockout
  // is gone); F-C3: so is its progress table (the 400 reportUnavailable is
  // gone), bracket round by bracket round.
  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)("no 400 any more: single %s × progress (F-C3)", async (type) => {
    const result = await run("?type=progress&round=1", { type });
    expect(result.status).toBe(200);
  });

  // Was an ODDITY (Issue 3 follow-up 3): the KO gate read ?type= in bulk mode
  // too. Bulk ignores ?type=, like the page's bulk print.
  test("a stray ?type=standings does not gate a KO bulk export", async () => {
    const result = await run("?bulk=true&reports=starting-rank&type=standings", { type: "KNOCKOUT" });
    expect(result).toMatchSnapshot();
  });

  test.each(["KNOCKOUT", "KNOCKOUT_TEAM"] as const)(
    "%s: bulk builds the standings/crosstable entries next to other sheets (F-B6)",
    async (type) => {
      const result = await run(
        "?bulk=true&reports=standings:1,standings-2col:1,crosstable,starting-rank",
        { type },
      );
      expect(result.status, JSON.stringify(result.body)).toBe(200);
    },
  );

  test.each(["name-cards", "game-protocols", "match-protocols", "prize-list"])(
    // Was an ODDITY (follow-up 2): single answered an alerting 500; bulk
    // skipped the entry next to other sheets.
    "%s has no Excel builder → 400 invalidReportType (single) / refused by name in bulk",
    async (report) => {
      // match-protocols is offered for team tournaments only.
      const type = report === "match-protocols" ? "SWISS_TEAM" : "SWISS";
      const single = await run(`?type=${report}`, { type });
      const bulk = await run(`?bulk=true&reports=${report}:1`, { type });
      expect({ single, bulk }).toMatchSnapshot();
      const mixed = await run(`?bulk=true&reports=starting-rank,${report}:1`, { type });
      expect(mixed.status).toBe(400);
      expect(mixed.body).toEqual({ text: `apiError.invalidReportType: ${report}` });
    },
  );

  test.each([
    ["bulk=true without reports", "?bulk=true"],
    ["bulk=true with an empty reports list", "?bulk=true&reports="],
    // Was an ODDITY (follow-up 4): a 500. Without a reports list it is a
    // single request, which needs a type (the page's dispatch rule).
  ])("%s is a single request without a type → 400 invalidReportType", async (_label, query) => {
    const result = await run(query, { type: "SWISS" });
    expect(result).toMatchSnapshot();
  });

  test("bulk=true with a type but no reports builds that single report (as the page does)", async () => {
    const result = await run("?bulk=true&type=statistics", { type: "SWISS" });
    expect(forSnapshot(result, "WAM")).toMatchSnapshot();
  });

  test("bulk refuses unknown report entries by name (alone or next to other sheets)", async () => {
    const result = await run("?bulk=true&reports=nope:1,also-nope", { type: "SWISS" });
    expect(result).toMatchSnapshot();
    const mixed = await run("?bulk=true&reports=starting-rank,nope:1", { type: "SWISS" });
    expect(mixed.status).toBe(400);
    expect(mixed.body).toEqual({ text: "apiError.invalidReportType: nope" });
  });

  test("404 for a missing tournament", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    stageFindMany.mockResolvedValue([]);
    const res = await GET(new Request("https://x/api/tournaments/t1/export/excel?type=standings"), { params });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("apiError.tournamentNotFound");
    expect(stageFindMany).not.toHaveBeenCalled();
  });
});

// ─── Round handling: missing round, explicit round, unparsable round ────────

describe("round handling", () => {
  test.each(["SWISS", "SWISS_TEAM"] as const)(
    // A round-specific bulk entry is built when it names a round (an empty
    // sheet for a missing one, like single mode and bulk print) and refused
    // (400) without one: bulk print prints nothing, an API says why.
    "%s: a missing round — bulk and single build the (empty) sheet, a round-less bulk entry is refused",
    async (type) => {
      const bulkPairings = await run("?bulk=true&reports=pairings:9,results:9,starting-rank", { type });
      const bulkNoRound = await run("?bulk=true&reports=pairings,results,starting-rank", { type });
      const singlePairings = await run("?type=pairings&round=9", { type });
      const singleResults = await run("?type=results&round=9", { type });
      const singleStandings = await run("?type=standings&round=9", { type });
      const bulkStandings = await run("?bulk=true&reports=standings:9", { type });
      expect({
        bulkPairings,
        bulkNoRound,
        singlePairings,
        singleResults,
        singleStandings,
        bulkStandings,
      }).toMatchSnapshot();
    },
  );

  test.each(TOURNAMENT_TYPES)("%s: explicit round=1 and the unplayed round 3", async (type) => {
    const out: Record<string, unknown> = {};
    for (const report of ["pairings", "results", "standings"]) {
      for (const round of [1, 3]) {
        out[`${report}:${round}`] = forSnapshot(await run(`?type=${report}&round=${round}`, { type }), type);
      }
    }
    expect(out).toMatchSnapshot();
  });

  // Was: built for the last COMPLETED round, then skipped (an empty
  // workbook). Bulk print prints nothing for a round-specific entry without a
  // round; the API cannot silently build less than asked for: 400 naming it.
  test("bulk standings without a round are refused by name", async () => {
    for (const query of ["?bulk=true&reports=standings", "?bulk=true&reports=standings,starting-rank"]) {
      const result = await run(query, { type: "SWISS" });
      expect(result.status, query).toBe(400);
      expect(result.calls, query).toEqual({});
      expect(result.body, query).toEqual({ text: "tournamentApi.invalidRoundParameter: standings" });
    }
  });

  test("no COMPLETED round: the default round is 1", async () => {
    const fixture = makeTournament({ type: "SWISS" });
    fixture.roundsList = fixture.roundsList.map((r) => ({ ...r, status: "PAIRED" }));
    const result = await run("?type=standings", fixture);
    expect(result.calls).toEqual({ calculateStandings: [["t1", 1]] });
    expect(result.contentDisposition).toContain("-standings-round-1.xlsx");
  });

  test("ODDITY: an unparsable ?round= is not rejected — NaN flows into the calculator and the file name", async () => {
    const result = await run("?type=standings&round=abc", { type: "SWISS" });
    expect(result).toMatchSnapshot();
  });
});

// ─── Variants: chess960, school tournament ──────────────────────────────────

describe("variants", () => {
  test.each(["TOURNAMENT", "ROUND", "GAME"] as const)("chess960 %s: pairings sheet (single + bulk)", async (mode) => {
    const single = await run("?type=pairings&round=1", { type: "SWISS", chess960: mode });
    const bulk = await run("?bulk=true&reports=pairings:1", { type: "SWISS", chess960: mode });
    expect({ single, bulk }).toMatchSnapshot();
  });

  test("school tournament: starting rank + alphabetical lists carry the grade column", async () => {
    const single = await run("?type=starting-rank", { type: "SWISS", isSchoolTournament: true });
    const bulk = await run("?bulk=true&reports=alphabetical", { type: "SWISS", isSchoolTournament: true });
    expect({ single, bulk }).toMatchSnapshot();
  });
});

// ─── Multi-stage pipelines ──────────────────────────────────────────────────

const PIPELINES = [
  {
    label: "SWISS → KNOCKOUT",
    type: "SWISS" as const,
    kind: "individual",
    stages: [
      makeStage({ id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS", status: "COMPLETED" }),
      makeStage({ id: "s1", index: 1, name: "Finale", pairingSystem: "KNOCKOUT", status: "ACTIVE" }),
    ],
  },
  {
    label: "SWISS_TEAM → KNOCKOUT_TEAM",
    type: "SWISS_TEAM" as const,
    kind: "team",
    stages: [
      makeStage({ id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS_TEAM", status: "COMPLETED" }),
      makeStage({ id: "s1", index: 1, name: "Finale", pairingSystem: "KNOCKOUT_TEAM", status: "ACTIVE" }),
    ],
  },
  {
    label: "KNOCKOUT → PLACEMENT_BRACKET (KO-first)",
    type: "KNOCKOUT" as const,
    kind: "individual",
    stages: [
      makeStage({ id: "s0", index: 0, name: "Hauptrunde", pairingSystem: "KNOCKOUT", status: "COMPLETED" }),
      makeStage({ id: "s1", index: 1, name: "Platzierung", pairingSystem: "PLACEMENT_BRACKET", status: "ACTIVE" }),
    ],
  },
];

function mockStageLoaders(kind: string) {
  const team = kind === "team";
  loadStageStandings.mockImplementation(async (_t: unknown, stage: { id: string; index: number; name: string; pairingSystem: string; status: string; isPlayoff: boolean }) => {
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
        ? [
            { rank: 1, entrantId: "team1", teamId: "team1", name: "Adler Nord" },
            { rank: 2, entrantId: "team3", teamId: "team3", name: "Club Ost" },
          ]
        : [
            { rank: 1, entrantId: "p1", playerId: "p1", name: "Alpha, Ada" },
            { rank: 2, entrantId: "p4", playerId: "p4", name: "Delta, Dirk" },
          ];
      return { ...meta, variant: "bracket", decided: false, rows, tiebreakColumns: [] };
    }
    return { ...meta, variant: "score", standings: team ? makeTeamStandings() : makeStandings() };
  });
  loadFinalRanking.mockImplementation(async () => ({
    status: "PARTIAL",
    multiStage: true,
    terminalStageId: "s1",
    terminalStageComplete: false,
    kind,
    stages: [],
    entries: (team ? ["team1", "team3", "team2"] : ["p1", "p4", "p5", "p6"]).map((id, i) => ({
      entrantId: id,
      rank: i + 1,
      exitStageId: i < 2 ? "s1" : "s0",
      exitStageIndex: i < 2 ? 1 : 0,
      exitStageName: i < 2 ? "Finale" : "Vorrunde",
      exitStageSystem: i < 2 ? "KNOCKOUT" : "SWISS",
      exitRank: i < 2 ? null : i + 1,
      boundaryStageIndex: i < 2 ? 1 : 0,
      boundaryRank: i < 2 ? null : i + 1,
      score: 2 - i * 0.5,
      tiebreaks: [],
      ...(i < 2 ? { stillCompeting: true } : {}),
      ...(id === "p6" ? { withdrawn: true } : {}),
    })),
  }));
  loadEntrantNames.mockImplementation(async () =>
    team
      ? { team1: "Adler Nord", team2: "Bären Süd" }
      : { p1: "Alpha, Ada", p4: "Delta, Dirk", p5: "Echo, Ella" },
  );
}

describe("multi-stage pipeline", () => {
  describe.each(PIPELINES)("$label", ({ type, kind, stages }) => {
    const fixture = () => makeTournament({ type, stageIds: ["s0", "s0", "s1"] });

    beforeEach(() => mockStageLoaders(kind));

    test.each(["standings", "standings-2col", "crosstable", "progress"])(
      "single ?type=%s → the -stages.xlsx workbook",
      async (report) => {
        const result = await run(`?type=${report}&round=1`, fixture(), stages);
        expect(result).toMatchSnapshot();
      },
    );

    test.each(["starting-rank", "pairings", "results", "statistics"])(
      "single ?type=%s is unaffected by the pipeline",
      async (report) => {
        const result = await run(`?type=${report}&round=3`, fixture(), stages);
        expect(forSnapshot(result, "WAM")).toMatchSnapshot();
      },
    );

    test("bulk: flat tables skipped, stage sheets appended once at the end", async () => {
      // A KO-first pipeline offers its progress table too (F-C3).
      const result = await run(
        "?bulk=true&reports=starting-rank,standings:1,crosstable,progress,pairings:3",
        fixture(),
        stages,
      );
      expect(result).toMatchSnapshot();
    });

    test("bulk: stage sheets appended even when no table report was asked for", async () => {
      const result = await run("?bulk=true&reports=statistics", fixture(), stages);
      expect(forSnapshot(result, "WAM")).toMatchSnapshot();
    });
  });
});

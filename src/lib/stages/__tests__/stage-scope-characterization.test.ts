import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Characterization of the stage-scope rule — which entrants and which rounds a
 * stage's score table covers — on every surface that carries its own copy
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5, step 0). Test-only: it
 * pins TODAY's behaviour, the disagreements included, so the move onto one
 * `resolveStageScope(stage, { onEmptyRoster })` can be proven behaviour-
 * preserving. A `// PIN (difference to verify)` comment marks every place where
 * surfaces disagree, naming the row of the plan's "Differences to verify" table.
 *
 * Surfaces (all driven through their exported entry points):
 *
 *  - `engine`      — `getStageEngine(system).rankStage(ctx)`
 *                    (`src/lib/stages/engines/score-stage.ts`, `stageScope` +
 *                    `rankGroupedStage`): what the transition cuts from;
 *  - `stageTable`  — `loadStageStandings` (`src/lib/stages/standings.ts`,
 *                    `scopeFor`): `GET /standings?stageId=` and the default of a
 *                    pipeline (see `standings-route-stage-scope.test.ts`);
 *  - `kiosk`       — `getStandingsSnapshot` (`src/lib/kiosk/snapshots.ts`,
 *                    `loadKioskStages`): the table call of the kiosk standings;
 *  - `kioskCross`  — `getCrosstableSnapshot` (same scope, its own
 *                    completed-rounds query);
 *  - `publicPage`  — the public standings page
 *                    (`src/app/public/tournaments/[slugOrId]/page.tsx`): the
 *                    `round` / `scope` props it hands its table components;
 *  - `publicCross` — the public crosstable page (`…/crosstable/page.tsx`), a
 *                    fifth copy the audit did not list;
 *  - `reports`     — `loadReportScoreStages` (`src/lib/reports/stage-scopes.ts`),
 *                    a sixth copy the audit did not list.
 *
 * Each surface's result is the list of score-table calls it makes, each as
 * `{ round, scope, field, rounds }` — plus `arity` on the four surfaces that
 * call the calculators themselves (engine, stageTable, kiosk, kioskCross):
 * an unscoped call is the two-argument `(id, round)`, the very invocation a
 * single-stage tournament made before the pipeline existed. `field` /
 * `rounds` are what the REAL
 * calculators fold for that call (an empty `entrantIds` reads as "no filter",
 * `src/lib/tiebreak/calculator.ts`), so "everyone shown" is visible as data. A
 * thrown `StageError` is `{ error: <code> }`; a surface that renders no table
 * is `[]`.
 *
 * Shared pipeline: stage 0 = Swiss qualifier (rounds 1–2, COMPLETED), stage 1
 * = the stage under test (rounds 3–4 unless the fixture says otherwise).
 * Players p1–p4 (p4 withdrawn), teams t1–t3 (t3 withdrawn).
 */

vi.mock("@/components/survey/survey-card", () => ({ SurveyCard: () => null }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("./helpers/pipeline-fixture")).fakeCalculators.calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("./helpers/pipeline-fixture")).fakeCalculators
    .calculateTeamStandings,
}));
const loadChromeData = vi.fn();
vi.mock("@/lib/public/chrome-data", () => ({
  loadChromeData: (...a: unknown[]) => loadChromeData(...a),
}));

import { db } from "@/lib/db";
import { runPage, rendered } from "@/test/server-page";
import { findAll, type Element } from "@/test/element-tree";
import type { Stage, Tournament } from "@/generated/prisma/client";
import type { StandingsScope } from "@/lib/tiebreak/types";
import { getStageEngine } from "@/lib/stages/registry";
import { loadStageContext } from "@/lib/stages/active-stage";
import { loadStageStandings } from "@/lib/stages/standings";
import { isStageError } from "@/lib/stages/types";
import { getCrosstableSnapshot, getStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { loadReportScoreStages } from "@/lib/reports/stage-scopes";
import PublicStandingsPage from "@/app/public/tournaments/[slugOrId]/page";
import PublicCrosstablePage from "@/app/public/tournaments/[slugOrId]/crosstable/page";
import { entrantKind, isTournamentType } from "@/lib/tournament-types";
import {
  PLAYERS,
  TEAMS,
  evaluateScope,
  installPipeline,
  recorder,
  stage,
  type FakeGroup,
  type FakeRound,
  type FakeSlot,
  type FakeStage,
  type PipelineFixture,
} from "./helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;

// ─── Fixtures ────────────────────────────────────────────────────────────────

const TOURNAMENT = {
  id: "t1",
  name: "Scope Open",
  slug: "scope-open",
  rounds: 4,
  sortingDisplay: "NATIONAL_RATING",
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
  fideRatingType: "STANDARD",
  remarks: null,
  chess960: false,
  koTotalRounds: null,
};

function slots(stageId: string, ids: (string | null)[], kind: "individual" | "team", groupIds?: (string | null)[]): FakeSlot[] {
  return ids.map((id, i) => ({
    stageId,
    seed: i + 1,
    playerId: kind === "individual" ? id : null,
    teamId: kind === "team" ? id : null,
    groupId: groupIds?.[i] ?? null,
  }));
}

const QUALIFIER_ROUNDS: FakeRound[] = [
  { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
  { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
];

interface Case {
  fixture: PipelineFixture;
  /** The stage under test (the one every surface shows by default). */
  target: string;
}

function pipeline(
  over: {
    s0?: Partial<FakeStage>;
    s1?: Partial<FakeStage>;
    s1Rounds?: FakeRound[];
    slots?: FakeSlot[];
    groups?: FakeGroup[];
    team?: boolean;
  },
): PipelineFixture {
  const team = over.team ?? false;
  return {
    tournament: { ...TOURNAMENT, type: team ? "SWISS_TEAM" : "SWISS" },
    stages: [
      stage({ id: "s0", index: 0, name: "Qualifier", pairingSystem: team ? "SWISS_TEAM" : "SWISS", status: "COMPLETED", ...over.s0 }),
      stage({ id: "s1", index: 1, name: "Final", pairingSystem: team ? "RR_TEAM" : "ROUND_ROBIN", status: "ACTIVE", ...over.s1 }),
    ],
    rounds: [
      ...QUALIFIER_ROUNDS,
      ...(over.s1Rounds ?? [
        { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
        { roundNumber: 4, status: "PAIRED", stageId: "s1" },
      ]),
    ],
    slots: over.slots ?? [],
    groups: over.groups ?? [],
    players: PLAYERS,
    teams: TEAMS,
  };
}

const GROUPS: FakeGroup[] = [
  { id: "gA", stageId: "s1", index: 0, label: "A" },
  { id: "gB", stageId: "s1", index: 1, label: "B" },
];

const CASES: Record<string, Case> = {
  "stage with roster": {
    target: "s1",
    fixture: pipeline({ slots: slots("s1", ["p1", "p2", "p4"], "individual") }),
  },
  "stage with EMPTY roster": {
    target: "s1",
    fixture: pipeline({ slots: [] }),
  },
  "grouped stage (StageGroup scopes)": {
    target: "s1",
    fixture: pipeline({
      groups: GROUPS,
      slots: slots("s1", ["p1", "p2", "p3", "p4"], "individual", ["gA", "gA", "gB", "gB"]),
    }),
  },
  "grouped stage, no slot assigned to a group": {
    target: "s1",
    fixture: pipeline({
      groups: GROUPS,
      slots: slots("s1", ["p1", "p2"], "individual"),
    }),
  },
  "grouped stage 0 (index 0)": {
    target: "s0",
    fixture: {
      ...pipeline({
        s0: { pairingSystem: "ROUND_ROBIN", status: "ACTIVE" },
        s1: { pairingSystem: "KNOCKOUT", status: "PENDING" },
        s1Rounds: [],
      }),
      groups: [
        { id: "gA", stageId: "s0", index: 0, label: "A" },
        { id: "gB", stageId: "s0", index: 1, label: "B" },
      ],
      slots: slots("s0", ["p1", "p2", "p3", "p4"], "individual", ["gA", "gA", "gB", "gB"]),
    },
  },
  "ungrouped stage 0": {
    target: "s0",
    fixture: pipeline({
      s0: { status: "ACTIVE" },
      s1: { status: "PENDING" },
      s1Rounds: [],
      slots: slots("s0", ["p1", "p2", "p3"], "individual"),
    }),
  },
  "stage with no rounds yet": {
    target: "s1",
    fixture: pipeline({ s1Rounds: [], slots: slots("s1", ["p1", "p2"], "individual") }),
  },
  "completed stage (terminal, every stage COMPLETED)": {
    target: "s1",
    fixture: pipeline({
      s1: { status: "COMPLETED" },
      s1Rounds: [
        { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
        { roundNumber: 4, status: "COMPLETED", stageId: "s1" },
      ],
      slots: slots("s1", ["p1", "p2"], "individual"),
    }),
  },
  "team stage": {
    target: "s1",
    fixture: pipeline({ team: true, slots: slots("s1", ["t1", "t3"], "team") }),
  },
  "team stage with EMPTY roster": {
    target: "s1",
    fixture: pipeline({ team: true, slots: [] }),
  },
  "grouped stage with zero slots (index > 0)": {
    target: "s1",
    fixture: pipeline({ groups: GROUPS, slots: [] }),
  },
  // A SINGLE-stage round robin with groups (open issues A12, review finding 2):
  // the implicit stage takes `groupCount`, its rounds pair inside the groups
  // (route-level proof: stages/[stageId]/__tests__/single-stage-groups.integration.test.ts).
  "single-stage grouped round robin": {
    target: "s0",
    fixture: {
      tournament: { ...TOURNAMENT, type: "ROUND_ROBIN" },
      stages: [stage({ id: "s0", index: 0, name: "Main", pairingSystem: "ROUND_ROBIN", status: "ACTIVE" })],
      rounds: [...QUALIFIER_ROUNDS],
      slots: slots("s0", ["p1", "p2", "p3", "p4"], "individual", ["gA", "gA", "gB", "gB"]),
      groups: [
        { id: "gA", stageId: "s0", index: 0, label: "A" },
        { id: "gB", stageId: "s0", index: 1, label: "B" },
      ],
      players: PLAYERS,
      teams: TEAMS,
    },
  },
  "grouped stage 0, every group empty": {
    target: "s0",
    fixture: {
      ...pipeline({
        s0: { pairingSystem: "ROUND_ROBIN", status: "ACTIVE" },
        s1: { pairingSystem: "KNOCKOUT", status: "PENDING" },
        s1Rounds: [],
      }),
      groups: [
        { id: "gA", stageId: "s0", index: 0, label: "A" },
        { id: "gB", stageId: "s0", index: 1, label: "B" },
      ],
      // The implicit stage's roster, written before any group assignment.
      slots: slots("s0", ["p1", "p2", "p3", "p4"], "individual"),
    },
  },
};

// ─── Surfaces ────────────────────────────────────────────────────────────────

type Call = {
  round: number | undefined;
  scope: StandingsScope | undefined;
  field: string[];
  rounds: number[];
  /** Calculator surfaces only: 2 = `(id, round)`, 3 = `(id, round, scope)`. */
  arity?: number;
  group?: string;
};
type Result = Call[] | { error: string };

function calls(from = 0): Call[] {
  return recorder.calls
    .slice(from)
    .map(({ round, scope, field, rounds, arity }) => ({ round, scope, field, rounds, arity }));
}

async function catchStage<T>(fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (err) {
    if (isStageError(err)) return { error: err.code };
    throw err;
  }
}

function targetStage(c: Case): Stage {
  const row = c.fixture.stages.find((s) => s.id === c.target)!;
  return { tournamentId: "t1", isPlayoff: false, rounds: 2, transitionRule: null, parentStageId: null, config: null, ...row } as unknown as Stage;
}

async function engine(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  const s = targetStage(c);
  return catchStage(async () => {
    const ctx = await loadStageContext(c.fixture.tournament as unknown as Tournament, s, db as never);
    await getStageEngine(s.pairingSystem).rankStage(ctx);
    return calls();
  });
}

async function stageTable(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  return catchStage(async () => {
    const out = await loadStageStandings(c.fixture.tournament as unknown as Tournament, targetStage(c), { client: db as never });
    const result = calls();
    if (out.variant === "grouped") {
      return out.groups.map((g, i) => ({ ...result[i], group: g.label }));
    }
    return result;
  });
}

async function kiosk(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  const snap = await getStandingsSnapshot("t1");
  // The table is the LAST calculator call (one per group of a grouped stage): a
  // completed pipeline ranks every stage for the Endstand first
  // (`loadKioskFinalRanking`).
  if (snap.variant === "wam" || snap.round === null) return [];
  if (snap.variant === "grouped") {
    const result = calls().slice(-snap.groups.length);
    return snap.groups.map((g, i) => ({ ...result[i], group: g.label }));
  }
  return calls().slice(-1);
}

async function kioskCross(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  const snap = await getCrosstableSnapshot("t1");
  if (snap.round === null) return [];
  if (snap.variant === "grouped") {
    const result = calls();
    return snap.groups.map((g, i) => ({ ...result[i], group: g.label }));
  }
  return calls();
}

const TABLES = new Set([
  "IndividualStandingsTable",
  "TeamStandingsTable",
  "WamStandingsTable",
  "StageBracketStandingsTable",
  "IndividualCrosstable",
  "TeamCrosstable",
  "IndividualProgress",
  "TeamProgress",
]);

function tablesOf(tree: unknown): Element[] {
  return findAll(tree, (el) => typeof el.type === "function" && TABLES.has(el.type.name));
}

function asCall(c: Case, el: Element): Call {
  const kind = entrantKind(targetStage(c).pairingSystem);
  const round = el.props.round as number | undefined;
  const scope = el.props.scope as StandingsScope | undefined;
  const group = el.props.group as string | undefined;
  return { round, scope, ...evaluateScope(kind, round, scope), ...(group ? { group } : {}) };
}

function chrome(c: Case) {
  return {
    tournament: { ...c.fixture.tournament },
    basePath: "/public/tournaments/scope-open",
    currentRound: null,
    roundsPlayed: 0,
    event: null,
    editHref: null,
    playerCount: 4,
    hasBroadcastGames: false,
  };
}

async function publicPage(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  loadChromeData.mockResolvedValue(chrome(c));
  const tree = rendered(
    await runPage(() =>
      PublicStandingsPage({
        params: Promise.resolve({ slugOrId: "scope-open" }),
        searchParams: Promise.resolve({}),
      }),
    ),
  );
  return tablesOf(tree).map((el) => asCall(c, el));
}

async function publicCross(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  loadChromeData.mockResolvedValue(chrome(c));
  const tree = rendered(
    await runPage(() =>
      PublicCrosstablePage({
        params: Promise.resolve({ slugOrId: "scope-open" }),
        searchParams: Promise.resolve({}),
      }),
    ),
  );
  return tablesOf(tree).map((el) => asCall(c, el));
}

async function reports(c: Case): Promise<Result> {
  installPipeline(stub, c.fixture);
  // The reports page passes the tournament's type, which is stage 0's system
  // (the fixtures keep a SWISS tournament row for every case).
  const stage0 = c.fixture.stages.find((s) => s.index === 0);
  const stages = await loadReportScoreStages(
    "t1",
    c.fixture.rounds.map((r) => ({ ...r })),
    stage0 && isTournamentType(stage0.pairingSystem) ? stage0.pairingSystem : undefined,
  );
  const own = (stages ?? []).filter((s) => s.id === c.target);
  const kind = entrantKind(targetStage(c).pairingSystem);
  return own.flatMap((s) =>
    s.groups
      ? s.groups.map((g) => ({ round: s.lastRound, scope: g.scope, ...evaluateScope(kind, s.lastRound, g.scope), group: g.label }))
      : [{ round: s.lastRound, scope: s.scope, ...evaluateScope(kind, s.lastRound, s.scope) }],
  );
}

async function surfaces(c: Case) {
  return {
    engine: await engine(c),
    stageTable: await stageTable(c),
    kiosk: await kiosk(c),
    kioskCross: await kioskCross(c),
    publicPage: await publicPage(c),
    publicCross: await publicCross(c),
    reports: await reports(c),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

/** One score-table call: `(round, scope)` and what the real calculators fold for it. */
function call(round: number | undefined, scope: StandingsScope | undefined, field: string[], rounds: number[]): Call {
  return { round, scope, field, rounds };
}

type Surfaces = Awaited<ReturnType<typeof surfaces>>;

/**
 * What the calculator surfaces pass: the two-argument call when unscoped, the
 * three-argument one with a scope — never `(id, round, undefined)`.
 */
function withArity(result: Result): Result {
  if (!Array.isArray(result)) return result;
  return result.map((c) => ({ ...c, arity: c.scope === undefined ? 2 : 3 }));
}

/** Expected results per surface, the calculator surfaces' calls with their arity. */
function pinned(expected: Surfaces): Surfaces {
  return {
    ...expected,
    engine: withArity(expected.engine),
    stageTable: withArity(expected.stageTable),
    kiosk: withArity(expected.kiosk),
    kioskCross: withArity(expected.kioskCross),
  };
}

/** The same result on every surface. */
function everywhere(result: Result) {
  return pinned({
    engine: result,
    stageTable: result,
    kiosk: result,
    kioskCross: result,
    publicPage: result,
    publicCross: result,
    reports: result,
  });
}

describe("stage scope, the same fixture on every surface", () => {
  test("stage with roster: every surface scopes to the stage's rounds and roster (withdrawn p4 included)", async () => {
    expect(await surfaces(CASES["stage with roster"])).toEqual(
      everywhere([call(3, { stageId: "s1", entrantIds: ["p1", "p2", "p4"] }, ["p1", "p2", "p4"], [3])]),
    );
  });

  test("stage with EMPTY roster", async () => {
    // PIN (difference to verify: "stage scope with an empty roster"). Three
    // behaviours: the engine throws EMPTY_ROSTER; `loadStageStandings` scopes to
    // the stage only (`{ stageId }`); the kiosk, both public pages and the
    // reports pass `entrantIds: []`, which the calculators read as "no filter".
    // The last two rank the same field: EVERY entrant of the tournament (the
    // eliminated p3 and the withdrawn p4 included) on the stage's rounds.
    const wholeField = ["p1", "p2", "p3", "p4"];
    const emptyList = [call(3, { stageId: "s1", entrantIds: [] }, wholeField, [3])];
    expect(await surfaces(CASES["stage with EMPTY roster"])).toEqual(pinned({
      engine: { error: "EMPTY_ROSTER" },
      stageTable: [call(3, { stageId: "s1" }, wholeField, [3])],
      kiosk: emptyList,
      kioskCross: emptyList,
      publicPage: emptyList,
      publicCross: emptyList,
      reports: emptyList,
    }));
  });

  test("team stage with EMPTY roster: the same split for teams", async () => {
    // PIN (difference to verify: "stage scope with an empty roster"), team twin.
    const wholeField = ["t1", "t2", "t3"];
    const emptyList = [call(3, { stageId: "s1", entrantIds: [] }, wholeField, [3])];
    expect(await surfaces(CASES["team stage with EMPTY roster"])).toEqual(pinned({
      engine: { error: "EMPTY_ROSTER" },
      stageTable: [call(3, { stageId: "s1" }, wholeField, [3])],
      kiosk: emptyList,
      kioskCross: emptyList,
      publicPage: emptyList,
      publicCross: emptyList,
      reports: emptyList,
    }));
  });

  test("grouped stage (StageGroup scopes)", async () => {
    // Every surface ranks one table per group (open issues A12): the engine,
    // `loadStageStandings`, the public standings and crosstable pages, the
    // kiosk standings and crosstable, and the reports.
    const groupA = call(3, { stageId: "s1", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [3]);
    const groupB = call(3, { stageId: "s1", entrantIds: ["p3", "p4"] }, ["p3", "p4"], [3]);
    expect(await surfaces(CASES["grouped stage (StageGroup scopes)"])).toEqual(pinned({
      engine: [groupA, groupB],
      stageTable: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      kiosk: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      kioskCross: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      publicPage: [groupA, groupB],
      publicCross: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      reports: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
    }));
  });

  test("grouped stage whose slots are in no group", async () => {
    // PIN (difference to verify: "stage scope with an empty roster", grouped
    // twin). The engine throws EMPTY_ROSTER (all groups empty);
    // `loadStageStandings` answers the `grouped` variant with NO group (no
    // table at all); the public standings page has no group scope left and
    // falls back to the ungrouped stage scope; the others never looked at groups.
    const ungrouped = [call(3, { stageId: "s1", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [3])];
    expect(await surfaces(CASES["grouped stage, no slot assigned to a group"])).toEqual(pinned({
      engine: { error: "EMPTY_ROSTER" },
      stageTable: [],
      kiosk: ungrouped,
      kioskCross: ungrouped,
      publicPage: ungrouped,
      publicCross: ungrouped,
      reports: ungrouped,
    }));
  });

  test("grouped stage with zero slots at index > 0", async () => {
    // PIN (difference to verify: "stage scope with an empty roster", grouped
    // twin; plan "Issue 5 outcome", verdict table). Per call site: the engine
    // throws EMPTY_ROSTER (`onAllGroupsEmpty: "throw"`); `loadStageStandings`
    // answers the grouped variant with no group (`"none"`: no table); the public
    // standings page falls back to the ungrouped rule (`"ungrouped"`) and then
    // to its empty-roster option (`emptyList`); the kiosk, the public crosstable
    // page and the reports ignore groups and land on `emptyList` directly. Every
    // table that is drawn shows the whole field on the stage's rounds.
    const wholeField = [call(3, { stageId: "s1", entrantIds: [] }, ["p1", "p2", "p3", "p4"], [3])];
    expect(await surfaces(CASES["grouped stage with zero slots (index > 0)"])).toEqual(
      pinned({
        engine: { error: "EMPTY_ROSTER" },
        stageTable: [],
        kiosk: wholeField,
        kioskCross: wholeField,
        publicPage: wholeField,
        publicCross: wholeField,
        reports: wholeField,
      }),
    );
  });

  test("grouped stage 0 whose groups are all empty", async () => {
    // PIN (same row, at index 0). The engine throws; `loadStageStandings` has no
    // table; the public standings page falls back to the ungrouped rule, which
    // at index 0 is no scope at all (the whole field, its rounds by number) —
    // as the kiosk and the public crosstable page always do at index 0. The
    // reports print nothing (one stage's rounds: the classic reading).
    const unscoped = [call(2, undefined, ["p1", "p2", "p3", "p4"], [1, 2])];
    expect(await surfaces(CASES["grouped stage 0, every group empty"])).toEqual(
      pinned({
        engine: { error: "EMPTY_ROSTER" },
        stageTable: [],
        kiosk: unscoped,
        kioskCross: unscoped,
        publicPage: unscoped,
        publicCross: unscoped,
        reports: [],
      }),
    );
  });

  test("grouped stage 0", async () => {
    // At index 0 every surface still scopes per group, with the stageId (open
    // issues A12) — the reports too: their rounds span one stage, but a round-
    // robin pipeline's stage may be grouped, so `loadReportScoreStages` reads
    // the stages and answers that stage with its groups.
    const groupA = call(2, { stageId: "s0", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [1, 2]);
    const groupB = call(2, { stageId: "s0", entrantIds: ["p3", "p4"] }, ["p3", "p4"], [1, 2]);
    expect(await surfaces(CASES["grouped stage 0 (index 0)"])).toEqual(pinned({
      engine: [groupA, groupB],
      stageTable: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      kiosk: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      kioskCross: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      publicPage: [groupA, groupB],
      publicCross: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
      reports: [
        { ...groupA, group: "A" },
        { ...groupB, group: "B" },
      ],
    }));
  });

  test("single-stage grouped round robin: every surface ranks per group", async () => {
    // Review finding 2 of A12: one stage only, yet grouped — every display
    // surface shows one table per group, as the engine and loadStageStandings.
    const groupA = call(2, { stageId: "s0", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [1, 2]);
    const groupB = call(2, { stageId: "s0", entrantIds: ["p3", "p4"] }, ["p3", "p4"], [1, 2]);
    const labelled = [
      { ...groupA, group: "A" },
      { ...groupB, group: "B" },
    ];
    expect(await surfaces(CASES["single-stage grouped round robin"])).toEqual(pinned({
      engine: [groupA, groupB],
      stageTable: labelled,
      kiosk: labelled,
      kioskCross: labelled,
      publicPage: [groupA, groupB],
      publicCross: labelled,
      reports: labelled,
    }));
  });

  test("ungrouped stage 0: no scope anywhere (the whole field, the stage's rounds by round number)", async () => {
    const unscoped = [call(2, undefined, ["p1", "p2", "p3", "p4"], [1, 2])];
    expect(await surfaces(CASES["ungrouped stage 0"])).toEqual(pinned({
      ...everywhere(unscoped),
      // Rounds of one stage only: the reports read the classic way (`null`).
      reports: [],
    }));
  });

  test("stage with no rounds yet", async () => {
    // PIN (difference to verify: none listed — a no-rounds stage). The engine
    // and `loadStageStandings` still rank (`round` undefined, scoped to the
    // stage, so no round is folded: everybody on 0); the kiosk and the public
    // standings show their empty state, the public crosstable its empty fields; the reports skip a stage without a
    // completed round.
    const ranked = [call(undefined, { stageId: "s1", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [])];
    expect(await surfaces(CASES["stage with no rounds yet"])).toEqual(pinned({
      engine: ranked,
      stageTable: ranked,
      kiosk: [],
      kioskCross: [],
      publicPage: [],
      publicCross: [call(0, { stageId: "s1", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [])],
      reports: [],
    }));
  });

  test("completed terminal stage: every surface agrees (its last completed round)", async () => {
    expect(await surfaces(CASES["completed stage (terminal, every stage COMPLETED)"])).toEqual(
      everywhere([call(4, { stageId: "s1", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [3, 4])]),
    );
  });

  test("team stage: team ids from the slots, the same on every surface (withdrawn t3 included)", async () => {
    expect(await surfaces(CASES["team stage"])).toEqual(
      everywhere([call(3, { stageId: "s1", entrantIds: ["t1", "t3"] }, ["t1", "t3"], [3])]),
    );
  });
});

describe("the 'completed rounds of the stage' query", () => {
  /**
   * The `round.findMany` calls a surface makes for its completed round NUMBERS
   * (a COMPLETED filter, no `include`; the crosstable loaders' game reads are
   * `crosstable-rounds.ts`'s own).
   */
  async function completedRoundQueries(run: (c: Case) => Promise<unknown>, c: Case) {
    await run(c);
    return stub.round.findMany.mock.calls
      .map(([args]) => args as { where?: { status?: unknown }; include?: unknown })
      .filter((args) => args?.where?.status === "COMPLETED" && !args.include);
  }

  const SAME_QUERY = {
    where: { tournamentId: "t1", status: "COMPLETED", stageId: "s1" },
    orderBy: { roundNumber: "asc" },
    select: { roundNumber: true },
  };

  test.each([
    ["kiosk standings", kiosk],
    ["kiosk crosstable", kioskCross],
    ["public standings page", publicPage],
    ["public crosstable page", publicCross],
  ] as const)("%s: one query, the same arguments", async (_label, run) => {
    vi.clearAllMocks();
    expect(await completedRoundQueries(run, CASES["stage with roster"])).toEqual([SAME_QUERY]);
  });

  test("a classic tournament (one stage): the same query without stageId", async () => {
    const classic: Case = {
      target: "s0",
      fixture: { ...pipeline({ s0: { status: "ACTIVE" } }), stages: [stage({ id: "s0", index: 0, status: "ACTIVE" })] },
    };
    const unscoped = { ...SAME_QUERY, where: { tournamentId: "t1", status: "COMPLETED" } };
    for (const run of [kiosk, kioskCross, publicPage, publicCross]) {
      vi.clearAllMocks();
      expect(await completedRoundQueries(run, classic)).toEqual([unscoped]);
    }
  });

  test("the pipeline loaders read the same numbers from the stage rows (kiosk: completedRoundNumbers; public: completedRoundNumbers)", async () => {
    // The kiosk's own loader and `loadPublicStagePipeline` both derive the
    // stage's completed rounds from `stage.roundsList`; the standings / crosstable
    // tables then query them again (above). The loader comparison is in
    // src/lib/kiosk/__tests__/snapshots-two-stage-pipeline.test.ts ("the kiosk's
    // pipeline loader vs loadPublicStagePipeline").
    installPipeline(stub, CASES["stage with roster"].fixture);
    const { loadPublicStagePipeline } = await import("@/lib/stages/public-surface");
    const pipelineView = await loadPublicStagePipeline("t1", db as never);
    expect(pipelineView.stages.map((s) => [s.id, s.completedRoundNumbers])).toEqual([
      ["s0", [1, 2]],
      ["s1", [3]],
    ]);
  });
});

describe("slot → entrant id on the scope surfaces (item: slotEntrantId)", () => {
  /**
   * One slot of each shape — player, team, empty, both ids set (no CHECK
   * constraint forbids the last two) — on an individual and on a team stage.
   * Every scope copy reads the slot by the STAGE's kind
   * (`kind === "team" ? slot.teamId : slot.playerId`) and drops a missing id, so
   * the wrong-kind and empty slots vanish and a both-set slot counts once, as
   * the stage's kind says. Compare `slot-entrant-id-characterization.test.ts`
   * for the sites that coalesce (`slot.playerId ?? slot.teamId`).
   */
  const MIXED: FakeSlot[] = [
    { stageId: "s1", seed: 1, playerId: "p1", teamId: null },
    { stageId: "s1", seed: 2, playerId: null, teamId: "t1" },
    { stageId: "s1", seed: 3, playerId: null, teamId: null },
    { stageId: "s1", seed: 4, playerId: "p2", teamId: "t2" },
  ];

  test("individual stage: player ids only (the team and empty slots dropped)", async () => {
    expect(await surfaces({ target: "s1", fixture: pipeline({ slots: MIXED }) })).toEqual(
      everywhere([call(3, { stageId: "s1", entrantIds: ["p1", "p2"] }, ["p1", "p2"], [3])]),
    );
  });

  test("team stage: team ids only (the player and empty slots dropped)", async () => {
    expect(await surfaces({ target: "s1", fixture: pipeline({ team: true, slots: MIXED }) })).toEqual(
      everywhere([call(3, { stageId: "s1", entrantIds: ["t1", "t2"] }, ["t1", "t2"], [3])]),
    );
  });
});

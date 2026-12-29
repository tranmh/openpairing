import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/standings` through the REAL stage standings loader
 * (`loadStageStandings`, `src/lib/stages/standings.ts`) on an in-memory
 * pipeline — the gaps left by `standings-classic-route.test.ts` (the seven
 * types on the single-stage path) and `standings-stage-route.test.ts` (the
 * modes, with the loader mocked): the read guard, the stage system of every
 * family, the explicit stage of index 0, the round clamp, the empty roster, the
 * StageGroup scopes and withdrawn entrants
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5, step 0).
 *
 * The score calculators are the recording fakes of
 * `src/lib/stages/__tests__/helpers/pipeline-fixture.ts` (`round`, `scope`, and
 * the field / rounds the real calculator would fold); the bracket engines are
 * mocked (their ranking is the engines' own business, `knockout-stage-engine` /
 * `placement-stage-engine` tests).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateTeamStandings,
}));
// The WAM groups (A9 / A13): a WAM stage answers the WAM group tables.
const calculateWamStandings = vi.fn();
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: (...a: unknown[]) => calculateWamStandings(...a),
}));
const wamGroup = (groupName: string, ids: string[]) => ({
  groupName,
  playerCount: ids.length,
  totalRounds: 1,
  completedRounds: 1,
  standings: { rows: ids.map((playerId, i) => ({ rank: i + 1, playerId, score: 1 - i, tiebreaks: [] })), tiebreakColumns: [] },
});
const rankStage = vi.fn();
const isComplete = vi.fn();
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: vi.fn(() => ({ rankStage, isComplete })),
}));

import { db } from "@/lib/db";
import { GET } from "@/app/api/tournaments/[id]/standings/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { STAGE_SYSTEMS, TOURNAMENT_TYPES, isBracketSystem, isTeamSystem } from "@/lib/tournament-types";
import {
  PLAYERS,
  TEAMS,
  installPipeline,
  recorder,
  stage,
  type FakeGroup,
  type FakeSlot,
  type PipelineFixture,
} from "@/lib/stages/__tests__/helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;
type Res = { status: number; body: Record<string, unknown> };

const params = Promise.resolve({ id: "t1" });
const get = async (query = "") =>
  (await GET(new Request(`https://x/api/tournaments/t1/standings${query}`), { params })) as unknown as Res;

function slotsOf(ids: string[], team: boolean, groups?: string[]): FakeSlot[] {
  return ids.map((id, i) => ({
    stageId: "s1",
    seed: i + 1,
    playerId: team ? null : id,
    teamId: team ? id : null,
    groupId: groups?.[i] ?? null,
  }));
}

/** Qualifier s0 (rounds 1–2 done) → s1 of `system` (round 3 done, 4 paired). */
function pipeline(system: string, over: Partial<PipelineFixture> = {}): PipelineFixture {
  const team = isTeamSystem(system);
  return {
    tournament: { id: "t1", type: team ? "SWISS_TEAM" : "SWISS", rounds: 4 },
    stages: [
      stage({ id: "s0", index: 0, name: "Qualifier", pairingSystem: team ? "SWISS_TEAM" : "SWISS", status: "COMPLETED" }),
      stage({ id: "s1", index: 1, name: "Final", pairingSystem: system, status: "ACTIVE" }),
    ],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
      { roundNumber: 4, status: "PAIRED", stageId: "s1" },
    ],
    slots: slotsOf(team ? ["t1", "t3"] : ["p1", "p2", "p4"], team),
    groups: [],
    players: PLAYERS,
    teams: TEAMS,
    ...over,
  };
}

function scoreCalls() {
  return recorder.calls.map(({ fn, arity, round, scope, field, rounds }) => ({ fn, arity, round, scope, field, rounds }));
}

beforeEach(() => {
  vi.clearAllMocks();
  installPipeline(stub, pipeline("ROUND_ROBIN"));
  // A bracket ranking with the withdrawn p4 / t3 in it.
  rankStage.mockImplementation(async (ctx: { stage: { pairingSystem: string } }) =>
    isTeamSystem(ctx.stage.pairingSystem)
      ? [
          { rank: 1, teamId: "t1", score: 1, tiebreaks: [] },
          { rank: 2, teamId: "t3", score: 0, tiebreaks: [] },
        ]
      : [
          { rank: 1, playerId: "p1", score: 1, tiebreaks: [] },
          { rank: 2, playerId: "p4", score: 0, tiebreaks: [], withdrawn: true },
        ],
  );
  isComplete.mockResolvedValue(false);
  calculateWamStandings.mockResolvedValue({ groups: [wamGroup("B", ["p2", "p4"]), wamGroup("A", ["p1", "p3"])] });
});

describe("read-access guard", () => {
  test("the guard runs with the route's id before any read", async () => {
    await get();
    expect(requireTournamentReadAccess).toHaveBeenCalledWith("t1");
  });

  test("a denied guard answers its own response and reads nothing", async () => {
    vi.mocked(requireTournamentReadAccess).mockResolvedValueOnce({ error: { status: 403 } } as never);
    const res = await get("?stageId=s1");
    expect(res.status).toBe(403);
    expect(stub.tournament.findUnique).not.toHaveBeenCalled();
    expect(stub.stage.findMany).not.toHaveBeenCalled();
    expect(recorder.calls).toEqual([]);
  });

  test("a tournament the guard let through but the type query cannot find: an alerting 500", async () => {
    stub.tournament.findUnique.mockResolvedValueOnce(null);
    const res = await get();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
  });
});

describe("the stage system decides the table, for every system", () => {
  // The default of a pipeline (s1 ACTIVE) and `?stageId=s1` answer the same.
  test.each(STAGE_SYSTEMS)("%s stage", async (system) => {
    installPipeline(stub, pipeline(system));
    const byDefault = await get();
    const team = isTeamSystem(system);
    const calls = scoreCalls();
    if (isBracketSystem(system)) {
      expect(byDefault.body).toMatchObject({
        variant: "bracket",
        decided: false,
        kind: team ? "team" : "individual",
        tiebreakColumns: [],
        // Withdrawn entrants keep their name (`loadEntrantNames` reads them all).
        rows: team
          ? [
              { rank: 1, entrantId: "t1", teamId: "t1", name: "Rooks" },
              { rank: 2, entrantId: "t3", teamId: "t3", name: "Bishops" },
            ]
          : [
              { rank: 1, entrantId: "p1", playerId: "p1", name: "Anna" },
              { rank: 2, entrantId: "p4", playerId: "p4", name: "Dora" },
            ],
      });
      expect(calls).toEqual([]);
    } else if (system === "WAM") {
      // A WAM stage answers its WAM groups (A9 / A13), labels in sorted order,
      // folded up to the stage's last completed round; no score calculator.
      expect(byDefault.body).toMatchObject({ variant: "grouped", kind: "individual" });
      const body = byDefault.body as { groups: { groupId: string; index: number; label: string; standings: { rows: { playerId: string }[] } }[] };
      expect(body.groups.map((g) => [g.groupId, g.index, g.label, g.standings.rows.map((r) => r.playerId)])).toEqual([
        ["A", 0, "A", ["p1", "p3"]],
        ["B", 1, "B", ["p2", "p4"]],
      ]);
      expect(calculateWamStandings).toHaveBeenCalledWith("t1", { upToRound: 3 });
      expect(calls).toEqual([]);
    } else {
      expect(byDefault.body).toMatchObject({ variant: "score", kind: team ? "team" : "individual" });
      expect(calls).toEqual([
        {
          fn: team ? "calculateTeamStandings" : "calculateStandings",
          arity: 3,
          round: 3,
          scope: { stageId: "s1", entrantIds: team ? ["t1", "t3"] : ["p1", "p2", "p4"] },
          field: team ? ["t1", "t3"] : ["p1", "p2", "p4"],
          rounds: [3],
        },
      ]);
    }
    recorder.calls = [];
    const explicit = await get("?stageId=s1");
    expect(explicit.body).toEqual(byDefault.body);
    expect(scoreCalls()).toEqual(calls);
  });

  test.each(TOURNAMENT_TYPES)(
    "tournament.type %s does not change a pipeline's answer (the stage's system does)",
    async (type) => {
      const f = pipeline("ROUND_ROBIN");
      installPipeline(stub, { ...f, tournament: { ...f.tournament, type } });
      const res = await get();
      expect(res.body).toMatchObject({ variant: "score", stageId: "s1", kind: "individual" });
      expect(scoreCalls().map((c) => c.scope)).toEqual([{ stageId: "s1", entrantIds: ["p1", "p2", "p4"] }]);
    },
  );
});

// A13: `?stageId=` naming the implicit stage of a single-stage WAM answered one
// score table while the request without it answers the WAM groups.
describe("a WAM stage 0 (A13, and the WAM → knockout pipeline)", () => {
  function wamPipeline(stages: PipelineFixture["stages"]): PipelineFixture {
    return {
      ...pipeline("ROUND_ROBIN"),
      tournament: { id: "t1", type: "WAM", rounds: 3 },
      stages,
      rounds: [
        { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
        { roundNumber: 3, status: "PAIRED", stageId: "s1" },
      ],
      slots: [],
    };
  }

  test("single-stage WAM, ?stageId= of its stage: the WAM groups, not one score table", async () => {
    installPipeline(stub, wamPipeline([stage({ id: "s0", index: 0, pairingSystem: "WAM", status: "ACTIVE" })]));
    const res = await get("?stageId=s0");
    // The lone stage is the tournament (decision 2026-12-13, A13): the
    // classic WAM groups answer plus the `stages` summary
    // (standings-stage-route.test.ts pins the shape for all seven types).
    expect(res.body).toMatchObject({
      groups: expect.any(Array),
      stages: [expect.objectContaining({ id: "s0", pairingSystem: "WAM" })],
    });
    expect((res.body as { groups: unknown[] }).groups).toHaveLength(2);
    expect(calculateWamStandings).toHaveBeenCalledTimes(1);
    expect(scoreCalls()).toEqual([]);
  });

  test("WAM stage 0 + KNOCKOUT stage 1: ?stageId= of stage 0 answers the groups", async () => {
    installPipeline(
      stub,
      wamPipeline([
        stage({ id: "s0", index: 0, pairingSystem: "WAM", status: "COMPLETED" }),
        stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT", status: "ACTIVE" }),
      ]),
    );
    const res = await get("?stageId=s0");
    expect(res.body).toMatchObject({ variant: "grouped", stageIndex: 0 });
    expect((res.body as { groups: unknown[] }).groups).toHaveLength(2);
  });
});

describe("scope and rounds of a score stage", () => {
  test("?stageId= of stage 0: unscoped (two-argument call), the whole field up to its last round", async () => {
    const res = await get("?stageId=s0");
    expect(res.body).toMatchObject({ variant: "score", stageId: "s0", stageIndex: 0 });
    expect(scoreCalls()).toEqual([
      { fn: "calculateStandings", arity: 2, round: 2, scope: undefined, field: ["p1", "p2", "p3", "p4"], rounds: [1, 2] },
    ]);
  });

  test("?round= is clamped to the stage's own completed rounds", async () => {
    // Round 2 belongs to the qualifier: the stage's first completed round (3) is
    // used instead; round 9 does not exist: the stage's last completed one.
    await get("?stageId=s1&round=2");
    await get("?stageId=s1&round=9");
    expect(scoreCalls().map((c) => c.round)).toEqual([3, 3]);
  });

  test("EMPTY roster: 200 with the stage-only scope — every entrant on the stage's rounds", async () => {
    // PIN (difference to verify: "stage scope with an empty roster"). The route
    // does NOT see the engine's EMPTY_ROSTER (`loadStageStandings` has its own
    // scope rule), so the 409 mapping of a StageError is not reached here.
    installPipeline(stub, pipeline("ROUND_ROBIN", { slots: [] }));
    const res = await get();
    expect(res.status).toBe(200);
    expect(scoreCalls()).toEqual([
      {
        fn: "calculateStandings",
        arity: 3,
        round: 3,
        scope: { stageId: "s1" },
        field: ["p1", "p2", "p3", "p4"],
        rounds: [3],
      },
    ]);
  });

  test("StageGroup scopes: one table per group, labels in group order", async () => {
    const groups: FakeGroup[] = [
      { id: "gB", stageId: "s1", index: 1, label: "B" },
      { id: "gA", stageId: "s1", index: 0, label: "A" },
    ];
    installPipeline(
      stub,
      pipeline("ROUND_ROBIN", { groups, slots: slotsOf(["p1", "p2", "p3", "p4"], false, ["gA", "gB", "gA", "gB"]) }),
    );
    const res = await get();
    expect(res.body).toMatchObject({ variant: "grouped" });
    const body = res.body as { groups: { groupId: string; label: string; standings: { rows: { playerId: string; withdrawn?: boolean }[] } }[] };
    expect(body.groups.map((g) => [g.groupId, g.label, g.standings.rows.map((r) => r.playerId)])).toEqual([
      ["gA", "A", ["p1", "p3"]],
      ["gB", "B", ["p2", "p4"]],
    ]);
    // The withdrawn p4 stays in its group's table, flagged by the calculator.
    expect(body.groups[1].standings.rows[1].withdrawn).toBe(true);
  });

  test("StageGroup scopes with no slot in any group: the grouped variant with NO group (not EMPTY_ROSTER)", async () => {
    // PIN (difference to verify: "stage scope with an empty roster", grouped
    // twin): the engine throws EMPTY_ROSTER for the same stage.
    installPipeline(
      stub,
      pipeline("ROUND_ROBIN", { groups: [{ id: "gA", stageId: "s1", index: 0, label: "A" }], slots: slotsOf(["p1"], false) }),
    );
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ variant: "grouped", groups: [] });
    expect(recorder.calls).toEqual([]);
  });

  test("withdrawn entrants: kept in the scope and flagged in the rows (individual)", async () => {
    const res = await get();
    const rows = (res.body as { standings: { rows: { playerId: string; withdrawn?: boolean }[] } }).standings.rows;
    expect(rows.map((r) => [r.playerId, r.withdrawn === true])).toEqual([
      ["p1", false],
      ["p2", false],
      ["p4", true],
    ]);
  });

  test("a stage without a completed round: ranked anyway with no round (everyone on 0)", async () => {
    installPipeline(
      stub,
      pipeline("ROUND_ROBIN", {
        rounds: [
          { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
          { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
          { roundNumber: 3, status: "PAIRED", stageId: "s1" },
        ],
      }),
    );
    await get("?round=2");
    // No completed stage round: `clampRound([], 2)` hands the asked round through.
    expect(scoreCalls().map((c) => [c.round, c.rounds])).toEqual([[2, []]]);
  });
});

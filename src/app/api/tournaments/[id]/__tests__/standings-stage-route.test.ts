import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `GET /api/tournaments/[id]/standings` with the Phase-10 query parameters
 * (docs/plans/multi-stage-pipeline.md §API surface).
 *
 * The contract this pins, in priority order:
 *
 *  1. **A single-stage tournament with no new parameters answers EXACTLY as before.**
 *     Same per-type branches (WAM / KO / team KO / team / individual), same payload,
 *     no extra key. Every classic tournament is single-stage after the Phase-1
 *     backfill, so this is the path that must not move.
 *  2. `?stageId=` → that stage's table, plus a `stages` summary for the tab strip.
 *  3. `?view=final` → the combined Endstand with its `status`.
 *  4. A multi-stage pipeline with NEITHER parameter defaults to the ACTIVE stage —
 *     never to the whole tournament, which would fold a knockout's games into the
 *     qualifier's Buchholz.
 *  5. Query validation is Zod, but `?round=` keeps its long-standing 400 message so
 *     no existing client has to learn a new error shape.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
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

const loadStageStandings = vi.fn();
const loadEntrantNames = vi.fn();
vi.mock("@/lib/stages/standings", () => ({
  loadStageStandings: (...a: unknown[]) => loadStageStandings(...a),
  loadEntrantNames: (...a: unknown[]) => loadEntrantNames(...a),
}));

const loadFinalRanking = vi.fn();
vi.mock("@/lib/stages/final-ranking", () => ({
  loadFinalRanking: (...a: unknown[]) => loadFinalRanking(...a),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
const stageGroupCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findMany: (...a: unknown[]) => stageFindMany(...a) },
    stageGroup: { count: (...a: unknown[]) => stageGroupCount(...a) },
  },
}));

import { GET } from "@/app/api/tournaments/[id]/standings/route";
import { StageError } from "@/lib/stages/types";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

function req(query = "") {
  return new Request(`https://x/api/tournaments/t1/standings${query}`);
}
const params = Promise.resolve({ id: "t1" });

function stageRow(over: Record<string, unknown>) {
  return {
    id: "s0",
    index: 0,
    name: "Vorrunde",
    pairingSystem: "SWISS",
    status: "ACTIVE",
    isPlayoff: false,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  tournamentFindUnique.mockResolvedValue({ id: "t1", type: "SWISS" });
  stageFindMany.mockResolvedValue([stageRow({})]);
  calculateStandings.mockResolvedValue({ rows: [{ rank: 1 }], tiebreakColumns: [] });
  calculateTeamStandings.mockResolvedValue({ rows: [], tiebreakColumns: [] });
  calculateWamStandings.mockResolvedValue({ groups: [] });
  calculateKoStandings.mockResolvedValue({ entries: [] });
  calculateTeamKoStandings.mockResolvedValue({ entries: [] });
  loadEntrantNames.mockResolvedValue({});
  stageGroupCount.mockResolvedValue(0);
});

describe("single-stage tournaments keep today's exact behavior", () => {
  test("no params: the individual calculator payload, and NOTHING else", async () => {
    const res = (await GET(req(), { params })) as unknown as { status: number; body: unknown };
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ rows: [{ rank: 1 }], tiebreakColumns: [] });
    expect(res.body).not.toHaveProperty("stages");
    expect(calculateStandings).toHaveBeenCalledWith("t1", undefined);
    expect(loadStageStandings).not.toHaveBeenCalled();
  });

  test("?round= still narrows the table", async () => {
    await GET(req("?round=3"), { params });
    expect(calculateStandings).toHaveBeenCalledWith("t1", 3);
  });

  test.each([
    ["WAM", () => calculateWamStandings],
    ["KNOCKOUT", () => calculateKoStandings],
    ["KNOCKOUT_TEAM", () => calculateTeamKoStandings],
  ] as const)("%s keeps its own branch", async (type, getMock) => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type });
    stageFindMany.mockResolvedValue([stageRow({ pairingSystem: type })]);
    await GET(req(), { params });
    expect(getMock()).toHaveBeenCalledWith("t1");
  });

  test("a team type uses the team calculator", async () => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type: "SWISS_TEAM" });
    stageFindMany.mockResolvedValue([stageRow({ pairingSystem: "SWISS_TEAM" })]);
    await GET(req("?round=2"), { params });
    expect(calculateTeamStandings).toHaveBeenCalledWith("t1", 2);
  });

  test("a tournament with zero stage rows also falls through to the classic path", async () => {
    stageFindMany.mockResolvedValue([]);
    await GET(req(), { params });
    expect(calculateStandings).toHaveBeenCalled();
    expect(loadStageStandings).not.toHaveBeenCalled();
  });
});

describe("?stageId= of a single-stage tournament's implicit stage (decision 2026-12-13, open-issues A13)", () => {
  // The answer without stageId — the classic path of every type (the WAM
  // groups for a WAM), never one score table — plus the `stages` summary a
  // stageId caller reads (review F3; the answer without stageId unchanged).
  test.each(TOURNAMENT_TYPES)("%s: the answer without stageId, with the stages summary", async (type) => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type });
    stageFindMany.mockResolvedValue([stageRow({ pairingSystem: type })]);
    loadStageStandings.mockResolvedValue({ stageId: "s0", variant: "score", standings: { rows: [], tiebreakColumns: [] } });
    const classic = (await GET(req("?round=2"), { params })) as unknown as { status: number; body: object };
    const classicCalls = [calculateStandings, calculateTeamStandings, calculateWamStandings, calculateKoStandings, calculateTeamKoStandings].map(
      (m) => m.mock.calls.slice(),
    );
    vi.clearAllMocks();
    stageGroupCount.mockResolvedValue(0);
    const scoped = (await GET(req("?stageId=s0&round=2"), { params })) as unknown as { status: number; body: unknown };
    expect(scoped.status).toBe(200);
    expect(classic.body).not.toHaveProperty("stages");
    expect(scoped.body).toEqual({
      ...classic.body,
      stages: [{ id: "s0", index: 0, name: "Vorrunde", pairingSystem: type, status: "ACTIVE", isPlayoff: false }],
    });
    expect(loadStageStandings).not.toHaveBeenCalled();
    expect(
      [calculateStandings, calculateTeamStandings, calculateWamStandings, calculateKoStandings, calculateTeamKoStandings].map((m) => m.mock.calls),
    ).toEqual(classicCalls);
  });

  // Review F3: only a lone stage that IS the tournament takes the classic
  // path — one pairing the type's own system, without groups. A mismatched
  // stage (a converted tournament's history) or a grouped round robin
  // (PATCH …/stages/[stageId] accepts groupCount on it) keeps the stage
  // answer.
  test.each<[string, string, Record<string, unknown>, number]>([
    ["a stage pairing another system than the type", "SWISS", { pairingSystem: "ROUND_ROBIN" }, 0],
    ["a grouped round robin (config.groupCount)", "ROUND_ROBIN", { pairingSystem: "ROUND_ROBIN", config: { groupCount: 2 } }, 0],
    ["a grouped round robin (StageGroup rows)", "ROUND_ROBIN", { pairingSystem: "ROUND_ROBIN", config: {} }, 2],
  ])("%s: the stage's own answer", async (_name, type, stage, groups) => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type });
    stageFindMany.mockResolvedValue([stageRow(stage)]);
    stageGroupCount.mockResolvedValue(groups);
    loadStageStandings.mockResolvedValue({ stageId: "s0", variant: "score", standings: { rows: [], tiebreakColumns: [] } });
    const res = (await GET(req("?stageId=s0"), { params })) as unknown as { status: number; body: Record<string, unknown> };
    expect(res.status).toBe(200);
    expect(loadStageStandings).toHaveBeenCalledTimes(1);
    expect(res.body).toMatchObject({ stageId: "s0", variant: "score" });
    expect(res.body.stages).toHaveLength(1);
  });

  test("an unknown stage id is still a 404", async () => {
    const res = (await GET(req("?stageId=nope"), { params })) as unknown as { status: number; body: { error: string } };
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("stagesApi.stageNotFound");
  });
});

// Final review, finding 1: the request without stageId answered one
// cross-group table for a grouped single-stage round robin while
// `?stageId=` answered `variant: "grouped"`. Both requests now follow one
// rule (`isClassicSingleStage`): a lone stage that IS the tournament answers
// the classic way, any other lone stage its stage answer.
describe("without stageId, a single-stage tournament answers like ?stageId= of its stage", () => {
  const stageAnswer = { stageId: "s0", variant: "grouped", groups: [{ label: "A" }, { label: "B" }] };
  test.each<[string, string, Record<string, unknown>, number, "classic" | "stage"]>([
    ["plain single stage", "ROUND_ROBIN", { pairingSystem: "ROUND_ROBIN", config: {} }, 0, "classic"],
    ["mismatched single stage", "SWISS", { pairingSystem: "ROUND_ROBIN", config: {} }, 0, "stage"],
    ["grouped single stage (config.groupCount)", "ROUND_ROBIN", { pairingSystem: "ROUND_ROBIN", config: { groupCount: 2 } }, 0, "stage"],
    ["grouped single stage (StageGroup rows)", "ROUND_ROBIN", { pairingSystem: "ROUND_ROBIN", config: {} }, 2, "stage"],
    ["single-stage WAM with groups (Player.group labels)", "WAM", { pairingSystem: "WAM", config: {} }, 0, "classic"],
  ])("%s", async (_name, type, stage, groupRows, expected) => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type });
    stageFindMany.mockResolvedValue([stageRow(stage)]);
    stageGroupCount.mockResolvedValue(groupRows);
    calculateWamStandings.mockResolvedValue({ groups: [{ groupName: "A" }, { groupName: "B" }] });
    loadStageStandings.mockResolvedValue(stageAnswer);
    const bare = (await GET(req(), { params })) as unknown as { status: number; body: Record<string, unknown> };
    const scoped = (await GET(req("?stageId=s0"), { params })) as unknown as { status: number; body: Record<string, unknown> };
    expect(bare.status).toBe(200);
    expect(scoped.status).toBe(200);
    if (expected === "stage") {
      expect(bare.body).toEqual(scoped.body);
      expect(bare.body).toMatchObject(stageAnswer);
      expect(loadStageStandings).toHaveBeenCalledTimes(2);
      expect(loadStageStandings.mock.calls.map((c) => c[1].id)).toEqual(["s0", "s0"]);
      expect(calculateStandings).not.toHaveBeenCalled();
    } else {
      // The classic answer; the stageId caller also gets the stages summary.
      const { stages, ...rest } = scoped.body;
      expect(stages).toHaveLength(1);
      expect(bare.body).toEqual(rest);
      expect(bare.body).not.toHaveProperty("stages");
      expect(loadStageStandings).not.toHaveBeenCalled();
    }
  });

  test("a pipeline: the active stage either way", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "ACTIVE", pairingSystem: "KNOCKOUT" }),
    ]);
    loadStageStandings.mockResolvedValue({ stageId: "s1", variant: "bracket", rows: [] });
    const bare = (await GET(req(), { params })) as unknown as { body: Record<string, unknown> };
    const scoped = (await GET(req("?stageId=s1"), { params })) as unknown as { body: Record<string, unknown> };
    expect(bare.body).toEqual(scoped.body);
    expect(loadStageStandings.mock.calls.map((c) => c[1].id)).toEqual(["s1", "s1"]);
  });
});

describe("?stageId=", () => {
  const stages = [
    stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
    stageRow({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT", status: "ACTIVE" }),
  ];

  beforeEach(() => {
    stageFindMany.mockResolvedValue(stages);
    tournamentFindUnique
      .mockResolvedValueOnce({ id: "t1", type: "SWISS" })
      .mockResolvedValue({ id: "t1", type: "SWISS", rounds: 5 });
    loadStageStandings.mockResolvedValue({
      stageId: "s0",
      stageIndex: 0,
      stageName: "Vorrunde",
      pairingSystem: "SWISS",
      stageStatus: "COMPLETED",
      isPlayoff: false,
      kind: "individual",
      variant: "score",
      standings: { rows: [], tiebreakColumns: [] },
    });
  });

  test("returns that stage's payload plus the tab-strip summary", async () => {
    const res = (await GET(req("?stageId=s0"), { params })) as unknown as {
      status: number;
      body: Record<string, unknown>;
    };
    expect(res.status).toBe(200);
    expect(res.body.stageId).toBe("s0");
    expect(res.body.variant).toBe("score");
    expect(res.body.stages).toEqual([
      { id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS", status: "COMPLETED", isPlayoff: false },
      { id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT", status: "ACTIVE", isPlayoff: false },
    ]);
    expect(loadStageStandings.mock.calls[0][1].id).toBe("s0");
  });

  test("passes ?round= through as the stage's upToRound", async () => {
    await GET(req("?stageId=s1&round=4"), { params });
    expect(loadStageStandings.mock.calls[0][2]).toMatchObject({ upToRound: 4 });
  });

  test("an unknown stage id is a 404, not a silent fallback to another stage", async () => {
    const res = (await GET(req("?stageId=nope"), { params })) as unknown as {
      status: number;
      body: { error: string };
    };
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("stagesApi.stageNotFound");
    expect(loadStageStandings).not.toHaveBeenCalled();
  });
});

describe("multi-stage default (no params)", () => {
  test("defaults to the ACTIVE stage, never to the whole tournament", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "ACTIVE", pairingSystem: "KNOCKOUT" }),
    ]);
    loadStageStandings.mockResolvedValue({ stageId: "s1", variant: "bracket", rows: [] });

    const res = (await GET(req(), { params })) as unknown as { body: Record<string, unknown> };
    expect(loadStageStandings.mock.calls[0][1].id).toBe("s1");
    expect(res.body.stages).toHaveLength(2);
    // The unscoped whole-tournament calculators are never reached for a pipeline.
    expect(calculateStandings).not.toHaveBeenCalled();
  });

  test("no ACTIVE stage: the lowest-index PENDING one, else the last", async () => {
    loadStageStandings.mockResolvedValue({ stageId: "x", variant: "bracket", rows: [] });
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "PENDING" }),
      stageRow({ id: "s2", index: 2, status: "PENDING" }),
    ]);
    await GET(req(), { params });
    expect(loadStageStandings.mock.calls[0][1].id).toBe("s1");

    loadStageStandings.mockClear();
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "COMPLETED" }),
    ]);
    await GET(req(), { params });
    expect(loadStageStandings.mock.calls[0][1].id).toBe("s1");
  });
});

describe("?view=final", () => {
  beforeEach(() => {
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "COMPLETED" }),
    ]);
    loadEntrantNames.mockResolvedValue({ p1: "Anna" });
  });

  test("returns the combined ranking with its status and the entrant names", async () => {
    loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      multiStage: true,
      terminalStageId: "s1",
      terminalStageComplete: true,
      kind: "individual",
      stages: [],
      entries: [{ entrantId: "p1", rank: 1 }],
    });

    const res = (await GET(req("?view=final"), { params })) as unknown as {
      status: number;
      body: Record<string, unknown>;
    };
    expect(res.status).toBe(200);
    expect(res.body.view).toBe("final");
    expect(res.body.status).toBe("FINAL");
    expect(res.body.entries).toEqual([{ entrantId: "p1", rank: 1 }]);
    expect(res.body.entrantNames).toEqual({ p1: "Anna" });
  });

  test("an unfinished pipeline is a 200 with status PARTIAL, not a 409", async () => {
    // A live view legitimately wants the partial table; a publishing client checks
    // the status. Refusing the request would force clients to guess.
    loadFinalRanking.mockResolvedValue({
      status: "PARTIAL",
      multiStage: true,
      terminalStageId: "s1",
      terminalStageComplete: false,
      kind: "individual",
      stages: [],
      entries: [],
    });
    const res = (await GET(req("?view=final"), { params })) as unknown as {
      status: number;
      body: Record<string, unknown>;
    };
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("PARTIAL");
  });

  test("view=final wins over a stageId (it is the whole-pipeline view)", async () => {
    loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      kind: "individual",
      stages: [],
      entries: [],
      multiStage: true,
      terminalStageId: "s1",
      terminalStageComplete: true,
    });
    await GET(req("?view=final&stageId=s0"), { params });
    expect(loadFinalRanking).toHaveBeenCalled();
    expect(loadStageStandings).not.toHaveBeenCalled();
  });
});

describe("query validation", () => {
  test.each(["?round=0", "?round=-1", "?round=abc", "?round="])(
    "%s keeps the existing round message and 400",
    async (query) => {
      const res = (await GET(req(query), { params })) as unknown as {
        status: number;
        body: { error: string };
      };
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("tournamentApi.invalidRoundParameter");
    },
  );

  test("an unknown ?view= is a Zod 400 with details", async () => {
    const res = (await GET(req("?view=weird"), { params })) as unknown as {
      status: number;
      body: { error: string; details?: unknown };
    };
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(res.body.details).toBeTruthy();
  });

  test("an empty ?stageId= is a 400, never 'all stages'", async () => {
    const res = (await GET(req("?stageId="), { params })) as unknown as { status: number };
    expect(res.status).toBe(400);
  });

  test("unknown parameters are ignored, as before", async () => {
    const res = (await GET(req("?category=c1"), { params })) as unknown as { status: number };
    expect(res.status).toBe(200);
  });
});

describe("failure shapes", () => {
  test("a StageError is a 409 with its code, not a 500", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "ACTIVE" }),
    ]);
    loadStageStandings.mockRejectedValue(
      new StageError("EMPTY_ROSTER", "no roster", { stageId: "s1" }),
    );
    const res = (await GET(req(), { params })) as unknown as {
      status: number;
      body: { error: string; code: string };
    };
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMPTY_ROSTER");
    expect(res.body.error).toBe("stagesApi.pipelineInvalid");
  });

  test("anything else stays a 500", async () => {
    calculateStandings.mockRejectedValue(new Error("boom"));
    const res = (await GET(req(), { params })) as unknown as { status: number };
    expect(res.status).toBe(500);
  });

  test("an unexpected failure is a 500 common.internalServerError with an admin alert", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    calculateStandings.mockRejectedValue(new Error("boom"));
    const res = (await GET(req(), { params })) as unknown as {
      status: number;
      body: { error: string };
    };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/tournaments/[id]/standings", status: 500 },
    });
  });

  test("a StageError never alerts", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ id: "s0", index: 0, status: "COMPLETED" }),
      stageRow({ id: "s1", index: 1, status: "ACTIVE" }),
    ]);
    loadStageStandings.mockRejectedValue(
      new StageError("EMPTY_ROSTER", "no roster", { stageId: "s1" }),
    );
    await GET(req(), { params });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("the read-access guard's error is returned untouched", async () => {
    const { requireTournamentReadAccess } = await import("@/lib/auth-helpers");
    vi.mocked(requireTournamentReadAccess).mockResolvedValueOnce({
      error: { status: 403 },
    } as never);
    const res = (await GET(req(), { params })) as unknown as { status: number };
    expect(res.status).toBe(403);
  });
});

/**
 * Characterization of POST .../stages/[stageId]/close and GET .../qualifiers
 * (docs/plans/maintainability-refactoring.md, Issue 4, steps D5/D6) before the
 * close decision moves into a pure planner (`planStageClose`) and both routes
 * share one ranking helper (`rankStageFromContext`).
 *
 * transition-routes.test.ts pins the main contract (payloads, staleness,
 * override re-validation, playoff insertion, re-checks, audit). This file adds:
 *  - EVERY early exit of the close POST before its transaction, with the exact
 *    status and body, and which exit wins when several apply;
 *  - the exact call sequence of the ranking step in both routes (db reads,
 *    engine calls, the identity of the ctx handed to the engine), so a shared
 *    helper can be proven call-identical;
 *  - the statement order of the close transaction (plain transition, playoff
 *    insertion, in-transaction re-check failure).
 *
 * The stage engine is mocked and its calls are recorded alongside the db calls
 * (helpers/tx-recorder.ts). `computeQualifiers` runs for real unless a test
 * replaces it to raise a specific StageError.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => {
    // Generated stage names (the inserted playoff) are persisted data, named in
    // the request's locale: a German request, so the pinned names stay German.
    if (ns === "stages") {
      const { bundleTranslator } = await import("@/test/bundle-translator");
      const de = (await import("../../../../../../../../messages/de.json")).default;
      return bundleTranslator(de as Record<string, unknown>, "stages");
    }
    return (key: string, params?: Record<string, unknown>) =>
      params ? `${key} ${JSON.stringify(params)}` : key;
  }),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    logAudit: vi.fn(async (args: unknown, tx?: unknown) => recorder.recordAudit(args, tx)),
    userActor: vi.fn((id: string) => ({ kind: "USER", userId: id })),
  };
});

const isComplete = vi.fn();
const rankStage = vi.fn();
vi.mock("@/lib/stages/registry", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    getStageEngine: vi.fn((system: string) => {
      recorder.record(`getStageEngine(${system})`);
      return {
        system,
        generateNextRound: vi.fn(),
        isComplete: (ctx: unknown) => {
          recorder.record(`engine(${system}).isComplete`);
          return isComplete(ctx);
        },
        rankStage: (ctx: unknown) => {
          recorder.record(`engine(${system}).rankStage`);
          return rankStage(ctx);
        },
      };
    }),
  };
});

const computeQualifiersOverride = vi.fn();
vi.mock("@/lib/stages/transition", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/stages/transition")>();
  return {
    ...real,
    computeQualifiers: (...a: Parameters<typeof real.computeQualifiers>) =>
      computeQualifiersOverride.getMockImplementation()
        ? computeQualifiersOverride(...a)
        : real.computeQualifiers(...a),
  };
});

import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { computePreviewHash } from "@/lib/stages/transition";
import { StageError, type StageRanking } from "@/lib/stages/types";

const TOP_K_4 = { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } as const;
const PER_GROUP_2 = { kind: "TOP_K_PER_GROUP", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } as const;

const tournament = { id: "t1", type: "SWISS", status: "IN_PROGRESS", rounds: 3 };

function stageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "stage-0",
    tournamentId: "t1",
    index: 0,
    name: "Vorrunde",
    pairingSystem: "SWISS",
    status: "ACTIVE",
    rounds: 3,
    config: {},
    transitionRule: TOP_K_4,
    isPlayoff: false,
    parentStageId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

function nextStageRow(overrides: Record<string, unknown> = {}) {
  return stageRow({
    id: "stage-1",
    index: 1,
    name: "K.o.",
    pairingSystem: "KNOCKOUT",
    status: "PENDING",
    rounds: 0,
    transitionRule: null,
    ...overrides,
  });
}

function cleanRanking(): StageRanking {
  return Array.from({ length: 8 }, (_, i) => ({
    playerId: `p${i + 1}`,
    rank: i + 1,
    score: 8 - i,
    tiebreaks: [{ type: "BUCHHOLZ" as const, value: 50 - i }],
  }));
}

/** p4/p5 share rank 4 → the k=4 cut is undecidable. */
function tiedRanking(): StageRanking {
  const r = cleanRanking();
  r[4] = { ...r[4], rank: r[3].rank, score: r[3].score, tiebreaks: r[3].tiebreaks };
  return r;
}

/** Two groups of four (A: g0..., B: g1...), ranked per group. */
function groupedRanking(): StageRanking {
  return [0, 1].flatMap((g) =>
    Array.from({ length: 4 }, (_, i) => ({
      playerId: `${g === 0 ? "a" : "b"}${i + 1}`,
      rank: i + 1,
      score: 4 - i,
      tiebreaks: [],
      groupIndex: g,
      groupLabel: g === 0 ? "A" : "B",
    })),
  );
}

function hashFor(ranking: StageRanking, rule: object = TOP_K_4) {
  return computePreviewHash({
    stageId: "stage-0",
    nextStageId: "stage-1",
    rule: rule as typeof TOP_K_4,
    ranking,
  });
}

let stages: ReturnType<typeof stageRow>[];

function setup(opts: { stages?: ReturnType<typeof stageRow>[]; tournamentRow?: unknown; basis?: number } = {}) {
  stages = opts.stages ?? [stageRow(), nextStageRow()];
  recorder.reset();
  recorder.on("db.tournament.findUnique", () =>
    opts.tournamentRow === undefined ? tournament : opts.tournamentRow,
  );
  recorder.on("db.stage.findMany", () => stages);
  recorder.on("db.stageSlot.findMany", () => []);
  recorder.on("db.stageGroup.findMany", () => []);
  recorder.on("db.round.count", () => opts.basis ?? 3);
  recorder.on("tx.stage.findUnique", (args) => {
    const id = (args as { where: { id: string } }).where.id;
    const row = stages.find((s) => s.id === id);
    return row ? { status: row.status } : null;
  });
  recorder.on("tx.round.count", () => opts.basis ?? 3);
  recorder.on("tx.stageSlot.count", () => 0);
  recorder.on("tx.stageSlot.findMany", () => []);
  recorder.on("tx.stageSlot.createMany", (args) => ({
    count: (args as { data: unknown[] }).data.length,
  }));
  recorder.on("tx.stage.findFirst", () => null);
  recorder.on("tx.stage.findMany", () => stages.filter((s) => s.index > 0));
  recorder.on("tx.stage.create", () => ({ id: "playoff-1", index: 1 }));
}

beforeEach(() => {
  vi.clearAllMocks();
  computeQualifiersOverride.mockReset();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({
    session: { user: { id: "u1" } },
  } as never);
  isComplete.mockResolvedValue(true);
  rankStage.mockResolvedValue(cleanRanking());
  setup();
});

type Res = { body: Record<string, unknown>; status: number };

async function close(body: unknown, stageId = "stage-0"): Promise<Res> {
  const { POST } = await import("../close/route");
  return (await POST(
    { json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body)) } as Request,
    { params: Promise.resolve({ id: "t1", stageId }) },
  )) as unknown as Res;
}

async function qualifiers(stageId = "stage-0"): Promise<Res> {
  const { GET } = await import("../qualifiers/route");
  return (await GET(new Request("http://x"), {
    params: Promise.resolve({ id: "t1", stageId }),
  })) as unknown as Res;
}

const noTransaction = () => expect(recorder.log.some((l) => l.includes("$transaction"))).toBe(false);

describe("POST close — early exits before the transaction (exact status and body)", () => {
  test("auth failure is returned untouched, before any read", async () => {
    const authError = { body: { error: "forbidden" }, status: 403 };
    vi.mocked(requireTournamentAccess).mockResolvedValue({ error: authError } as never);
    const res = await close({ previewHash: "x" });
    expect(res).toBe(authError);
    expect(recorder.log).toEqual([]);
  });

  test.each([
    ["tournament row missing", { tournamentRow: null }, "stage-0", 404, { code: "STAGE_NOT_FOUND", error: "stageNotFound" }],
    ["stage of another tournament", {}, "other", 404, { code: "STAGE_NOT_FOUND", error: "stageNotFound" }],
    ["a later stage, not the one being played", {}, "stage-1", 409, { code: "STAGE_NOT_ACTIVE_STAGE", error: "stageNotComplete" }],
    [
      "two ACTIVE stages",
      { stages: [stageRow(), nextStageRow({ status: "ACTIVE" })] },
      "stage-0",
      409,
      { code: "STAGE_AMBIGUOUS_ACTIVE_STAGE", error: "stageNotComplete" },
    ],
    [
      "every stage COMPLETED",
      { stages: [stageRow({ status: "COMPLETED" }), nextStageRow({ status: "COMPLETED" })] },
      "stage-0",
      409,
      { code: "STAGE_ALL_STAGES_COMPLETED", error: "stageNotComplete" },
    ],
    [
      "no transition rule",
      { stages: [stageRow({ transitionRule: null }), nextStageRow()] },
      "stage-0",
      409,
      { code: "STAGE_NO_TRANSITION_RULE", error: "noTransitionRule" },
    ],
    ["terminal stage with a rule", { stages: [stageRow()] }, "stage-0", 409, { code: "STAGE_NO_NEXT_STAGE", error: "noTransitionRule" }],
  ] as const)("%s → %s", async (_label, opts, stageId, status, body) => {
    setup(opts as Parameters<typeof setup>[0]);
    const res = await close({ previewHash: "x" }, stageId);
    expect(res).toEqual({ status, body });
    expect(rankStage).not.toHaveBeenCalled();
    noTransaction();
  });

  test("stage not finished → 409 STAGE_NOT_COMPLETE (after the context is loaded, before ranking)", async () => {
    isComplete.mockResolvedValue(false);
    const res = await close({ previewHash: "x" });
    expect(res).toEqual({ status: 409, body: { code: "STAGE_NOT_COMPLETE", error: "stageNotComplete" } });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stageSlot.findMany {"orderBy":{"seed":"asc"},"where":{"stageId":"stage-0"}}",
        "db.stageGroup.findMany {"orderBy":{"index":"asc"},"where":{"stageId":"stage-0"}}",
        "getStageEngine(SWISS)",
        "engine(SWISS).isComplete",
      ]
    `);
  });

  test("the stage guards answer before the body is read: a malformed body on an unfinished stage is a 409", async () => {
    isComplete.mockResolvedValue(false);
    const res = await close(new SyntaxError("bad json"));
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: "STAGE_NOT_COMPLETE", error: "stageNotComplete" });
  });

  test("body with an unknown key (strict schema) → 400 validationFailed with issues, before ranking", async () => {
    const res = await close({ previewHash: "x", extra: true });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(rankStage).not.toHaveBeenCalled();
  });

  test("a StageError out of the engine's ranking → onError 409 with the mapped key", async () => {
    rankStage.mockRejectedValue(new StageError("EMPTY_ROSTER", "no entrants"));
    const res = await close({ previewHash: "x" });
    expect(res).toEqual({ status: 409, body: { code: "STAGE_EMPTY_ROSTER", error: "stageEmptyRoster" } });
    noTransaction();
  });

  test("stale hash → 409 STAGE_STALE_PREVIEW; it wins over an unimplemented rule", async () => {
    setup({ stages: [stageRow({ transitionRule: { kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } }), nextStageRow()] });
    const res = await close({ previewHash: "stale" });
    expect(res).toEqual({ status: 409, body: { code: "STAGE_STALE_PREVIEW", error: "stalePreview" } });
    // The basis round count is read before the hash check.
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stageSlot.findMany {"orderBy":{"seed":"asc"},"where":{"stageId":"stage-0"}}",
        "db.stageGroup.findMany {"orderBy":{"index":"asc"},"where":{"stageId":"stage-0"}}",
        "getStageEngine(SWISS)",
        "engine(SWISS).isComplete",
        "getStageEngine(SWISS)",
        "engine(SWISS).rankStage",
        "db.round.count {"where":{"stageId":"stage-0","status":{"in":["COMPLETED","PAIRED","IN_PROGRESS"]},"tournamentId":"t1"}}",
      ]
    `);
  });

  test('NOT_IMPLEMENTED → 409 with details', async () => {
    const rule = { kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" };
    setup({ stages: [stageRow({ transitionRule: rule }), nextStageRow()] });
    const res = await close({ previewHash: hashFor(cleanRanking(), rule) });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_NOT_IMPLEMENTED", error: "notImplementedTransition" });
    expect(res.body.details).toBeDefined();
    noTransaction();
  });

  test("any other StageError of computeQualifiers → 409 STAGE_<code> with its key and NO details", async () => {
    computeQualifiersOverride.mockImplementation(() => {
      throw new StageError("GROUPS_REQUIRED", "ungrouped", { details: { x: 1 } });
    });
    const res = await close({ previewHash: hashFor(cleanRanking()) });
    expect(res).toEqual({ status: 409, body: { code: "STAGE_GROUPS_REQUIRED", error: "groupsRequired" } });
  });

  test("a plain Error out of computeQualifiers → 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    computeQualifiersOverride.mockImplementation(() => {
      throw new Error("boom");
    });
    const res = await close({ previewHash: hashFor(cleanRanking()) });
    expect(res).toEqual({ status: 500, body: { error: "internalServerError" } });
  });

  describe.each(["ARBITER_MUST_RESOLVE", "MULTIPLE_PLAYOFFS_REQUIRED", "TEAM_PLAYOFF_UNSUPPORTED"] as const)(
    "the arbiter-must-decide trio: %s",
    (code) => {
      const details = { expectedQualifierCount: 4, tiedEntrantIds: ["p4", "p5"], previewHash: "h" };
      const key = {
        ARBITER_MUST_RESOLVE: "arbiterMustResolve",
        MULTIPLE_PLAYOFFS_REQUIRED: "multiplePlayoffsRequired",
        TEAM_PLAYOFF_UNSUPPORTED: "teamPlayoffNotSupported",
      }[code];
      beforeEach(() => {
        computeQualifiersOverride.mockImplementation(() => {
          throw new StageError(code, "undecidable", { details });
        });
      });

      test("no list → 409 with code, key and details", async () => {
        const res = await close({ previewHash: hashFor(cleanRanking()) });
        expect(res).toEqual({ status: 409, body: { code: `STAGE_${code}`, error: key, details } });
        noTransaction();
      });

      test("MARKED PIN: an INVALID list answers the same 409, not 400 invalidOverrides", async () => {
        const res = await close({ previewHash: hashFor(cleanRanking()), confirmedQualifierIds: ["p1", "p2"] });
        expect(res).toEqual({ status: 409, body: { code: `STAGE_${code}`, error: key, details } });
      });

      test("the expected count comes from details.expectedQualifierCount, not rule.k", async () => {
        computeQualifiersOverride.mockImplementation(() => {
          throw new StageError(code, "undecidable", { details: { ...details, expectedQualifierCount: 3 } });
        });
        const res = await close({ previewHash: hashFor(cleanRanking()), confirmedQualifierIds: ["p1", "p2", "p5"] });
        expect(res.status).toBe(200);
        expect(res.body.qualifierIds).toEqual(["p1", "p2", "p5"]);
      });

      test("without expectedQualifierCount the count falls back to rule.k", async () => {
        computeQualifiersOverride.mockImplementation(() => {
          throw new StageError(code, "undecidable", { details: { tiedEntrantIds: ["p4", "p5"] } });
        });
        const res = await close({
          previewHash: hashFor(cleanRanking()),
          confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
        });
        expect(res.status).toBe(200);
      });

      test("a valid list with bad manualSeedOverrides → 400 invalidOverrides (seed check runs after the cut)", async () => {
        const res = await close({
          previewHash: hashFor(cleanRanking()),
          confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
          manualSeedOverrides: [{ entrantId: "p1", seed: 1 }],
        });
        expect(res).toEqual({ status: 400, body: { code: "STAGE_INVALID_OVERRIDES", error: "invalidOverrides" } });
      });

      test("no list + bad manualSeedOverrides → the cut's 409 wins", async () => {
        const res = await close({
          previewHash: hashFor(cleanRanking()),
          manualSeedOverrides: [{ entrantId: "p1", seed: 1 }],
        });
        expect(res.status).toBe(409);
      });
    },
  );

  test("decided cut + list with duplicate ids → 400 invalidOverrides", async () => {
    const res = await close({
      previewHash: hashFor(cleanRanking()),
      confirmedQualifierIds: ["p1", "p2", "p3", "p3"],
    });
    expect(res).toEqual({ status: 400, body: { code: "STAGE_INVALID_OVERRIDES", error: "invalidOverrides" } });
  });

  test("decided TOP_K_PER_GROUP cut + a list that ignores the groups → 400 naming the groups, with details", async () => {
    rankStage.mockResolvedValue(groupedRanking());
    setup({ stages: [stageRow({ transitionRule: PER_GROUP_2 }), nextStageRow()] });
    const res = await close({
      previewHash: hashFor(groupedRanking(), PER_GROUP_2),
      confirmedQualifierIds: ["a1", "a2", "a3", "a4"],
    });
    expect(res).toEqual({
      status: 400,
      body: {
        code: "STAGE_INVALID_OVERRIDES",
        error: 'invalidOverrideGroupQuota {"groups":"A, B"}',
        details: {
          invalidOverrides: [
            { groupIndex: 0, groupLabel: "A", selected: 4, expected: 2 },
            { groupIndex: 1, groupLabel: "B", selected: 0, expected: 2 },
          ],
        },
      },
    });
    noTransaction();
  });

  test("PLAYOFF cut + a full list that ignores the groups → the same 400 (per-group gate on the playoff-skip branch)", async () => {
    rankStage.mockResolvedValue(groupedRanking());
    const rule = { ...PER_GROUP_2, tieAtCut: "PLAYOFF" };
    setup({ stages: [stageRow({ transitionRule: rule }), nextStageRow()] });
    computeQualifiersOverride.mockImplementation(() => ({
      qualified: [],
      nextStageSeeding: [],
      tiesAtCut: [],
      k: 3,
      playoff: {
        tiedEntrantIds: ["a2", "a3"],
        disputedSeats: 1,
        definiteQualifierIds: ["a1", "b1", "b2"],
        expectedQualifierCount: 4,
        pairingSystem: "KNOCKOUT",
      },
    }));
    const res = await close({
      previewHash: hashFor(groupedRanking(), rule),
      confirmedQualifierIds: ["a1", "a2", "a3", "a4"],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalidOverrideGroupQuota {"groups":"A, B"}');
  });

  test("PLAYOFF cut + an invalid list → 400 invalidOverrides", async () => {
    rankStage.mockResolvedValue(tiedRanking());
    const rule = { ...TOP_K_4, tieAtCut: "PLAYOFF" };
    setup({ stages: [stageRow({ transitionRule: rule }), nextStageRow()] });
    const res = await close({ previewHash: hashFor(tiedRanking(), rule), confirmedQualifierIds: ["p1", "x"] });
    expect(res).toEqual({ status: 400, body: { code: "STAGE_INVALID_OVERRIDES", error: "invalidOverrides" } });
  });
});

describe("the ranking step — call-identical in close and qualifiers", () => {
  test("qualifiers: full call sequence (read guard, no transaction, no round count)", async () => {
    const res = await qualifiers();
    expect(res.status).toBe(200);
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stageSlot.findMany {"orderBy":{"seed":"asc"},"where":{"stageId":"stage-0"}}",
        "db.stageGroup.findMany {"orderBy":{"index":"asc"},"where":{"stageId":"stage-0"}}",
        "getStageEngine(SWISS)",
        "engine(SWISS).isComplete",
        "getStageEngine(SWISS)",
        "engine(SWISS).rankStage",
      ]
    `);
  });

  test("close and qualifiers make the same calls up to and including rankStage", async () => {
    await qualifiers();
    const q = [...recorder.log];
    setup();
    await close({ previewHash: hashFor(cleanRanking()) });
    const c = [...recorder.log];
    const upToRank = (log: string[]) => log.slice(0, log.indexOf(log.find((l) => l.endsWith(".rankStage"))!) + 1);
    expect(upToRank(c)).toEqual(upToRank(q));
    expect(upToRank(q).length).toBeGreaterThan(0);
  });

  test.each(["close", "qualifiers"] as const)(
    "%s ranks once, through the stage's own system, with the very ctx isComplete saw",
    async (which) => {
      setup({ stages: [stageRow({ pairingSystem: "ROUND_ROBIN" }), nextStageRow()] });
      if (which === "close") await close({ previewHash: hashFor(cleanRanking()) });
      else await qualifiers();
      expect(rankStage).toHaveBeenCalledTimes(1);
      expect(isComplete).toHaveBeenCalledTimes(1);
      const ctx = rankStage.mock.calls[0][0] as Record<string, unknown>;
      expect(ctx).toBe(isComplete.mock.calls[0][0]);
      expect(Object.keys(ctx).sort()).toEqual(["db", "groups", "slots", "stage", "tournament"]);
      expect(ctx.db).toBe(recorder.db);
      expect(ctx.tournament).toBe(tournament);
      expect(ctx.stage).toBe(stages[0]);
      expect(ctx.slots).toEqual([]);
      expect(ctx.groups).toEqual([]);
      expect(recorder.log.filter((l) => l.startsWith("getStageEngine"))).toEqual([
        "getStageEngine(ROUND_ROBIN)",
        "getStageEngine(ROUND_ROBIN)",
      ]);
    },
  );
});

describe("POST close — statement order of the transaction", () => {
  test("plain transition", async () => {
    const res = await close({ previewHash: hashFor(cleanRanking()) });
    expect(res.status).toBe(200);
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stageSlot.findMany {"orderBy":{"seed":"asc"},"where":{"stageId":"stage-0"}}",
        "db.stageGroup.findMany {"orderBy":{"index":"asc"},"where":{"stageId":"stage-0"}}",
        "getStageEngine(SWISS)",
        "engine(SWISS).isComplete",
        "getStageEngine(SWISS)",
        "engine(SWISS).rankStage",
        "db.round.count {"where":{"stageId":"stage-0","status":{"in":["COMPLETED","PAIRED","IN_PROGRESS"]},"tournamentId":"t1"}}",
        "db.$transaction:begin",
        "tx.stage.findUnique {"select":["status"],"where":{"id":"stage-0"}}",
        "tx.round.count {"where":{"stageId":"stage-0","status":{"in":["COMPLETED","PAIRED","IN_PROGRESS"]},"tournamentId":"t1"}}",
        "tx.stageSlot.count {"where":{"stageId":"stage-1"}}",
        "tx.stageSlot.createMany {"data":[{"entryRank":1,"playerId":"p1","seed":1,"stageId":"stage-1"},{"entryRank":2,"playerId":"p2","seed":2,"stageId":"stage-1"},{"entryRank":3,"playerId":"p3","seed":3,"stageId":"stage-1"},{"entryRank":4,"playerId":"p4","seed":4,"stageId":"stage-1"}]}",
        "tx.stage.update {"data":{"status":"COMPLETED"},"where":{"id":"stage-0"}}",
        "logAudit STAGE_CLOSED (tx)",
        "db.$transaction:commit",
      ]
    `);
  });

  test("PLAYOFF: the Stichkampf is inserted inside the same transaction", async () => {
    rankStage.mockResolvedValue(tiedRanking());
    const rule = { ...TOP_K_4, tieAtCut: "PLAYOFF" };
    setup({ stages: [stageRow({ transitionRule: rule }), nextStageRow()] });
    const res = await close({ previewHash: hashFor(tiedRanking(), rule) });
    expect(res.status).toBe(200);
    expect(res.body.playoffInserted).toBe(true);
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.tournament.findUnique {"where":{"id":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}",
        "db.stageSlot.findMany {"orderBy":{"seed":"asc"},"where":{"stageId":"stage-0"}}",
        "db.stageGroup.findMany {"orderBy":{"index":"asc"},"where":{"stageId":"stage-0"}}",
        "getStageEngine(SWISS)",
        "engine(SWISS).isComplete",
        "getStageEngine(SWISS)",
        "engine(SWISS).rankStage",
        "db.round.count {"where":{"stageId":"stage-0","status":{"in":["COMPLETED","PAIRED","IN_PROGRESS"]},"tournamentId":"t1"}}",
        "db.$transaction:begin",
        "tx.stage.findUnique {"select":["status"],"where":{"id":"stage-0"}}",
        "tx.round.count {"where":{"stageId":"stage-0","status":{"in":["COMPLETED","PAIRED","IN_PROGRESS"]},"tournamentId":"t1"}}",
        "tx.stage.findFirst {"select":["id","index"],"where":{"isPlayoff":true,"parentStageId":"stage-0","tournamentId":"t1"}}",
        "tx.stage.findMany {"orderBy":{"index":"asc"},"select":["id","index"],"where":{"index":{"gt":0},"tournamentId":"t1"}}",
        "tx.stage.update {"data":{"index":-2},"where":{"id":"stage-1"}}",
        "tx.stage.update {"data":{"index":2},"where":{"id":"stage-1"}}",
        "tx.stage.create {"data":{"config":{"bracketFormat":"SINGLE_ELIMINATION","pairingSystem":"KNOCKOUT"},"index":1,"isPlayoff":true,"name":"Stichkampf","pairingSystem":"KNOCKOUT","parentStageId":"stage-0","rounds":0,"status":"PENDING","tournamentId":"t1","transitionRule":{"k":1,"kind":"TOP_K","seeding":"PRESERVE_RANK","tieAtCut":"TIEBREAK"}}}",
        "tx.stageSlot.createMany {"data":[{"entryRank":4,"playerId":"p4","seed":1,"stageId":"playoff-1"},{"entryRank":4,"playerId":"p5","seed":2,"stageId":"playoff-1"}]}",
        "tx.stageSlot.count {"where":{"stageId":"stage-1"}}",
        "tx.stageSlot.createMany {"data":[{"entryRank":1,"playerId":"p1","seed":1,"stageId":"stage-1"},{"entryRank":2,"playerId":"p2","seed":2,"stageId":"stage-1"},{"entryRank":3,"playerId":"p3","seed":3,"stageId":"stage-1"}]}",
        "tx.stage.update {"data":{"status":"COMPLETED"},"where":{"id":"stage-0"}}",
        "logAudit STAGE_CLOSED (tx)",
        "db.$transaction:commit",
      ]
    `);
  });

  test("in-transaction re-check failure rolls back before any write", async () => {
    recorder.on("tx.round.count", () => 4);
    const res = await close({ previewHash: hashFor(cleanRanking()) });
    expect(res).toEqual({ status: 409, body: { code: "STAGE_STATE_CHANGED", error: "stageStateChanged" } });
    expect(recorder.log.slice(recorder.log.indexOf("db.$transaction:begin"))).toMatchInlineSnapshot(`
      [
        "db.$transaction:begin",
        "tx.stage.findUnique {"select":["status"],"where":{"id":"stage-0"}}",
        "tx.round.count {"where":{"stageId":"stage-0","status":{"in":["COMPLETED","PAIRED","IN_PROGRESS"]},"tournamentId":"t1"}}",
        "db.$transaction:rollback",
      ]
    `);
  });
});

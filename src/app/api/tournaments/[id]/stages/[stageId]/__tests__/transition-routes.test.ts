import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Stage-transition routes (Phase 4 of docs/plans/multi-stage-pipeline.md):
 * GET  /api/tournaments/[id]/stages/[stageId]/qualifiers
 * POST /api/tournaments/[id]/stages/[stageId]/close
 * POST /api/tournaments/[id]/stages/[stageId]/reopen
 *
 * The stage ENGINE is mocked (its own suites cover ranking); what is pinned here
 * is the route contract: guards and their status codes, the preview payload, the
 * staleness check, override re-validation, the writes a close performs (and the
 * ones it must NOT perform — the next stage stays PENDING) and the audit trail.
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
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn((id: string) => ({ kind: "USER", userId: id })),
}));

const isComplete = vi.fn();
const rankStage = vi.fn();
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: vi.fn(() => ({
    system: "SWISS",
    generateNextRound: vi.fn(),
    isComplete: (...a: unknown[]) => isComplete(...a),
    rankStage: (...a: unknown[]) => rankStage(...a),
  })),
}));

const tournamentFindUnique = vi.fn();
const stageFindMany = vi.fn();
const stageFindUnique = vi.fn();
const stageFindFirst = vi.fn();
const stageUpdate = vi.fn();
const stageCreate = vi.fn();
const stageDelete = vi.fn();
const stageSlotFindMany = vi.fn();
const stageSlotCount = vi.fn();
const stageSlotCreateMany = vi.fn();
const stageSlotDeleteMany = vi.fn();
const roundCount = vi.fn();
const stageGroupFindMany = vi.fn();
const transaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      findUnique: (...a: unknown[]) => stageFindUnique(...a),
      findFirst: (...a: unknown[]) => stageFindFirst(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
      create: (...a: unknown[]) => stageCreate(...a),
      delete: (...a: unknown[]) => stageDelete(...a),
    },
    stageSlot: {
      findMany: (...a: unknown[]) => stageSlotFindMany(...a),
      count: (...a: unknown[]) => stageSlotCount(...a),
      createMany: (...a: unknown[]) => stageSlotCreateMany(...a),
      deleteMany: (...a: unknown[]) => stageSlotDeleteMany(...a),
    },
    stageGroup: { findMany: (...a: unknown[]) => stageGroupFindMany(...a) },
    round: { count: (...a: unknown[]) => roundCount(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { logAudit } from "@/lib/audit";
import { getTranslations } from "next-intl/server";
import { bundleTranslator } from "@/test/bundle-translator";
import deBundle from "../../../../../../../../messages/de.json";
import enBundle from "../../../../../../../../messages/en.json";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { computePreviewHash } from "@/lib/stages/transition";
import type { StageRanking } from "@/lib/stages/types";

const TOP_K_4 = {
  kind: "TOP_K" as const,
  k: 4,
  seeding: "PRESERVE_RANK" as const,
  tieAtCut: "TIEBREAK" as const,
};

const tournament = {
  id: "t1",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 3,
};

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

function koStageRow(overrides: Record<string, unknown> = {}) {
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

/** 8 entrants, strictly decreasing score — a clean cut at k = 4. */
function cleanRanking(): StageRanking {
  return Array.from({ length: 8 }, (_, i) => ({
    playerId: `p${i + 1}`,
    rank: i + 1,
    score: 8 - i,
    tiebreaks: [{ type: "BUCHHOLZ" as const, value: 50 - i }],
  }));
}

function hashFor(
  ranking: StageRanking,
  rule: { kind: string; k?: number; seeding: string; tieAtCut: string } = TOP_K_4,
) {
  return computePreviewHash({
    stageId: "stage-0",
    nextStageId: "stage-1",
    rule: rule as typeof TOP_K_4,
    ranking,
  });
}

type RouteResult = Promise<{ body: Record<string, unknown>; status: number }>;

function callQualifiers(stageId = "stage-0"): RouteResult {
  return import("../qualifiers/route").then(({ GET }) =>
    GET(new Request("http://x"), {
      params: Promise.resolve({ id: "t1", stageId }),
    }) as unknown as RouteResult,
  );
}

function callClose(body: unknown, stageId = "stage-0", headers: Record<string, string> = {}): RouteResult {
  return import("../close/route").then(({ POST }) =>
    POST(
      new Request("http://x", { method: "POST", body: JSON.stringify(body), headers }),
      { params: Promise.resolve({ id: "t1", stageId }) },
    ) as unknown as RouteResult,
  );
}

function callReopen(stageId = "stage-0"): RouteResult {
  return import("../reopen/route").then(({ POST }) =>
    POST(new Request("http://x", { method: "POST" }), {
      params: Promise.resolve({ id: "t1", stageId }),
    }) as unknown as RouteResult,
  );
}

/** `meta` of the (single) audit event a route wrote. */
function auditMeta(): Record<string, unknown> {
  const args = vi.mocked(logAudit).mock.calls[0][0] as {
    meta?: Record<string, unknown>;
  };
  return args.meta ?? {};
}

/**
 * The transaction client. `txStageFindUnique` / `txRoundCount` default to the
 * non-transactional spies so "nothing changed between the guard and the write" is
 * the norm; the interleaving specs override just those two to simulate another
 * request committing in between.
 */
let txStageFindUnique: ReturnType<typeof vi.fn>;
let txRoundCount: ReturnType<typeof vi.fn>;

function txClient() {
  return {
    stage: {
      update: stageUpdate,
      findUnique: txStageFindUnique,
      findFirst: stageFindFirst,
      findMany: stageFindMany,
      create: stageCreate,
      delete: stageDelete,
    },
    stageSlot: {
      count: stageSlotCount,
      findMany: stageSlotFindMany,
      createMany: stageSlotCreateMany,
      deleteMany: stageSlotDeleteMany,
    },
    round: { count: txRoundCount },
    tournamentAuditEvent: { create: vi.fn() },
  };
}

/** A Prisma unique-constraint failure, as thrown by a concurrent slot seed. */
class FakeUniqueViolation extends Error {
  code = "P2002";
  constructor() {
    super("Unique constraint failed on the fields: (`stageId`,`seed`)");
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({
    session: { user: { id: "u1" } },
    tournament: { id: "t1", createdById: "u1" },
    access: "OWNER",
  } as never);
  tournamentFindUnique.mockResolvedValue(tournament);
  stageFindMany.mockResolvedValue([stageRow(), koStageRow()]);
  stageSlotFindMany.mockResolvedValue([]);
  stageGroupFindMany.mockResolvedValue([]);
  stageSlotCount.mockResolvedValue(0);
  stageSlotCreateMany.mockResolvedValue({ count: 0 });
  stageSlotDeleteMany.mockResolvedValue({ count: 4 });
  stageFindFirst.mockResolvedValue(null);
  stageCreate.mockResolvedValue({ id: "playoff-1", index: 1 });
  stageDelete.mockResolvedValue({});
  roundCount.mockResolvedValue(0);
  stageFindUnique.mockImplementation(async (args: unknown) => {
    const id = (args as { where: { id: string } }).where.id;
    const rows = (await stageFindMany()) as Array<{ id: string; status: string }>;
    return rows.find((s) => s.id === id) ?? null;
  });
  txStageFindUnique = vi.fn((...a: unknown[]) => stageFindUnique(...a));
  txRoundCount = vi.fn((...a: unknown[]) => roundCount(...a));
  isComplete.mockResolvedValue(true);
  rankStage.mockResolvedValue(cleanRanking());
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(txClient()),
  );
});

describe("GET qualifiers", () => {
  test("returns the preview, the seeding and a hash", async () => {
    const res = await callQualifiers();
    expect(res.status).toBe(200);
    expect(res.body.qualified).toHaveLength(4);
    expect((res.body.qualified as { entrantId: string }[]).map((q) => q.entrantId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
    expect(res.body.eliminated).toHaveLength(4);
    expect(res.body.nextStageSeeding).toEqual([
      { seed: 1, entryRank: 1, playerId: "p1" },
      { seed: 2, entryRank: 2, playerId: "p2" },
      { seed: 3, entryRank: 3, playerId: "p3" },
      { seed: 4, entryRank: 4, playerId: "p4" },
    ]);
    expect(res.body.previewHash).toBe(hashFor(cleanRanking()));
    expect(res.body.ranking).toHaveLength(8);
    expect(res.body.nextStage).toMatchObject({ id: "stage-1", pairingSystem: "KNOCKOUT" });
  });

  test("persists nothing", async () => {
    await callQualifiers();
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
    expect(stageUpdate).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  test("uses the READ guard, so a foreign arbiter may preview", async () => {
    await callQualifiers();
    expect(requireTournamentReadAccess).toHaveBeenCalledWith("t1");
    expect(requireTournamentAccess).not.toHaveBeenCalled();
  });

  test("404 for a stage of another tournament", async () => {
    const res = await callQualifiers("not-mine");
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "STAGE_NOT_FOUND" });
  });

  test("409 when the addressed stage is not the one being played", async () => {
    const res = await callQualifiers("stage-1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_NOT_ACTIVE_STAGE" });
  });

  test("409 when the stage has no transition rule", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ transitionRule: null }),
      koStageRow(),
    ]);
    const res = await callQualifiers();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_NO_TRANSITION_RULE" });
  });

  test("409 when the stage still has rounds to play", async () => {
    isComplete.mockResolvedValue(false);
    const res = await callQualifiers();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_NOT_COMPLETE" });
  });

  test("409 ARBITER_MUST_RESOLVE carries the tied entrants and the hash", async () => {
    const ranking = cleanRanking();
    // Undecidable = SHARED RANK: equal score and equal tiebreak values is
    // exactly when calculateStandings assigns the same rank, and rank is what
    // computeQualifiers keys on (a KO ranking has neither score nor tiebreaks).
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    rankStage.mockResolvedValue(ranking);

    const res = await callQualifiers();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_ARBITER_MUST_RESOLVE",
      error: "arbiterMustResolve",
    });
    expect(res.body.details).toMatchObject({
      tiedEntrantIds: ["p4", "p5"],
      previewHash: hashFor(ranking),
    });
    expect(res.body.ranking).toHaveLength(8);
    // Phase 9: the 409 carries the same context block the 200 does, because the
    // transition dialog has to render the policy badge and the stage names of a
    // cut it is being asked to resolve by hand — and there is no second endpoint
    // to ask (a re-fetch could return a ranking that has moved).
    expect(res.body.stage).toMatchObject({ id: "stage-0" });
    expect(res.body.nextStage).toMatchObject({ id: "stage-1", pairingSystem: "KNOCKOUT" });
    expect(res.body.rule).toMatchObject({ kind: "TOP_K", tieAtCut: "TIEBREAK" });
  });

  test("409 TEAM_PLAYOFF_UNSUPPORTED carries the same override material", async () => {
    // Three tied TEAMS under tieAtCut PLAYOFF: not a single Stichkampf, so the
    // arbiter must decide by hand — which means this 409 needs the ranking and
    // the hash exactly like ARBITER_MUST_RESOLVE.
    stageFindMany.mockResolvedValue([
      stageRow({
        pairingSystem: "SWISS_TEAM",
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "PLAYOFF" },
      }),
      koStageRow({ pairingSystem: "KNOCKOUT_TEAM" }),
    ]);
    const ranking = cleanRanking().map((entry, i) => ({
      teamId: `t${i + 1}`,
      rank: entry.rank,
      score: entry.score,
      tiebreaks: entry.tiebreaks,
    }));
    // Ranks 3..5 share a rank → three teams straddle the k=4 boundary.
    for (const i of [3, 4]) {
      ranking[i] = {
        ...ranking[i],
        rank: ranking[2].rank,
        score: ranking[2].score,
        tiebreaks: ranking[2].tiebreaks,
      };
    }
    rankStage.mockResolvedValue(ranking);

    const res = await callQualifiers();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_TEAM_PLAYOFF_UNSUPPORTED",
      error: "teamPlayoffNotSupported",
    });
    expect(res.body.details).toMatchObject({ expectedQualifierCount: 4 });
    expect((res.body.details as { previewHash?: unknown }).previewHash).toBeTypeOf("string");
    expect(res.body.ranking).toHaveLength(8);
    expect(res.body.rule).toMatchObject({ tieAtCut: "PLAYOFF" });
  });

  test('409 NOT_IMPLEMENTED for kind "ALL", never a silent TOP_K fallback', async () => {
    stageFindMany.mockResolvedValue([
      stageRow({
        transitionRule: { kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      }),
      koStageRow(),
    ]);
    const res = await callQualifiers();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_NOT_IMPLEMENTED",
      error: "notImplementedTransition",
    });
  });

  // Phase 6: the PLAYOFF policy answers 200 with a `playoff` plan the dialog
  // renders ("Stichkampf erstellen"), NOT an error — that is the whole point of
  // configuring it instead of TIEBREAK.
  test("a PLAYOFF policy previews the Stichkampf instead of refusing the cut", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ transitionRule: { ...TOP_K_4, tieAtCut: "PLAYOFF" } }),
      koStageRow(),
    ]);
    const ranking = cleanRanking();
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    rankStage.mockResolvedValue(ranking);

    const res = await callQualifiers();
    expect(res.status).toBe(200);
    expect(res.body.playoff).toMatchObject({
      tiedEntrantIds: ["p4", "p5"],
      disputedSeats: 1,
      definiteQualifierIds: ["p1", "p2", "p3"],
      expectedQualifierCount: 4,
      pairingSystem: "KNOCKOUT",
    });
    // Only the definite qualifiers are seeded now; the playoff appends its winner.
    expect(res.body.nextStageSeeding).toHaveLength(3);
  });

  // ALL_ADVANCE widens the roster instead — the KO generator pads to the next
  // power of two and hands the byes to the top seeds.
  test("an ALL_ADVANCE policy advances the whole tied block", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ transitionRule: { ...TOP_K_4, tieAtCut: "ALL_ADVANCE" } }),
      koStageRow(),
    ]);
    const ranking = cleanRanking();
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    rankStage.mockResolvedValue(ranking);

    const res = await callQualifiers();
    expect(res.status).toBe(200);
    expect(res.body.playoff).toBeUndefined();
    expect(res.body.k).toBe(5);
    const qualified = res.body.qualified as Array<{ entrantId: string }>;
    expect(qualified.map((q) => q.entrantId)).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
    ]);
  });

  test("a tie decided by a tiebreak is reported, not refused", async () => {
    const ranking = cleanRanking();
    ranking[4] = { ...ranking[4], score: ranking[3].score };
    rankStage.mockResolvedValue(ranking);

    const res = await callQualifiers();
    expect(res.status).toBe(200);
    expect(res.body.tiesAtCut).toEqual([
      {
        score: ranking[3].score,
        entrantIds: ["p4", "p5"],
        qualifiedEntrantIds: ["p4"],
        eliminatedEntrantIds: ["p5"],
        decidedBy: "BUCHHOLZ",
      },
    ]);
  });

  test("auth failure is passed through untouched", async () => {
    vi.mocked(requireTournamentReadAccess).mockResolvedValue({
      error: { body: { error: "forbidden" }, status: 403 },
    } as never);
    const res = await callQualifiers();
    expect(res.status).toBe(403);
  });
});

describe("POST close", () => {
  test("materializes the next stage's roster and completes this stage", async () => {
    const res = await callClose({ previewHash: hashFor(cleanRanking()) });

    expect(res.status).toBe(200);
    expect(stageSlotCreateMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-1", seed: 1, entryRank: 1, playerId: "p1" },
        { stageId: "stage-1", seed: 2, entryRank: 2, playerId: "p2" },
        { stageId: "stage-1", seed: 3, entryRank: 3, playerId: "p3" },
        { stageId: "stage-1", seed: 4, entryRank: 4, playerId: "p4" },
      ],
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
    expect(res.body).toMatchObject({
      ok: true,
      qualifierIds: ["p1", "p2", "p3", "p4"],
      slotsCreated: 4,
      alreadyApplied: false,
    });
  });

  test("leaves the next stage PENDING — it activates with its first round", async () => {
    const res = await callClose({ previewHash: hashFor(cleanRanking()) });
    const updatedStageIds = stageUpdate.mock.calls.map(
      (c) => (c[0] as { where: { id: string } }).where.id,
    );
    expect(updatedStageIds).toEqual(["stage-0"]);
    expect(res.body.nextStage).toMatchObject({ id: "stage-1", status: "PENDING" });
  });

  test("writes a STAGE_CLOSED audit event inside the same transaction", async () => {
    await callClose({ previewHash: hashFor(cleanRanking()) });
    expect(logAudit).toHaveBeenCalledTimes(1);
    const [rawArgs, tx] = vi.mocked(logAudit).mock.calls[0];
    const args = rawArgs as { tournamentId: string; type: string; entity: unknown; meta: Record<string, unknown> };
    expect(args).toMatchObject({
      tournamentId: "t1",
      type: "STAGE_CLOSED",
      entity: { type: "Stage", id: "stage-0" },
    });
    expect(args.meta).toMatchObject({
      nextStageId: "stage-1",
      qualifierIds: ["p1", "p2", "p3", "p4"],
      arbiterResolvedTie: false,
      manualSeedOverrides: null,
    });
    expect(tx).toBeDefined();
  });

  test("409 STALE_PREVIEW when the hash no longer matches the standings", async () => {
    const res = await callClose({ previewHash: "deadbeef" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_STALE_PREVIEW", error: "stalePreview" });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("400 when previewHash is missing entirely", async () => {
    const res = await callClose({});
    expect(res.status).toBe(400);
    expect(res.body.details).toBeDefined();
  });

  test("400 when confirmedQualifierIds has the wrong count", async () => {
    const res = await callClose({
      previewHash: hashFor(cleanRanking()),
      confirmedQualifierIds: ["p1", "p2"],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "STAGE_INVALID_OVERRIDES",
      error: "invalidOverrides",
    });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("400 when a confirmed id is not part of this stage's roster", async () => {
    const res = await callClose({
      previewHash: hashFor(cleanRanking()),
      confirmedQualifierIds: ["p1", "p2", "p3", "outsider"],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "STAGE_INVALID_OVERRIDES" });
  });

  test("an undecidable cut is refused without an override", async () => {
    const ranking = cleanRanking();
    // Undecidable = SHARED RANK: equal score and equal tiebreak values is
    // exactly when calculateStandings assigns the same rank, and rank is what
    // computeQualifiers keys on (a KO ranking has neither score nor tiebreaks).
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    rankStage.mockResolvedValue(ranking);

    const res = await callClose({ previewHash: hashFor(ranking) });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_ARBITER_MUST_RESOLVE" });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("an undecidable cut IS resolvable with confirmedQualifierIds, and that is audited", async () => {
    const ranking = cleanRanking();
    // Undecidable = SHARED RANK: equal score and equal tiebreak values is
    // exactly when calculateStandings assigns the same rank, and rank is what
    // computeQualifiers keys on (a KO ranking has neither score nor tiebreaks).
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    rankStage.mockResolvedValue(ranking);

    const res = await callClose({
      previewHash: hashFor(ranking),
      confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
    });

    expect(res.status).toBe(200);
    expect(res.body.qualifierIds).toEqual(["p1", "p2", "p3", "p5"]);
    expect(stageSlotCreateMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-1", seed: 1, entryRank: 1, playerId: "p1" },
        { stageId: "stage-1", seed: 2, entryRank: 2, playerId: "p2" },
        { stageId: "stage-1", seed: 3, entryRank: 3, playerId: "p3" },
        // entryRank keeps the stage rank (p5 SHARES rank 4 with p4 — that is what
        // made the cut undecidable), seed is the position in the new field.
        { stageId: "stage-1", seed: 4, entryRank: 4, playerId: "p5" },
      ],
    });
    expect(auditMeta()).toMatchObject({
      arbiterResolvedTie: true,
    });
  });

  test("a stale hash is rejected even on the undecidable-cut path", async () => {
    const ranking = cleanRanking();
    // Undecidable = SHARED RANK: equal score and equal tiebreak values is
    // exactly when calculateStandings assigns the same rank, and rank is what
    // computeQualifiers keys on (a KO ranking has neither score nor tiebreaks).
    ranking[4] = {
      ...ranking[4],
      rank: ranking[3].rank,
      score: ranking[3].score,
      tiebreaks: ranking[3].tiebreaks,
    };
    rankStage.mockResolvedValue(ranking);

    const res = await callClose({
      previewHash: "stale",
      confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_STALE_PREVIEW" });
  });

  test("manualSeedOverrides reorder the bracket entry, keeping entryRank", async () => {
    const res = await callClose({
      previewHash: hashFor(cleanRanking()),
      manualSeedOverrides: [
        { entrantId: "p1", seed: 4 },
        { entrantId: "p2", seed: 3 },
        { entrantId: "p3", seed: 2 },
        { entrantId: "p4", seed: 1 },
      ],
    });

    expect(res.status).toBe(200);
    expect(stageSlotCreateMany).toHaveBeenCalledWith({
      data: [
        { stageId: "stage-1", seed: 1, entryRank: 4, playerId: "p4" },
        { stageId: "stage-1", seed: 2, entryRank: 3, playerId: "p3" },
        { stageId: "stage-1", seed: 3, entryRank: 2, playerId: "p2" },
        { stageId: "stage-1", seed: 4, entryRank: 1, playerId: "p1" },
      ],
    });
    expect(auditMeta()).toMatchObject({
      manualSeedOverrides: [
        { entrantId: "p1", seed: 4 },
        { entrantId: "p2", seed: 3 },
        { entrantId: "p3", seed: 2 },
        { entrantId: "p4", seed: 1 },
      ],
    });
  });

  test("400 when manualSeedOverrides is not a full permutation", async () => {
    const res = await callClose({
      previewHash: hashFor(cleanRanking()),
      manualSeedOverrides: [{ entrantId: "p1", seed: 2 }],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "STAGE_INVALID_OVERRIDES" });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("400 when manualSeedOverrides duplicates a seed", async () => {
    const res = await callClose({
      previewHash: hashFor(cleanRanking()),
      manualSeedOverrides: [
        { entrantId: "p1", seed: 1 },
        { entrantId: "p2", seed: 1 },
        { entrantId: "p3", seed: 3 },
        { entrantId: "p4", seed: 4 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "STAGE_INVALID_OVERRIDES" });
  });

  test("idempotent: closing again when the roster already exists writes no slots", async () => {
    stageSlotCount.mockResolvedValue(4);
    const res = await callClose({ previewHash: hashFor(cleanRanking()) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ slotsCreated: 0, alreadyApplied: true });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("uses the MUTATION guard", async () => {
    await callClose({ previewHash: hashFor(cleanRanking()) });
    expect(requireTournamentAccess).toHaveBeenCalledWith("t1");
  });

  test("409 STAGE_NO_NEXT_STAGE for a terminal stage carrying an inert transitionRule", async () => {
    // `validatePipeline` deliberately allows a rule on the last stage (it is the
    // authoring draft state — see the B2 note in
    // docs/plans/multi-stage-pipeline.md §API surface). Runtime is guarded HERE:
    // a rule pointing nowhere is a broken pipeline, never something to guess at.
    stageFindMany.mockResolvedValue([stageRow()]); // single stage, rule set
    const res = await callClose({ previewHash: hashFor(cleanRanking()) });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_NO_NEXT_STAGE" });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
    expect(stageUpdate).not.toHaveBeenCalled();
  });

  test("a team close audits the seeded TEAM ids (seeding[].entrantId)", async () => {
    // Issue 5 fix round (docs/plans/entropy-refactoring-round-2.md): a seed of a
    // team stage carries only `teamId`; the audit names it by that id.
    stageFindMany.mockResolvedValue([
      stageRow({ pairingSystem: "SWISS_TEAM" }),
      koStageRow({ pairingSystem: "KNOCKOUT_TEAM" }),
    ]);
    const teams: StageRanking = Array.from({ length: 8 }, (_, i) => ({
      teamId: `t${i + 1}`,
      rank: i + 1,
      score: 16 - 2 * i,
      tiebreaks: [],
    }));
    rankStage.mockResolvedValue(teams);
    const res = await callClose({ previewHash: hashFor(teams) });
    expect(res.status).toBe(200);
    expect(auditMeta()).toMatchObject({
      qualifierIds: ["t1", "t2", "t3", "t4"],
      seeding: [
        { seed: 1, entryRank: 1, entrantId: "t1" },
        { seed: 2, entryRank: 2, entrantId: "t2" },
        { seed: 3, entryRank: 3, entrantId: "t3" },
        { seed: 4, entryRank: 4, entrantId: "t4" },
      ],
    });
  });
});

describe("stage transition routes — error contract (route helpers)", () => {
  test("close: a malformed JSON body → 400 invalidJson, not 500, nothing written", async () => {
    const { POST } = await import("../close/route");
    const res = (await POST(new Request("http://x", { method: "POST", body: "{not json" }), {
      params: Promise.resolve({ id: "t1", stageId: "stage-0" }),
    })) as unknown as Awaited<RouteResult>;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalidJson" });
    expect(transaction).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("close: an unexpected failure → 500 internalServerError with an admin alert", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rankStage.mockRejectedValue(new Error("engine down"));
    const res = await callClose({ previewHash: "x" });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/stages/[stageId]/close", status: 500 },
    });
  });

  test("a stage-level 409 never alerts", async () => {
    const res = await callClose({ previewHash: "deadbeef" });
    expect(res.status).toBe(409);
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});

describe("POST close — decisive re-checks run INSIDE the write transaction", () => {
  /**
   * Every guard (stage is the one being played, stage is complete, preview hash
   * matches) runs on reads taken before the transaction opens. Another request —
   * a result correction, a second arbiter clicking "close", a generated round —
   * can commit in that window, and the close would then write a roster derived
   * from a table that no longer exists. The re-checks below happen inside the
   * transaction, so the write either sees the state it validated or aborts.
   */

  test("409 STAGE_STATE_CHANGED when the stage's status moved before the write", async () => {
    // Someone else's close committed first: the stage is already COMPLETED.
    txStageFindUnique = vi.fn(async () => ({ status: "COMPLETED" }));

    const res = await callClose({ previewHash: hashFor(cleanRanking()) });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_STATE_CHANGED",
      error: "stageStateChanged",
    });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
    expect(stageUpdate).not.toHaveBeenCalled();
  });

  test("409 STAGE_STATE_CHANGED when the stage vanished before the write", async () => {
    txStageFindUnique = vi.fn(async () => null);
    const res = await callClose({ previewHash: hashFor(cleanRanking()) });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_STATE_CHANGED" });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("409 STAGE_STATE_CHANGED when a new round appeared in the stage before the write", async () => {
    // Basis (outside the tx): 3 played rounds. Inside the tx: 4.
    roundCount.mockResolvedValue(3);
    txRoundCount = vi.fn(async () => 4);

    const res = await callClose({ previewHash: hashFor(cleanRanking()) });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_STATE_CHANGED" });
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("an unchanged stage closes normally (the re-check is not a blanket refusal)", async () => {
    roundCount.mockResolvedValue(3);
    const res = await callClose({ previewHash: hashFor(cleanRanking()) });
    expect(res.status).toBe(200);
    expect(stageSlotCreateMany).toHaveBeenCalled();
  });

  test("409 transitionConflict when a concurrent close already seeded the slots", async () => {
    // Both requests passed the "no slots yet" check; the loser's createMany hits
    // `@@unique([stageId, seed])`. That is a conflict, not a 500.
    stageSlotCreateMany.mockRejectedValue(new FakeUniqueViolation());

    const res = await callClose({ previewHash: hashFor(cleanRanking()) });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_TRANSITION_CONFLICT",
      error: "transitionConflict",
    });
  });
});

describe("POST reopen", () => {
  const closedPipeline = () => {
    stageFindMany.mockResolvedValue([
      stageRow({ status: "COMPLETED" }),
      koStageRow({ status: "PENDING" }),
    ]);
  };

  test("drops the next stage's roster and hands the stage back", async () => {
    closedPipeline();
    const res = await callReopen();

    expect(res.status).toBe(200);
    expect(stageSlotDeleteMany).toHaveBeenCalledWith({ where: { stageId: "stage-1" } });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "ACTIVE" },
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-1" },
      data: { status: "PENDING" },
    });
    expect(res.body).toMatchObject({ ok: true, slotsRemoved: 4 });
  });

  test("audits the undo", async () => {
    closedPipeline();
    await callReopen();
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      type: "STAGE_REOPENED",
      entity: { type: "Stage", id: "stage-0" },
    });
  });

  test("409 once the next stage has a round", async () => {
    closedPipeline();
    roundCount.mockResolvedValue(1);
    const res = await callReopen();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_REOPEN_BLOCKED", error: "reopenBlocked" });
    expect(stageSlotDeleteMany).not.toHaveBeenCalled();
  });

  test("409 while the stage is still being played (nothing to undo)", async () => {
    const res = await callReopen();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_REOPEN_BLOCKED" });
  });

  test("409 for a terminal stage (no transition to undo)", async () => {
    stageFindMany.mockResolvedValue([
      stageRow({ status: "COMPLETED" }),
      koStageRow({ status: "COMPLETED" }),
    ]);
    const res = await callReopen("stage-1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STAGE_NO_TRANSITION_RULE" });
  });

  test("404 for an unknown stage", async () => {
    const res = await callReopen("nope");
    expect(res.status).toBe(404);
  });

  test("uses the MUTATION guard", async () => {
    closedPipeline();
    await callReopen();
    expect(requireTournamentAccess).toHaveBeenCalledWith("t1");
  });

  test("409 when the next stage's first round appears only inside the transaction", async () => {
    // The pre-flight count saw zero rounds; the KO round was generated in the
    // window before the delete. Dropping the roster now would orphan that
    // round's pairings.
    closedPipeline();
    roundCount.mockResolvedValue(0);
    txRoundCount = vi.fn(async () => 1);

    const res = await callReopen();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_REOPEN_BLOCKED",
      error: "reopenBlocked",
    });
    expect(stageSlotDeleteMany).not.toHaveBeenCalled();
  });
});

/**
 * Phase 6 — `tieAtCut: "PLAYOFF"` end to end through the routes: close inserts the
 * Stichkampf, the Stichkampf's own close APPENDS its winners onto the partially
 * seeded next stage, and reopen tears the mini-stage back out.
 */
describe("POST close — PLAYOFF policy inserts a Stichkampf", () => {
  const PLAYOFF_RULE = { ...TOP_K_4, tieAtCut: "PLAYOFF" as const };

  /** Ranking where p4/p5/p6 are inseparable at the k = 4 boundary. */
  function tiedRanking(): StageRanking {
    const ranking = cleanRanking();
    for (const i of [4, 5]) {
      ranking[i] = {
        ...ranking[i],
        rank: ranking[3].rank,
        score: ranking[3].score,
        tiebreaks: ranking[3].tiebreaks,
      };
    }
    return ranking;
  }

  /** Pipeline rows + the index-shift query `insertPlayoffStage` runs. */
  function playoffPipeline() {
    const rows = [stageRow({ transitionRule: PLAYOFF_RULE }), koStageRow()];
    stageFindMany.mockImplementation(async (args?: unknown) => {
      const where = (args as { where?: { index?: unknown } } | undefined)?.where;
      // `shiftStageIndexes` asks for "every stage above the closing one".
      if (where?.index !== undefined) return [{ id: "stage-1", index: 1 }];
      return rows;
    });
    rankStage.mockResolvedValue(tiedRanking());
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txClient()));
    return { hash: hashFor(tiedRanking(), PLAYOFF_RULE) };
  }

  describe("the inserted playoff's name is localized", () => {
    const BUNDLES = { en: enBundle, de: deBundle } as Record<string, Record<string, unknown>>;
    function requestLocale(locale: "en" | "de") {
      vi.mocked(getTranslations).mockImplementation((async (arg?: string | { locale: string; namespace?: string }) =>
        typeof arg === "object"
          ? bundleTranslator(BUNDLES[arg.locale], arg.namespace)
          : bundleTranslator(BUNDLES[locale], arg)) as never);
    }
    afterEach(() => {
      vi.mocked(getTranslations).mockImplementation((async () => (key: string) => key) as never);
    });
    const playoffName = () =>
      (stageCreate.mock.calls.at(-1)?.[0] as { data: { name: string } } | undefined)?.data.name;

    test("German request: exactly today's \"Stichkampf\"", async () => {
      requestLocale("de");
      const { hash } = playoffPipeline();
      await callClose({ previewHash: hash });
      expect(playoffName()).toBe("Stichkampf");
    });

    test("English request: \"Playoff\", not \"Stichkampf\"", async () => {
      requestLocale("en");
      const { hash } = playoffPipeline();
      await callClose({ previewHash: hash });
      expect(playoffName()).toBe("Playoff");
    });

    test("x-openpairing-name-locale de on an English request → \"Stichkampf\"", async () => {
      requestLocale("en");
      const { hash } = playoffPipeline();
      await callClose({ previewHash: hash }, "stage-0", { "x-openpairing-name-locale": "de" });
      expect(playoffName()).toBe("Stichkampf");
    });
  });

  test("responds with the inserted playoff instead of a full qualifier roster", async () => {
    const { hash } = playoffPipeline();
    const res = await callClose({ previewHash: hash });

    expect(res.status).toBe(200);
    expect(res.body.playoffInserted).toBe(true);
    expect(res.body.playoff).toMatchObject({
      id: "playoff-1",
      index: 1,
      status: "PENDING",
      // Three tied entrants → single-cycle round-robin.
      pairingSystem: "ROUND_ROBIN",
      entrantIds: ["p4", "p5", "p6"],
      disputedSeats: 1,
      definiteQualifierIds: ["p1", "p2", "p3"],
    });
  });

  test("creates the playoff Stage between the two stages, with parent + isPlayoff", async () => {
    const { hash } = playoffPipeline();
    await callClose({ previewHash: hash });

    expect(stageCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tournamentId: "t1",
        index: 1,
        isPlayoff: true,
        parentStageId: "stage-0",
        pairingSystem: "ROUND_ROBIN",
        status: "PENDING",
        transitionRule: {
          kind: "TOP_K",
          k: 1,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      }),
    });
  });

  test("shifts the real next stage up with the two-phase negative parking write", async () => {
    const { hash } = playoffPipeline();
    await callClose({ previewHash: hash });

    const indexWrites = stageUpdate.mock.calls
      .map((c) => c[0] as { where: { id: string }; data: { index?: number } })
      .filter((u) => u.data.index !== undefined)
      .map((u) => [u.where.id, u.data.index]);
    expect(indexWrites).toEqual([
      ["stage-1", -2],
      ["stage-1", 2],
    ]);
  });

  test("seeds the tied entrants on the playoff and the DEFINITE qualifiers on the next stage", async () => {
    const { hash } = playoffPipeline();
    await callClose({ previewHash: hash });

    const batches = stageSlotCreateMany.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown>[] }).data,
    );
    expect(batches[0]).toEqual([
      { stageId: "playoff-1", seed: 1, entryRank: 4, playerId: "p4" },
      { stageId: "playoff-1", seed: 2, entryRank: 4, playerId: "p5" },
      { stageId: "playoff-1", seed: 3, entryRank: 4, playerId: "p6" },
    ]);
    expect(batches[1]).toEqual([
      { stageId: "stage-1", seed: 1, entryRank: 1, playerId: "p1" },
      { stageId: "stage-1", seed: 2, entryRank: 2, playerId: "p2" },
      { stageId: "stage-1", seed: 3, entryRank: 3, playerId: "p3" },
    ]);
  });

  test("the closing stage is COMPLETED and the audit records the playoff", async () => {
    const { hash } = playoffPipeline();
    await callClose({ previewHash: hash });

    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
    expect(auditMeta()).toMatchObject({
      playoffInserted: true,
      playoffStageId: "playoff-1",
      playoffPairingSystem: "ROUND_ROBIN",
      playoffEntrantIds: ["p4", "p5", "p6"],
      disputedSeats: 1,
    });
  });

  test("a FULL manual qualifier list skips the playoff entirely", async () => {
    const { hash } = playoffPipeline();
    const res = await callClose({
      previewHash: hash,
      // 4 ids = the expected total, not the 3 definite ones.
      confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
    });

    expect(res.status).toBe(200);
    expect(res.body.playoffInserted).toBeUndefined();
    expect(stageCreate).not.toHaveBeenCalled();
    expect(res.body.qualifierIds).toEqual(["p1", "p2", "p3", "p5"]);
    expect(auditMeta()).toMatchObject({ arbiterResolvedTie: true });
  });

  test("a qualifier list sized for the DEFINITE part only is rejected", async () => {
    const { hash } = playoffPipeline();
    const res = await callClose({
      previewHash: hash,
      confirmedQualifierIds: ["p1", "p2", "p3"],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "STAGE_INVALID_OVERRIDES" });
    expect(stageCreate).not.toHaveBeenCalled();
  });

  test("an existing playoff for this stage is reused, not duplicated", async () => {
    const { hash } = playoffPipeline();
    stageFindFirst.mockResolvedValue({ id: "playoff-old", index: 1 });

    const res = await callClose({ previewHash: hash });

    expect(res.status).toBe(200);
    expect(res.body.playoff).toMatchObject({ id: "playoff-old", index: 1 });
    expect(stageCreate).not.toHaveBeenCalled();
    expect(stageSlotCreateMany).not.toHaveBeenCalled();
  });

  test("three or more tied TEAMS are refused with actionable copy", async () => {
    const teamRule = { ...PLAYOFF_RULE, k: 2 };
    stageFindMany.mockResolvedValue([
      stageRow({ pairingSystem: "SWISS_TEAM", transitionRule: teamRule }),
      koStageRow({ pairingSystem: "KNOCKOUT_TEAM" }),
    ]);
    // One clear leader plus THREE teams sharing rank 2 → the k = 2 cut lands
    // inside a three-team tie, which no two-team knockout can resolve.
    const teams: StageRanking = ["a", "b", "c", "d"].map((id, i) => ({
      teamId: id,
      rank: i === 0 ? 1 : 2,
      score: i === 0 ? 9 : 5,
      tiebreaks: [],
    }));
    rankStage.mockResolvedValue(teams);

    const res = await callClose({
      previewHash: computePreviewHash({
        stageId: "stage-0",
        nextStageId: "stage-1",
        rule: teamRule,
        ranking: teams,
      }),
    });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_TEAM_PLAYOFF_UNSUPPORTED",
      error: "teamPlayoffNotSupported",
    });
    expect(stageCreate).not.toHaveBeenCalled();
  });
});

describe("POST close — a playoff's own close appends its winners", () => {
  function playoffRow(overrides: Record<string, unknown> = {}) {
    return stageRow({
      id: "playoff-1",
      index: 1,
      name: "Stichkampf",
      pairingSystem: "ROUND_ROBIN",
      status: "ACTIVE",
      rounds: 3,
      isPlayoff: true,
      parentStageId: "stage-0",
      transitionRule: {
        kind: "TOP_K",
        k: 1,
        seeding: "PRESERVE_RANK",
        tieAtCut: "TIEBREAK",
      },
      ...overrides,
    });
  }

  /** The playoff is the stage being played; stage-2 already holds 3 definite slots. */
  function playoffClosePipeline() {
    const rule = playoffRow().transitionRule as typeof TOP_K_4;
    stageFindMany.mockResolvedValue([
      stageRow({ status: "COMPLETED" }),
      playoffRow(),
      koStageRow({ id: "stage-2", index: 2 }),
    ]);
    const ranking: StageRanking = ["p4", "p5", "p6"].map((playerId, i) => ({
      playerId,
      rank: i + 1,
      score: 2 - i,
      tiebreaks: [{ type: "BUCHHOLZ" as const, value: 10 - i }],
    }));
    rankStage.mockResolvedValue(ranking);
    stageSlotFindMany.mockImplementation(async (args?: unknown) => {
      const stageId = (args as { where?: { stageId?: string } } | undefined)?.where?.stageId;
      if (stageId === "stage-2") {
        return [
          { seed: 1, playerId: "p1", teamId: null },
          { seed: 2, playerId: "p2", teamId: null },
          { seed: 3, playerId: "p3", teamId: null },
        ];
      }
      return [];
    });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txClient()));
    return {
      hash: computePreviewHash({
        stageId: "playoff-1",
        nextStageId: "stage-2",
        rule,
        ranking,
      }),
    };
  }

  test("the winner is seeded AFTER the definite qualifiers", async () => {
    const { hash } = playoffClosePipeline();
    const res = await callClose({ previewHash: hash }, "playoff-1");

    expect(res.status).toBe(200);
    expect(stageSlotCreateMany).toHaveBeenCalledWith({
      data: [{ stageId: "stage-2", seed: 4, entryRank: 1, playerId: "p4" }],
    });
    expect(auditMeta()).toMatchObject({ appendedToExistingRoster: true });
  });

  test("the playoff stage is COMPLETED, the real next stage stays PENDING", async () => {
    const { hash } = playoffClosePipeline();
    const res = await callClose({ previewHash: hash }, "playoff-1");
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "playoff-1" },
      data: { status: "COMPLETED" },
    });
    expect(res.body.nextStage).toMatchObject({ id: "stage-2", status: "PENDING" });
  });
});

describe("POST reopen — undoing a close that inserted a playoff", () => {
  function reopenablePlayoffPipeline() {
    const rows = [
      stageRow({ status: "COMPLETED" }),
      stageRow({
        id: "playoff-1",
        index: 1,
        pairingSystem: "ROUND_ROBIN",
        status: "PENDING",
        isPlayoff: true,
        parentStageId: "stage-0",
        transitionRule: {
          kind: "TOP_K",
          k: 1,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      }),
      koStageRow({ id: "stage-2", index: 2 }),
    ];
    stageFindMany.mockImplementation(async (args?: unknown) => {
      const where = (args as { where?: { index?: unknown } } | undefined)?.where;
      // The un-shift asks for "every stage above the playoff".
      if (where?.index !== undefined) return [{ id: "stage-2", index: 2 }];
      return rows;
    });
    transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txClient()));
  }

  test("deletes the mini-stage, drops the partial roster and compacts the indexes", async () => {
    reopenablePlayoffPipeline();
    const res = await callReopen();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      playoffRemoved: true,
      nextStage: { id: "stage-2", status: "PENDING" },
    });
    expect(stageDelete).toHaveBeenCalledWith({ where: { id: "playoff-1" } });
    // The REAL next stage's partial roster goes, not the playoff's (that cascades).
    expect(stageSlotDeleteMany).toHaveBeenCalledWith({ where: { stageId: "stage-2" } });

    const indexWrites = stageUpdate.mock.calls
      .map((c) => c[0] as { where: { id: string }; data: { index?: number } })
      .filter((u) => u.data.index !== undefined)
      .map((u) => [u.where.id, u.data.index]);
    expect(indexWrites).toEqual([
      ["stage-2", -3],
      ["stage-2", 1],
    ]);
  });

  test("409 once the playoff has been played into", async () => {
    reopenablePlayoffPipeline();
    roundCount.mockImplementation(async (args?: unknown) => {
      const stageId = (args as { where?: { stageId?: string } } | undefined)?.where?.stageId;
      return stageId === "playoff-1" ? 2 : 0;
    });

    const res = await callReopen();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_REOPEN_BLOCKED",
      error: "reopenPlayoffBlocked",
    });
    expect(stageDelete).not.toHaveBeenCalled();
    expect(stageSlotDeleteMany).not.toHaveBeenCalled();
  });

  test("409 when the playoff gains a round only inside the transaction", async () => {
    reopenablePlayoffPipeline();
    roundCount.mockResolvedValue(0);
    txRoundCount = vi.fn(async () => 1);

    const res = await callReopen();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_REOPEN_BLOCKED",
      error: "reopenPlayoffBlocked",
    });
    expect(stageDelete).not.toHaveBeenCalled();
  });
});

// Final review, finding 4(b): FIDE mode allows the Swiss system only. A
// Swiss → Swiss pipeline under ACTIVE FIDE mode with `tieAtCut: "PLAYOFF"`
// inserts a KNOCKOUT (two tied) or ROUND_ROBIN (three or more) Stichkampf
// stage at its close — a stage of another system, so the close asks the same
// explained 409 STAGE_FIDE_MODE as POST /stages (src/lib/stages/fide-mode-stage.ts);
// accepted (the FIDE break-glass) it revokes FIDE mode in the close's
// transaction (action STAGE_SYSTEM). A close that inserts no playoff, or one
// decided by hand (confirmedQualifierIds), asks nothing.
describe("POST close — a playoff stage under FIDE mode", () => {
  const PLAYOFF_RULE = { ...TOP_K_4, tieAtCut: "PLAYOFF" as const };
  function tiedAtCut(): StageRanking {
    const ranking = cleanRanking();
    ranking[4] = { ...ranking[4], rank: ranking[3].rank, score: ranking[3].score, tiebreaks: ranking[3].tiebreaks };
    return ranking;
  }
  const txTournamentUpdate = vi.fn(async () => ({}));
  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue({ ...tournament, fideMode: "ACTIVE" });
    stageFindMany.mockResolvedValue([
      stageRow({ transitionRule: PLAYOFF_RULE }),
      koStageRow({ name: "Finalrunde", pairingSystem: "SWISS", rounds: 3 }),
    ]);
    txTournamentUpdate.mockClear();
    transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({ ...txClient(), tournament: { update: txTournamentUpdate } }),
    );
  });

  test("a tie that would insert the Stichkampf: 409 STAGE_FIDE_MODE, nothing written", async () => {
    const ranking = tiedAtCut();
    rankStage.mockResolvedValue(ranking);
    const res = await callClose({ previewHash: hashFor(ranking, PLAYOFF_RULE) });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_FIDE_MODE",
      block: { code: "STAGE_FIDE_MODE", overridable: true, ack: "FIDE_MODE_LOCKED" },
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(stageCreate).not.toHaveBeenCalled();
  });

  test("accepted (breakGlass): the Stichkampf is inserted and FIDE mode revoked in the same transaction", async () => {
    const ranking = tiedAtCut();
    rankStage.mockResolvedValue(ranking);
    const res = await callClose({ previewHash: hashFor(ranking, PLAYOFF_RULE), breakGlass: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ playoffInserted: true });
    expect(txTournamentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ fideMode: "REVOKED" }) }),
    );
    expect(vi.mocked(logAudit).mock.calls.map(([a]) => (a as { type: string; meta?: unknown }))).toContainEqual(
      expect.objectContaining({ type: "FIDE_MODE_REVOKED", meta: { action: "STAGE_SYSTEM", breakGlass: true } }),
    );
  });

  test("a clean cut under FIDE mode: no playoff, nothing asked", async () => {
    const res = await callClose({ previewHash: hashFor(cleanRanking(), PLAYOFF_RULE) });
    expect(res.status).toBe(200);
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("the tie decided by hand (full confirmedQualifierIds): no playoff, nothing asked", async () => {
    const ranking = tiedAtCut();
    rankStage.mockResolvedValue(ranking);
    const res = await callClose({
      previewHash: hashFor(ranking, PLAYOFF_RULE),
      confirmedQualifierIds: ["p1", "p2", "p3", "p5"],
    });
    expect(res.status).toBe(200);
    expect(res.body.playoffInserted).toBeUndefined();
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("FIDE mode NONE: the Stichkampf is inserted without asking", async () => {
    tournamentFindUnique.mockResolvedValue({ ...tournament, fideMode: "NONE" });
    const ranking = tiedAtCut();
    rankStage.mockResolvedValue(ranking);
    const res = await callClose({ previewHash: hashFor(ranking, PLAYOFF_RULE) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ playoffInserted: true });
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });
});

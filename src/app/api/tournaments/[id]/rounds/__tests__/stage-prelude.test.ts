/**
 * Stage prelude of POST /api/tournaments/[id]/rounds (Phase 2 of
 * docs/plans/multi-stage-pipeline.md).
 *
 * What is pinned here:
 *  - the branch chain dispatches on `activeStage.pairingSystem`, NOT
 *    `tournament.type` (proved by a stage whose system deliberately differs);
 *  - every created Round carries `stageId`;
 *  - stage PENDING → ACTIVE happens in the same transaction as the tournament's
 *    SETUP → IN_PROGRESS, and is a no-op when the stage is already ACTIVE;
 *  - the RR/WAM generators' recomputed round count is mirrored onto the stage;
 *  - a stage-less tournament self-heals (nothing creates Stage rows before
 *    Phase 3, so every tournament created after the backfill migration is
 *    stage-less) and only a genuinely unusable pipeline errors out;
 *  - multi-stage guard rails: transition pending → 409, ambiguous ACTIVE → 500.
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
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/notify/round-published", () => ({
  notifyRoundPublished: vi.fn(async () => undefined),
}));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
vi.mock("@/lib/pairing/rating-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/rating-snapshot")>()),
  snapshotTournamentRatings: vi.fn(async () => undefined),
}));

const tournamentFindUnique = vi.fn();
const tournamentUpdate = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const roundFindUnique = vi.fn();
const roundCount = vi.fn();
const roundUpdateMany = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const pairingFindMany = vi.fn();
const teamPairingFindMany = vi.fn();
const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txPairingCreate = vi.fn();
const txTeamPairingCreate = vi.fn();
const txBoardPairingCreate = vi.fn();
const txTournamentUpdate = vi.fn();
const stageFindMany = vi.fn();
const stageUpdate = vi.fn();
const stageCount = vi.fn();
const stageCreate = vi.fn();
const stageSlotCreateMany = vi.fn();
const stageSlotFindMany = vi.fn();
const stageSlotCount = vi.fn();
const stageGroupFindMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
      count: (...a: unknown[]) => stageCount(...a),
      create: (...a: unknown[]) => stageCreate(...a),
    },
    stageSlot: {
      createMany: (...a: unknown[]) => stageSlotCreateMany(...a),
      findMany: (...a: unknown[]) => stageSlotFindMany(...a),
      count: (...a: unknown[]) => stageSlotCount(...a),
    },
    stageGroup: { findMany: (...a: unknown[]) => stageGroupFindMany(...a), count: async () => 0 },
    tournament: {
      findUnique: (...a: unknown[]) => tournamentFindUnique(...a),
      update: (...a: unknown[]) => tournamentUpdate(...a),
    },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      count: (...a: unknown[]) => roundCount(...a),
      updateMany: (...a: unknown[]) => roundUpdateMany(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    pairing: { findMany: (...a: unknown[]) => pairingFindMany(...a) },
    teamPairing: { findMany: (...a: unknown[]) => teamPairingFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { createAutoBackup } from "@/lib/backup";
import { MOCK_STAGE_ID, stageRowFor, generationQueryRaw } from "./helpers/stage-mock";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const rrTournament = {
  id: "t1",
  type: "ROUND_ROBIN",
  status: "SETUP",
  rounds: 9, // deliberately WRONG: 4 players → the generator recomputes 3
  replays: 1,
  rrMode: "standard",
  rrSortOrder: "rank",
  rrHostPlayerId: null as string | null,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  pairingEngine: "BBP_PAIRINGS",
  pairingAlgorithm: "DUTCH",
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "KEEP",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  koGamesPerMatch: 1,
  koSeedingMethod: "BY_RATING",
  koThirdPlaceMatch: false,
  koBracketFormat: "SINGLE_ELIMINATION",
  koGrandFinalMode: null,
  koTiebreakPolicy: "MANUAL",
  koTotalRounds: null,
  matchPointsForBye: 2,
  boardCount: 2,
  colorForHome: "WHITE",
  allBoardsSameColor: false,
};

function player(id: string, startingRank: number, rating = 1500) {
  return {
    id,
    name: id,
    active: true,
    startingRank,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    clubNumber: null,
    group: null,
  };
}

function createdRounds() {
  return txRoundCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
}

let incompleteRound: unknown = null;
let lastPairedRound: unknown = null;
let completedKoRound: unknown = null;

function callPost(query = "") {
  return import("../route").then(({ POST }) =>
    POST(new Request(`http://x/api/tournaments/t1/rounds${query}`, { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    }) as Promise<{ body: unknown; status: number }>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  incompleteRound = null;
  lastPairedRound = null;
  completedKoRound = null;
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...rrTournament });
  stageFindMany.mockResolvedValue([stageRowFor(rrTournament)]);
  stageSlotFindMany.mockResolvedValue([]);
  stageSlotCount.mockResolvedValue(0);
  stageGroupFindMany.mockResolvedValue([]);
  // `round.findFirst` serves three different queries in this route; dispatch on
  // the where clause so a test can set the "last paired round" without also
  // faking an in-flight (incomplete) round.
  roundFindFirst.mockImplementation(async (args: unknown) => {
    const where = (args as { where: Record<string, unknown> }).where ?? {};
    const status = where.status as Record<string, unknown> | string | undefined;
    if (typeof status === "object" && status !== null && "notIn" in status) {
      return incompleteRound; // "is a prior round still running?"
    }
    if (status === "COMPLETED") return completedKoRound; // KO advancement
    return lastPairedRound; // "what is the highest non-PENDING round?"
  });
  roundFindMany.mockResolvedValue([]);
  roundCount.mockResolvedValue(0);
  excludedRoundFindMany.mockResolvedValue([]);
  forbiddenPairFindMany.mockResolvedValue([]);
  pairingFindMany.mockResolvedValue([]);
  teamPairingFindMany.mockResolvedValue([]);
  teamFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([
    player("p1", 1, 2000),
    player("p2", 2, 1900),
    player("p3", 3, 1800),
    player("p4", 4, 1700),
  ]);
  let seq = 0;
  txRoundCreate.mockImplementation(async (args: unknown) => {
    const data = (args as { data: Record<string, unknown> }).data;
    seq += 1;
    return { id: `r${seq}`, roundNumber: data.roundNumber, status: data.status };
  });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  let tpSeq = 0;
  txTeamPairingCreate.mockImplementation(async () => ({ id: `tp${++tpSeq}` }));
  txBoardPairingCreate.mockResolvedValue({ id: "bp" });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // lockTournamentRounds (implicit-stage self-heal) and the Tournament-row
      // lock of markStageActive.
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: {
        update: stageUpdate,
        count: stageCount,
        create: stageCreate,
      },
      stageSlot: { createMany: stageSlotCreateMany },
      round: {
        create: txRoundCreate,
        deleteMany: vi.fn(),
        update: vi.fn(),
        updateMany: roundUpdateMany,
      },
      // The round-1 withdrawn re-check (markStageActive): the schedule seats
      // every player in games.
      pairing: { create: txPairingCreate, deleteMany: vi.fn(), count: vi.fn(async () => 1), findMany: vi.fn(async () => []) },
      // refuseWithdrawnTeamsInNewRounds: no team withdrawn meanwhile.
      teamPairing: { create: txTeamPairingCreate, count: vi.fn(async () => 0) },
      boardPairing: { create: txBoardPairingCreate },
      tournament: { update: txTournamentUpdate },
      player: { findMany: playerFindMany },
      team: { findMany: teamFindMany },
    })),
  );
  roundFindUnique.mockResolvedValue({
    id: "r1",
    roundNumber: 1,
    status: "PAIRED",
    pairings: [],
  });
});

describe("stageId stamping + stage activation", () => {
  test("every created round carries the active stage's id", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);
    const rounds = createdRounds();
    expect(rounds).toHaveLength(3);
    expect(rounds.every((r) => r.stageId === MOCK_STAGE_ID)).toBe(true);
  });

  test("PENDING stage → ACTIVE inside the round transaction, with the real round count", async () => {
    await callPost();
    // tournament.rounds was 9, the 4-player schedule is 3 rounds long: both the
    // tournament and its stage mirror must end up on 3.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: 3, status: "IN_PROGRESS" },
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: MOCK_STAGE_ID },
      data: { status: "ACTIVE", rounds: 3 },
    });
  });

  test("no stage write when the stage is already ACTIVE and its round count matches", async () => {
    const running = { ...rrTournament, status: "IN_PROGRESS", rounds: 3, rrMode: "manual" };
    tournamentFindUnique.mockResolvedValue(running);
    stageFindMany.mockResolvedValue([stageRowFor(running)]);
    lastPairedRound = { id: "r1", roundNumber: 1, status: "COMPLETED" };

    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds()[0]).toMatchObject({
      roundNumber: 2,
      stageId: MOCK_STAGE_ID,
    });
    expect(stageUpdate).not.toHaveBeenCalled();
  });
});

// R2: a player move commits for a tournament whose round 1 is being
// generated (no round row the move could meet). The prelude snapshots the
// participant ids before any generator builds its engine input; the round's
// Tournament step (markStageActive, after the Tournament-row lock) re-reads
// them and refuses a changed set.
describe("participant snapshot (round 1)", () => {
  // The ids and, in the same statement, the active flags (a withdrawal meanwhile refuses too).
  const SNAPSHOT = { where: { tournamentId: "t1" }, select: { id: true, active: true } };
  const isSnapshot = (a: unknown) => JSON.stringify(a) === JSON.stringify(SNAPSHOT);
  const four = ["p1", "p2", "p3", "p4"];

  test("the prelude reads the participant ids first; the Tournament step re-reads them", async () => {
    const res = await callPost();

    expect(res.status).toBe(201);
    expect(playerFindMany.mock.calls[0][0]).toEqual(SNAPSHOT);
    expect(playerFindMany.mock.calls.filter(([a]) => isSnapshot(a))).toHaveLength(2);
  });

  test("a player moved out after the engine input was built → 409, the round rolled back", async () => {
    let snapshots = 0;
    const roster = await playerFindMany();
    playerFindMany.mockImplementation(async (a: unknown) =>
      isSnapshot(a) ? (++snapshots === 1 ? four : four.slice(1)).map((id) => ({ id })) : roster,
    );

    const res = await callPost();

    expect(res).toEqual({
      status: 409,
      body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
    });
  });

  test("a player moved in meanwhile → the same 409", async () => {
    let snapshots = 0;
    const roster = await playerFindMany();
    playerFindMany.mockImplementation(async (a: unknown) =>
      isSnapshot(a) ? (++snapshots === 1 ? four : [...four, "p5"]).map((id) => ({ id })) : roster,
    );

    const res = await callPost();

    expect(res.status).toBe(409);
  });

  // Open item of docs/plans/arbiter-flexibility.md: a round robin's round 1
  // (its whole schedule) did not re-check a player withdrawn while it was
  // generated — the schedule kept them in every round.
  test("a player withdrawn after the engine input was built (same ids) → 409 entrantsChangedDuringGeneration, the schedule rolled back", async () => {
    let fieldReads = 0;
    const roster = await playerFindMany();
    const isField = (a: unknown) => {
      const arg = a as { where?: Record<string, unknown>; select?: Record<string, unknown> } | undefined;
      return arg?.select?.id === true && JSON.stringify(arg.where) === JSON.stringify({ tournamentId: "t1" });
    };
    playerFindMany.mockImplementation(async (a: unknown) => {
      if (!isField(a)) return roster;
      // The prelude's read: everyone active; the re-read under the lock: p4 withdrawn.
      const withdrawnNow = ++fieldReads > 1;
      return four.map((id) => ({ id, active: !(withdrawnNow && id === "p4") }));
    });

    const res = await callPost();

    expect(res).toMatchObject({
      status: 409,
      body: { error: "entrantsChangedDuringGeneration", code: "ENTRANTS_CHANGED_DURING_GENERATION" },
    });
  });

  test("round 2+: the field is read once for its withdrawn players, no id-set check (a move needs an unstarted tournament)", async () => {
    const running = { ...rrTournament, status: "IN_PROGRESS", rounds: 3, rrMode: "manual" };
    tournamentFindUnique.mockResolvedValue(running);
    stageFindMany.mockResolvedValue([stageRowFor(running)]);
    lastPairedRound = { id: "r1", roundNumber: 1, status: "COMPLETED" };

    const res = await callPost();

    expect(res.status).toBe(201);
    // The prelude's read only: nobody was withdrawn, nothing is read again under the lock.
    expect(playerFindMany.mock.calls.filter(([a]) => isSnapshot(a))).toHaveLength(1);
  });

  // Altbach FINDING-13: a player reinstated while a later round was generated
  // was left out of it, with a 201.
  test("round 2+: a player withdrawn at the prelude's read and reinstated meanwhile → 409 entrantsChangedDuringGeneration", async () => {
    const running = { ...rrTournament, status: "IN_PROGRESS", rounds: 3, rrMode: "manual" };
    tournamentFindUnique.mockResolvedValue(running);
    stageFindMany.mockResolvedValue([stageRowFor(running)]);
    lastPairedRound = { id: "r1", roundNumber: 1, status: "COMPLETED" };
    let fieldReads = 0;
    const roster = await playerFindMany();
    playerFindMany.mockImplementation(async (a: unknown) => {
      if (!isSnapshot(a)) return roster;
      // The prelude's read: p4 withdrawn; the re-read under the lock: p4 active again.
      const reinstatedNow = ++fieldReads > 1;
      return four.map((id) => ({ id, active: reinstatedNow || id !== "p4" }));
    });

    const res = await callPost();

    expect(res).toMatchObject({
      status: 409,
      body: { error: "entrantsChangedDuringGeneration", code: "ENTRANTS_CHANGED_DURING_GENERATION" },
    });
    expect(fieldReads).toBe(2);
  });
});

describe("dispatch key", () => {
  test("branches on the stage's pairing system, not tournament.type", async () => {
    // A tournament row typed SWISS whose active pipeline stage is a round
    // robin must take the RR branch: full schedule up front, no pairing
    // engine involved. Under the old `tournament.type` switch this generated a
    // single engine-paired Swiss round instead.
    //
    // It has to be a real (multi-stage) pipeline: a SINGLE unstarted stage
    // with the implicit `config: {}` (what `stageRowFor` builds) that
    // disagrees with `tournament.type` is the footprint of a pre-fix
    // `convertType` and is re-synced to the type by the stage prelude
    // (docs/plans/convert-type-stage-sync.md) — see ensure-stage.test.ts.
    tournamentFindUnique.mockResolvedValue({ ...rrTournament, type: "SWISS" });
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(rrTournament),
        pairingSystem: "ROUND_ROBIN",
        transitionRule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(rrTournament),
        id: "stage-1",
        index: 1,
        pairingSystem: "KNOCKOUT",
        rounds: 0,
      },
    ]);

    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds().map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });
});

describe("stage-less tournaments self-heal", () => {
  test("materializes the implicit stage, then generates into it", async () => {
    stageFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValue([stageRowFor(rrTournament)]);
    stageCount.mockResolvedValue(0);
    stageCreate.mockImplementation(async (args: unknown) => ({
      id: MOCK_STAGE_ID,
      ...(args as { data: Record<string, unknown> }).data,
    }));

    const res = await callPost();

    expect(res.status).toBe(201);
    expect(stageCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tournamentId: "t1",
        index: 0,
        pairingSystem: "ROUND_ROBIN",
        status: "PENDING",
        rounds: 9,
      }),
    });
    expect(stageSlotCreateMany).toHaveBeenCalled();
    expect(createdRounds().every((r) => r.stageId === MOCK_STAGE_ID)).toBe(true);
  });

  test("still no stage after the repair attempt → 500 with a machine-readable code", async () => {
    stageFindMany.mockResolvedValue([]);
    stageCount.mockResolvedValue(1); // someone else's stage row appeared/vanished
    const res = await callPost();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      code: "STAGE_NO_STAGES",
      // Dedicated copy (stagesApi.tournamentHasNoStage) instead of the generic
      // server error: this is a repairable data problem, not a crash.
      error: "tournamentHasNoStage",
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
    // A broken pipeline invariant is a 5xx: it alerts like every other 500.
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      category: "HTTP_5XX",
      context: { route: "POST /api/tournaments/[id]/rounds", status: 500 },
    });
  });
});

describe("multi-stage guard rails", () => {
  const running = { ...rrTournament, status: "IN_PROGRESS", rounds: 3 };

  function pipeline(overrides: Array<Record<string, unknown>>) {
    tournamentFindUnique.mockResolvedValue(running);
    stageFindMany.mockResolvedValue(
      overrides.map((o, idx) => ({
        ...stageRowFor(running),
        id: `stage-${idx}`,
        index: idx,
        ...o,
      })),
    );
  }

  test("finished stage that still owes a transition → 409, no round created", async () => {
    pipeline([
      {
        status: "ACTIVE",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      { status: "PENDING", pairingSystem: "KNOCKOUT", rounds: 0 },
    ]);
    roundCount.mockResolvedValue(3); // all three stage rounds are COMPLETED

    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_TRANSITION_PENDING",
      error: "stageTransitionPending",
      block: { code: "STAGE_TRANSITION_PENDING", overridable: false, ack: null },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("unfinished stage with a transition rule still generates", async () => {
    pipeline([
      {
        status: "ACTIVE",
        rounds: 3,
        rrMode: "manual",
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      { status: "PENDING", pairingSystem: "KNOCKOUT", rounds: 0 },
    ]);
    tournamentFindUnique.mockResolvedValue({ ...running, rrMode: "manual" });
    roundCount.mockResolvedValue(1);
    lastPairedRound = { id: "r1", roundNumber: 1, status: "COMPLETED" };

    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds()[0]).toMatchObject({ stageId: "stage-0" });
  });

  test("two ACTIVE stages → 500 AMBIGUOUS, never a guessed stage", async () => {
    pipeline([{ status: "ACTIVE" }, { status: "ACTIVE" }]);
    const res = await callPost();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      code: "STAGE_AMBIGUOUS_ACTIVE_STAGE",
      error: "internalServerError",
    });
    expect(vi.mocked(notifyAdmin)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      category: "HTTP_5XX",
      context: { route: "POST /api/tournaments/[id]/rounds", status: 500 },
    });
  });

  test("pipeline with every stage COMPLETED → 409", async () => {
    pipeline([{ status: "COMPLETED" }, { status: "COMPLETED" }]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_ALL_STAGES_COMPLETED",
      error: "tournamentAlreadyCompleted",
      block: { code: "STAGES_ALL_COMPLETED", overridable: false },
    });
    // 4xx never alert.
    expect(vi.mocked(notifyAdmin)).not.toHaveBeenCalled();
  });

  test("single-stage tournaments never hit the transition guard", async () => {
    // Same "stage finished" situation, but with one stage: today's behavior
    // (the tournament.rounds limit) must decide, not a 409.
    tournamentFindUnique.mockResolvedValue(running);
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(running),
        status: "ACTIVE",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
    ]);
    // Rounds already in the stage: 3; none paired by another system (no converted round robin).
    roundCount.mockImplementation(async (args: { where?: { AND?: unknown } }) => (args?.where?.AND ? 0 : 3));
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };

    const res = await callPost();
    expect(res.status).toBe(409);
    // A round robin's schedule is complete after round 1 was generated: the
    // readiness guards (explainGenerationBlockers) answer that, not the round
    // budget — raising the budget would not help a round robin. Before the
    // guards were shared, the budget check answered first. Either way: no
    // transition 409.
    expect(res.body).toMatchObject({
      error: "roundRobinAlreadyGenerated",
      code: "SCHEDULE_ALREADY_GENERATED",
    });
  });
});

describe("stage systems whose generation is not wired yet (409, never silent)", () => {
  const running = { ...rrTournament, status: "IN_PROGRESS", rounds: 3 };

  // Phase 6 wired PLACEMENT_BRACKET generation (see the placement branch in the
  // route and src/lib/stages/placement.ts), so this stage no longer answers
  // STAGE_SYSTEM_NOT_WIRED. What it must still never do is fall through to the
  // Swiss branch: with no `StageSlot` roster the only correct answer is
  // EMPTY_ROSTER — the feeding transition never ran — and definitely not a round
  // paired from the whole tournament field.
  test("an active PLACEMENT_BRACKET stage with no roster is EMPTY_ROSTER, never the Swiss branch", async () => {
    // SWISS_TO_PLACEMENT preset: Swiss stage 0 closed, placement stage next.
    tournamentFindUnique.mockResolvedValue(running);
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(running),
        id: "stage-0",
        index: 0,
        pairingSystem: "SWISS",
        status: "COMPLETED",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(running),
        id: "stage-1",
        index: 1,
        pairingSystem: "PLACEMENT_BRACKET",
        status: "PENDING",
        rounds: 2,
        transitionRule: null,
      },
    ]);
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };

    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_EMPTY_ROSTER",
      error: "stageEmptyRoster",
      block: { code: "STAGE_ROSTER_UNUSABLE", overridable: false },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
    expect(txPairingCreate).not.toHaveBeenCalled();
  });

  test("a Swiss stage whose roster came from a cut is refused (it would pair the whole field)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...running, type: "SWISS" });
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(running),
        id: "stage-0",
        index: 0,
        pairingSystem: "SWISS",
        status: "COMPLETED",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(running),
        id: "stage-1",
        index: 1,
        pairingSystem: "SWISS",
        status: "PENDING",
        rounds: 2,
        transitionRule: null,
      },
    ]);
    // 4 qualifier slots carrying entryRank == "this roster came from a cut".
    stageSlotCount.mockResolvedValue(4);
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };

    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_SYSTEM_NOT_WIRED",
      error: "stageSystemNotYetSupported",
      block: { code: "STAGE_SYSTEM_NOT_WIRED", overridable: false },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("a single-stage Swiss tournament never even asks about cut-seeded slots", async () => {
    const swiss = { ...rrTournament, type: "SWISS", status: "SETUP", rounds: 3 };
    tournamentFindUnique.mockResolvedValue(swiss);
    stageFindMany.mockResolvedValue([{ ...stageRowFor(swiss), pairingSystem: "SWISS" }]);

    await callPost();
    expect(stageSlotCount).not.toHaveBeenCalled();
  });
});

describe("round limit uses the ACTIVE STAGE's rounds in a pipeline (M8b)", () => {
  // Manual round-robin stages: one empty round per POST, no pairing engine
  // involved, so the assertion is purely about the round-limit guard.
  const running = {
    ...rrTournament,
    status: "IN_PROGRESS",
    rrMode: "manual",
    rounds: 5,
  };

  /** RR stage 0 (3 rounds, COMPLETED) + RR stage 1 (n rounds, ACTIVE). */
  function twoStages(stage1Rounds: number) {
    tournamentFindUnique.mockResolvedValue({ ...running, rounds: 3 + stage1Rounds });
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(running),
        id: "stage-0",
        index: 0,
        pairingSystem: "ROUND_ROBIN",
        status: "COMPLETED",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(running),
        id: "stage-1",
        index: 1,
        pairingSystem: "ROUND_ROBIN",
        status: "ACTIVE",
        rounds: stage1Rounds,
        transitionRule: null,
      },
    ]);
  }

  test("blocks once the ACTIVE stage has played its own planned rounds, not the tournament total", async () => {
    twoStages(2);
    // Rounds 1-3 belong to stage 0, rounds 4-5 to stage 1: the tournament total
    // (5) is not reached, but stage 1 is full.
    lastPairedRound = { id: "r5", roundNumber: 5, status: "COMPLETED" };
    roundCount.mockResolvedValue(2); // two rounds already in stage 1

    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "tournamentRoundsLimit",
      code: "ROUNDS_LIMIT_REACHED",
      block: { code: "ROUNDS_LIMIT_REACHED", overridable: true },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
    // The stage's round limit refuses before the auto-backup is taken.
    expect(vi.mocked(createAutoBackup)).not.toHaveBeenCalled();
  });

  test("acknowledged: the ACTIVE stage's own rounds and the pipeline total grow by one", async () => {
    twoStages(2);
    lastPairedRound = { id: "r5", roundNumber: 5, status: "COMPLETED" };
    roundCount.mockResolvedValue(2);

    const res = await callPost("?ack=ROUNDS_LIMIT_REACHED");
    expect(res.status).toBe(201);
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { rounds: 6 } });
    expect(stageUpdate).toHaveBeenCalledWith({ where: { id: "stage-1" }, data: { rounds: 3 } });
    expect(createdRounds()[0]).toMatchObject({ roundNumber: 6, stageId: "stage-1" });
    expect(vi.mocked(createAutoBackup)).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
  });

  test("still generates while the ACTIVE stage has planned rounds left", async () => {
    twoStages(2);
    lastPairedRound = { id: "r4", roundNumber: 4, status: "COMPLETED" };
    roundCount.mockResolvedValue(1); // one of stage 1's two rounds played

    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds()[0]).toMatchObject({ roundNumber: 5, stageId: "stage-1" });
  });

  test("single-stage tournaments keep the tournament.rounds semantics", async () => {
    const single = { ...rrTournament, status: "IN_PROGRESS", rrMode: "manual", rounds: 2 };
    tournamentFindUnique.mockResolvedValue(single);
    stageFindMany.mockResolvedValue([
      { ...stageRowFor(single), status: "ACTIVE", rounds: 99 },
    ]);
    lastPairedRound = { id: "r2", roundNumber: 2, status: "COMPLETED" };

    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "tournamentRoundsLimit", code: "ROUNDS_LIMIT_REACHED" });
  });
});

describe("stage-seeded knockout bracket (Phase 4)", () => {
  const koPipelineTournament = {
    ...rrTournament,
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: 3,
    koSeedingMethod: "BY_RATING",
    koTotalRounds: null,
  };

  /** Swiss stage 0 COMPLETED (3 rounds played) + terminal KO stage PENDING. */
  function koPipeline(slots: Array<{ seed: number; playerId: string; entryRank: number | null }>) {
    tournamentFindUnique.mockResolvedValue(koPipelineTournament);
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(koPipelineTournament),
        id: "stage-0",
        index: 0,
        status: "COMPLETED",
        pairingSystem: "SWISS",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(koPipelineTournament),
        id: "stage-1",
        index: 1,
        status: "PENDING",
        pairingSystem: "KNOCKOUT",
        rounds: 0,
        transitionRule: null,
      },
    ]);
    stageSlotFindMany.mockResolvedValue(
      slots.map((s, i) => ({
        id: `slot-${i}`,
        stageId: "stage-1",
        seed: s.seed,
        entryRank: s.entryRank,
        groupId: null,
        playerId: s.playerId,
        teamId: null,
        createdAt: new Date(0),
      })),
    );
    // The Swiss stage's rounds 1-3 are played; the KO stage has none.
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };
    roundCount.mockResolvedValue(0);
  }

  function createdPairs() {
    return txPairingCreate.mock.calls
      .map((c) => (c[0] as { data: Record<string, unknown> }).data)
      .filter((p) => p.blackPlayerId !== null)
      .map((p) => [p.whitePlayerId, p.blackPlayerId].sort().join("-"))
      .sort();
  }

  test("bracket follows StageSlot seed order, not the tournament seeding method", async () => {
    // Seed order deliberately contradicts rating order (p1 is the highest rated
    // player but qualified 4th): 1v4 and 2v3 must be p4-p1 and p2-p3.
    koPipeline([
      { seed: 1, playerId: "p4", entryRank: 1 },
      { seed: 2, playerId: "p2", entryRank: 2 },
      { seed: 3, playerId: "p3", entryRank: 3 },
      { seed: 4, playerId: "p1", entryRank: 4 },
    ]);

    const res = await callPost();

    expect(res.status).toBe(201);
    // Global round numbering continues across stages: the bracket opens at 4.
    expect(createdRounds()[0]).toMatchObject({
      roundNumber: 4,
      stageId: "stage-1",
      koBracketType: "WINNER",
      koRoundIndex: 0,
    });
    expect(createdPairs()).toEqual(["p1-p4", "p2-p3"]);
    // 4 entrants → 2 bracket rounds, derived from the QUALIFIER count.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { koTotalRounds: 2 },
    });
    // The KO stage flips ACTIVE with its first round (it was PENDING after close).
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-1" },
      data: { status: "ACTIVE" },
    });
  });

  test("colors balance inside the bracket only — earlier stages' games are ignored", async () => {
    koPipeline([
      { seed: 1, playerId: "p4", entryRank: 1 },
      { seed: 2, playerId: "p2", entryRank: 2 },
      { seed: 3, playerId: "p3", entryRank: 3 },
      { seed: 4, playerId: "p1", entryRank: 4 },
    ]);
    await callPost();
    expect(pairingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          round: { tournamentId: "t1", stageId: "stage-1" },
        }),
      }),
    );
  });

  test("a withdrawn qualifier leaves a bye instead of breaking the bracket", async () => {
    koPipeline([
      { seed: 1, playerId: "p4", entryRank: 1 },
      { seed: 2, playerId: "p2", entryRank: 2 },
      { seed: 3, playerId: "gone", entryRank: 3 },
      { seed: 4, playerId: "p1", entryRank: 4 },
    ]);

    const res = await callPost();
    expect(res.status).toBe(201);
    // 3 remaining entrants → standard bracket seeding pads to 4 and gives the
    // bye to the top seed, exactly as a non-power-of-two field does.
    const byes = txPairingCreate.mock.calls
      .map((c) => (c[0] as { data: Record<string, unknown> }).data)
      .filter((p) => p.blackPlayerId === null);
    expect(byes).toHaveLength(1);
    expect(byes[0].whitePlayerId).toBe("p4");
    expect(createdPairs()).toEqual(["p1-p2"]);
  });

  test("single-stage KO ignores StageSlots entirely (classic behavior)", async () => {
    const ko = {
      ...rrTournament,
      type: "KNOCKOUT",
      status: "SETUP",
      rounds: 0,
      koSeedingMethod: "BY_RATING",
      koTotalRounds: null,
    };
    tournamentFindUnique.mockResolvedValue(ko);
    stageFindMany.mockResolvedValue([
      { ...stageRowFor(ko), pairingSystem: "KNOCKOUT", status: "PENDING", rounds: 0 },
    ]);
    // Even if slots existed, the single-stage path must not query them.
    stageSlotFindMany.mockResolvedValue([
      { seed: 1, entryRank: 1, playerId: "p4", teamId: null },
    ]);

    const res = await callPost();

    expect(res.status).toBe(201);
    expect(stageSlotFindMany).not.toHaveBeenCalled();
    // BY_RATING over p1(2000) .. p4(1700): 1v4 and 2v3 by rating.
    expect(createdPairs()).toEqual(["p1-p4", "p2-p3"]);
  });
});

describe("team pipeline: SWISS_TEAM → KNOCKOUT_TEAM (Phase 5)", () => {
  const teamPipelineTournament = {
    ...rrTournament,
    type: "SWISS_TEAM",
    status: "IN_PROGRESS",
    rounds: 5, // 3 qualifier rounds + 2 bracket rounds
    koSeedingMethod: "BY_RATING",
    koTotalRounds: null,
    koBracketFormat: "SINGLE_ELIMINATION",
  };

  function teamRow(id: string, startingRank: number, rating: number) {
    return {
      id,
      name: id.toUpperCase(),
      startingRank,
      members: [1, 2].map((boardNumber) => ({
        boardNumber,
        player: {
          id: `${id}-b${boardNumber}`,
          ratingNational: rating,
          ratingInternational: 0,
          ratingNationalAtStart: null,
          ratingInternationalAtStart: null,
        },
      })),
    };
  }

  /** SWISS_TEAM stage COMPLETED + terminal KNOCKOUT_TEAM stage PENDING, seeded from the cut. */
  function teamKoPipeline(slots: Array<{ seed: number; teamId: string; entryRank: number }>) {
    tournamentFindUnique.mockResolvedValue(teamPipelineTournament);
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(teamPipelineTournament),
        id: "stage-0",
        index: 0,
        status: "COMPLETED",
        pairingSystem: "SWISS_TEAM",
        rounds: 3,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(teamPipelineTournament),
        id: "stage-1",
        index: 1,
        status: "PENDING",
        pairingSystem: "KNOCKOUT_TEAM",
        rounds: 0,
        transitionRule: null,
      },
    ]);
    stageSlotFindMany.mockResolvedValue(
      slots.map((slot, i) => ({
        id: `slot-${i}`,
        stageId: "stage-1",
        seed: slot.seed,
        entryRank: slot.entryRank,
        groupId: null,
        playerId: null,
        teamId: slot.teamId,
        createdAt: new Date(0),
      })),
    );
    // Rating order deliberately contradicts the qualification order.
    teamFindMany.mockResolvedValue([
      teamRow("ta", 1, 2000),
      teamRow("tb", 2, 1900),
      teamRow("tc", 3, 1800),
      teamRow("td", 4, 1700),
    ]);
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };
    roundCount.mockResolvedValue(0);
  }

  function createdTeamPairs() {
    return txTeamPairingCreate.mock.calls
      .map((c) => (c[0] as { data: Record<string, unknown> }).data)
      .filter((tp) => tp.awayTeamId !== null)
      .map((tp) => [tp.homeTeamId, tp.awayTeamId].sort().join("-"))
      .sort();
  }

  test("the team bracket follows StageSlot.teamId seed order, not koSeedingMethod", async () => {
    // td qualified first, ta last: 1v4 must be td-ta and 2v3 tb-tc.
    teamKoPipeline([
      { seed: 1, teamId: "td", entryRank: 1 },
      { seed: 2, teamId: "tb", entryRank: 2 },
      { seed: 3, teamId: "tc", entryRank: 3 },
      { seed: 4, teamId: "ta", entryRank: 4 },
    ]);

    const res = await callPost();

    expect(res.status).toBe(201);
    // Continuous global numbering: the bracket opens at round 4.
    expect(createdRounds()[0]).toMatchObject({
      roundNumber: 4,
      stageId: "stage-1",
      koBracketType: "WINNER",
      koRoundIndex: 0,
    });
    expect(createdTeamPairs()).toEqual(["ta-td", "tb-tc"]);
    // Board pairings for both matches (2 boards each).
    expect(txBoardPairingCreate).toHaveBeenCalledTimes(4);
    // 4 qualifiers → 2 bracket rounds, derived from the cut size.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { koTotalRounds: 2 },
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-1" },
      data: { status: "ACTIVE" },
    });
  });

  test("only the bracket's own matches balance home/away", async () => {
    teamKoPipeline([
      { seed: 1, teamId: "td", entryRank: 1 },
      { seed: 2, teamId: "tb", entryRank: 2 },
      { seed: 3, teamId: "tc", entryRank: 3 },
      { seed: 4, teamId: "ta", entryRank: 4 },
    ]);
    await callPost();
    expect(teamPairingFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          round: { tournamentId: "t1", stageId: "stage-1" },
        }),
      }),
    );
  });

  test("teams that did not qualify never appear in the bracket", async () => {
    teamKoPipeline([
      { seed: 1, teamId: "ta", entryRank: 1 },
      { seed: 2, teamId: "tb", entryRank: 2 },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdTeamPairs()).toEqual(["ta-tb"]);
  });
});

describe("knockout completion also completes the stage", () => {
  test("decided bracket → tournament COMPLETED and stage COMPLETED", async () => {
    const ko = {
      ...rrTournament,
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      rounds: 0,
      koTotalRounds: 1,
    };
    tournamentFindUnique.mockResolvedValue(ko);
    stageFindMany.mockResolvedValue([
      { ...stageRowFor(ko), pairingSystem: "KNOCKOUT", status: "ACTIVE", rounds: 0 },
    ]);
    playerFindMany.mockResolvedValue([player("p1", 1, 2000), player("p2", 2, 1900)]);
    // Completed final: one decided match → a single advancer → tournament over.
    lastPairedRound = { id: "r1", roundNumber: 1, status: "COMPLETED" };
    completedKoRound = {
      id: "r1",
      roundNumber: 1,
      status: "COMPLETED",
      koBracketType: "WINNER",
      koRoundIndex: 0,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koManualResolutions: null,
      pairings: [
        {
          whitePlayerId: "p1",
          blackPlayerId: "p2",
          result: "WHITE_WIN",
          koBracketSlot: 1,
          koMatchNumber: 1,
        },
      ],
    };

    const res = await callPost();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Tournament completed" });
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: MOCK_STAGE_ID },
      data: { status: "COMPLETED" },
    });
  });

  test("a NON-terminal KO stage completes the stage only — the tournament stays IN_PROGRESS", async () => {
    // Groups → KO → Platzierungsrunde: the KO stage being decided is a stage
    // event, not the end of the event. Completing the tournament here would
    // dead-end the pipeline (POST /rounds refuses a COMPLETED tournament, so the
    // remaining stages could never be played).
    const ko = {
      ...rrTournament,
      type: "KNOCKOUT",
      status: "IN_PROGRESS",
      rounds: 0,
      koTotalRounds: 1,
    };
    tournamentFindUnique.mockResolvedValue(ko);
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(ko),
        id: "stage-0",
        index: 0,
        pairingSystem: "KNOCKOUT",
        status: "ACTIVE",
        rounds: 0,
        transitionRule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      {
        ...stageRowFor(ko),
        id: "stage-1",
        index: 1,
        pairingSystem: "KNOCKOUT",
        status: "PENDING",
        rounds: 0,
        transitionRule: null,
      },
    ]);
    playerFindMany.mockResolvedValue([player("p1", 1, 2000), player("p2", 2, 1900)]);
    lastPairedRound = { id: "r1", roundNumber: 1, status: "COMPLETED" };
    completedKoRound = {
      id: "r1",
      roundNumber: 1,
      status: "COMPLETED",
      koBracketType: "WINNER",
      koRoundIndex: 0,
      koTiebreakStage: null,
      koParentRoundNumber: null,
      koManualResolutions: null,
      pairings: [
        {
          whitePlayerId: "p1",
          blackPlayerId: "p2",
          result: "WHITE_WIN",
          koBracketSlot: 1,
          koMatchNumber: 1,
        },
      ],
    };
    // The KO stage's own bracket is not "complete" per the engine until the
    // tournament/stage flag is set, so the transition-pending guard lets us in.
    roundFindMany.mockResolvedValue([]);
    // Multi-stage KO derives "is this the bracket's first round" from the stage's
    // own round count, not from roundNumber === 1: round 1 already exists.
    roundCount.mockResolvedValue(1);

    const res = await callPost();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: "STAGE_COMPLETED", stageId: "stage-0" });
    expect(tournamentUpdate).not.toHaveBeenCalledWith({
      where: { id: "t1" },
      data: expect.objectContaining({ status: "COMPLETED" }),
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-0" },
      data: { status: "COMPLETED" },
    });
  });
});

/**
 * Placement-bracket generation (Phase 6 of docs/plans/multi-stage-pipeline.md
 * §Placement bracket). The pure engine has its own suites; what is pinned here is
 * the ROUTE wiring: rounds are stamped exactly like KO rounds
 * (`koBracketType = "PLACEMENT"` + `koRoundIndex`), the pairings carry
 * `koBracketSlot`, and a finished bracket completes the stage (and the tournament
 * when it is terminal) instead of dead-ending.
 */
describe("PLACEMENT_BRACKET generation", () => {
  const swissToPlacement = {
    ...rrTournament,
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: 6,
  };

  const EIGHT = ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8"];

  function placementStage(overrides: Record<string, unknown> = {}) {
    return {
      ...stageRowFor(swissToPlacement),
      id: "stage-1",
      index: 1,
      name: "Platzierungsrunde",
      pairingSystem: "PLACEMENT_BRACKET",
      status: "PENDING",
      rounds: 0,
      config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" },
      transitionRule: null,
      ...overrides,
    };
  }

  /** Swiss qualifier (closed) → placement stage (the one being played). */
  function pipeline(placementOverrides: Record<string, unknown> = {}) {
    tournamentFindUnique.mockResolvedValue({ ...swissToPlacement });
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(swissToPlacement),
        id: "stage-0",
        index: 0,
        pairingSystem: "SWISS",
        status: "COMPLETED",
        rounds: 3,
        transitionRule: {
          kind: "TOP_K",
          k: 8,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
      placementStage(placementOverrides),
    ]);
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };
  }

  function roster(ids = EIGHT) {
    stageSlotFindMany.mockResolvedValue(
      ids.map((playerId, i) => ({
        id: `slot-${i}`,
        stageId: "stage-1",
        seed: i + 1,
        entryRank: i + 1,
        groupId: null,
        playerId,
        teamId: null,
      })),
    );
  }

  /**
   * DB rows for `count` complete placement rounds, white always winning — built
   * through the real engine so the reconstruction under test is fed exactly what
   * it would see in production.
   */
  async function playedPlacementRounds(count: number) {
    const { generatePlacementRound1, generatePlacementNextRound } = await import(
      "@/lib/knockout"
    );
    const rows: Array<Record<string, unknown>> = [];
    let plan = generatePlacementRound1(EIGHT);
    for (let r = 0; r < count; r++) {
      const pairings = plan.matches
        .filter((m) => m.kind !== "EMPTY")
        .map((m) => ({
          koBracketSlot: m.slotNumber,
          koMatchNumber: 1,
          whitePlayerId: m.playerAId ?? m.playerBId!,
          blackPlayerId: m.kind === "BYE" ? null : m.playerBId,
          result: m.kind === "BYE" ? "BYE" : "WHITE_WIN",
        }));
      rows.push({
        id: `pr${r + 1}`,
        roundNumber: 4 + r,
        status: "COMPLETED",
        koRoundIndex: r,
        koManualResolutions: null,
        pairings,
      });
      if (r < count - 1) {
        plan = generatePlacementNextRound(
          plan,
          pairings
            .filter((p) => p.blackPlayerId !== null)
            .map((p) => ({ slotNumber: p.koBracketSlot!, winnerId: p.whitePlayerId })),
        );
      }
    }
    return rows;
  }

  test("round 1 is stamped like a KO round and carries the place-range labels", async () => {
    pipeline();
    roster();
    roundFindMany.mockResolvedValue([]);

    const res = await callPost();

    expect(res.status).toBe(201);
    const round = createdRounds()[0];
    expect(round).toMatchObject({
      roundNumber: 4,
      status: "PAIRED",
      stageId: "stage-1",
      koBracketType: "PLACEMENT",
      koRoundIndex: 0,
    });

    // Eight players → four real matches, every one carrying its bracket slot.
    const pairings = txPairingCreate.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown> }).data,
    );
    expect(pairings).toHaveLength(4);
    expect(pairings.map((p) => p.koBracketSlot)).toEqual([1, 2, 3, 4]);
    expect(pairings.every((p) => p.blackPlayerId !== null)).toBe(true);

    const body = res.body as { placement: Record<string, unknown> };
    expect(body.placement).toMatchObject({
      roundIndex: 0,
      totalRounds: 3,
      bracketSize: 8,
      playerCount: 8,
    });
    // Round 1 of eight is still one open 1–8 range.
    expect(body.placement.labels).toEqual(
      [1, 2, 3, 4].map((slotNumber) => ({
        slotNumber,
        label: { type: "placement", placeFrom: 1, placeTo: 8, key: "placeRange" },
      })),
    );
  });

  test("round 2 splits winners and losers into their half-ranges", async () => {
    pipeline();
    roster();
    roundFindMany.mockResolvedValue(await playedPlacementRounds(1));
    lastPairedRound = { id: "pr1", roundNumber: 4, status: "COMPLETED" };

    const res = await callPost();

    expect(res.status).toBe(201);
    expect(createdRounds()[0]).toMatchObject({
      roundNumber: 5,
      koBracketType: "PLACEMENT",
      koRoundIndex: 1,
    });
    const body = res.body as { placement: { labels: Array<{ label: { placeFrom: number } }> } };
    expect(body.placement.labels.map((l) => l.label.placeFrom)).toEqual([1, 1, 5, 5]);
  });

  test("a decided bracket completes the stage AND the tournament (terminal stage)", async () => {
    pipeline();
    roster();
    roundFindMany.mockResolvedValue(await playedPlacementRounds(3));
    lastPairedRound = { id: "pr3", roundNumber: 6, status: "COMPLETED" };

    const res = await callPost();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Tournament completed" });
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-1" },
      data: { status: "COMPLETED" },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("a team roster on a placement stage is a typed 409, never a silent bracket", async () => {
    pipeline();
    stageSlotFindMany.mockResolvedValue([
      { id: "s0", stageId: "stage-1", seed: 1, entryRank: 1, groupId: null, playerId: null, teamId: "team-a" },
      { id: "s1", stageId: "stage-1", seed: 2, entryRank: 2, groupId: null, playerId: null, teamId: "team-b" },
    ]);
    roundFindMany.mockResolvedValue([]);

    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_TEAM_PLACEMENT_UNSUPPORTED",
      error: "teamPlacementNotSupported",
      block: { code: "STAGE_ROSTER_UNUSABLE", overridable: false },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test('nonPow2 "REJECT" refuses a non-power-of-two roster with the engine\'s own key', async () => {
    pipeline({ config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" } });
    roster(["q1", "q2", "q3", "q4", "q5"]);
    roundFindMany.mockResolvedValue([]);

    const res = await callPost();

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      code: "PLACEMENT_PLACEMENT_NON_POWER_OF_TWO",
      error: "placementBracketNonPowerOfTwo",
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("a padded bracket writes bye rows for the phantom pairs", async () => {
    pipeline();
    roster(["q1", "q2", "q3", "q4", "q5"]);
    roundFindMany.mockResolvedValue([]);

    const res = await callPost();

    expect(res.status).toBe(201);
    const pairings = txPairingCreate.mock.calls.map(
      (c) => (c[0] as { data: Record<string, unknown> }).data,
    );
    // 5 → padded to 8: the three phantom slots pair with seeds 1, 2 and 3, so
    // those get byes and only seeds 4 vs 5 actually play.
    expect(pairings.filter((p) => p.blackPlayerId === null)).toHaveLength(3);
    expect(pairings.filter((p) => p.blackPlayerId !== null)).toHaveLength(1);
    expect(
      pairings.filter((p) => p.blackPlayerId === null).map((p) => p.whitePlayerId),
    ).toEqual(["q1", "q2", "q3"]);
  });
});

/**
 * Playoff (Stichkampf) round-robin mini-stage — Phase 6 of
 * docs/plans/multi-stage-pipeline.md §Cut-tie semantics.
 *
 * The point of this branch is that it is ROSTER-SCOPED: a cut-fed Swiss/RR stage
 * is still a hard 409 (its generator would pair the whole field), but a playoff
 * pairs exactly the tied entrants its `StageSlot`s name — otherwise
 * `tieAtCut: "PLAYOFF"` would be a dead end.
 */
describe("playoff round-robin mini-stage generation", () => {
  const pipelineTournament = {
    ...rrTournament,
    type: "SWISS",
    status: "IN_PROGRESS",
    rounds: 6,
  };

  function playoffPipeline(slotIds = ["p4", "p5", "p6"]) {
    tournamentFindUnique.mockResolvedValue({ ...pipelineTournament });
    stageFindMany.mockResolvedValue([
      {
        ...stageRowFor(pipelineTournament),
        id: "stage-0",
        index: 0,
        pairingSystem: "SWISS",
        status: "COMPLETED",
        rounds: 3,
        transitionRule: {
          kind: "TOP_K",
          k: 4,
          seeding: "PRESERVE_RANK",
          tieAtCut: "PLAYOFF",
        },
      },
      {
        ...stageRowFor(pipelineTournament),
        id: "stage-1",
        index: 1,
        name: "Stichkampf",
        pairingSystem: "ROUND_ROBIN",
        status: "PENDING",
        rounds: 3,
        config: { pairingSystem: "ROUND_ROBIN", doubleRound: false },
        isPlayoff: true,
        parentStageId: "stage-0",
        transitionRule: {
          kind: "TOP_K",
          k: 1,
          seeding: "PRESERVE_RANK",
          tieAtCut: "TIEBREAK",
        },
      },
      {
        ...stageRowFor(pipelineTournament),
        id: "stage-2",
        index: 2,
        pairingSystem: "KNOCKOUT",
        status: "PENDING",
        rounds: 0,
        transitionRule: null,
      },
    ]);
    stageSlotFindMany.mockResolvedValue(
      slotIds.map((playerId, i) => ({
        id: `slot-${i}`,
        stageId: "stage-1",
        seed: i + 1,
        entryRank: 4,
        groupId: null,
        playerId,
        teamId: null,
      })),
    );
    lastPairedRound = { id: "r3", roundNumber: 3, status: "COMPLETED" };
  }

  test("plays one Berger cycle over the tied entrants, on continuous round numbers", async () => {
    playoffPipeline();

    const res = await callPost();

    expect(res.status).toBe(201);
    const rounds = createdRounds();
    // 3 entrants → 3 rounds (odd field, one bye each round), numbered 4..6.
    expect(rounds.map((r) => r.roundNumber)).toEqual([4, 5, 6]);
    expect(rounds.every((r) => r.stageId === "stage-1")).toBe(true);
    // Not a bracket: no KO stamping.
    expect(rounds.every((r) => r.koBracketType === undefined)).toBe(true);
  });

  test("pairs ONLY the stage's roster, never the tournament's field", async () => {
    playoffPipeline();
    // The whole field is much larger — and irrelevant here.
    playerFindMany.mockResolvedValue([
      player("p1", 1, 2000),
      player("p2", 2, 1950),
      player("p3", 3, 1900),
      player("p4", 4, 1850),
      player("p5", 5, 1800),
      player("p6", 6, 1750),
      player("p7", 7, 1700),
    ]);

    await callPost();

    const involved = new Set(
      txPairingCreate.mock.calls.flatMap((c) => {
        const data = (c[0] as { data: Record<string, unknown> }).data;
        return [data.whitePlayerId, data.blackPlayerId].filter(Boolean) as string[];
      }),
    );
    expect([...involved].sort()).toEqual(["p4", "p5", "p6"]);
  });

  test("mirrors the schedule length onto the stage and never onto Tournament.rounds", async () => {
    playoffPipeline();
    await callPost();

    // The stage was authored with the right length already (`playoffStageDraft`),
    // so `markStageActive` only has the status left to write.
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: "stage-1" },
      data: { status: "ACTIVE" },
    });
    // Multi-stage: `Tournament.rounds` is the whole pipeline's length.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  test("refuses to regenerate once the cycle exists", async () => {
    playoffPipeline();
    // One round of the cycle is already paired but nothing is COMPLETED yet, so
    // neither the transition guard nor the stage round limit fires — the branch's
    // own "already generated" check has to.
    roundCount.mockImplementation(async (args?: unknown) => {
      const status = (args as { where?: { status?: unknown } } | undefined)?.where
        ?.status;
      return status === "COMPLETED" ? 0 : 1;
    });

    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "roundRobinAlreadyGenerated",
      code: "SCHEDULE_ALREADY_GENERATED",
      block: { code: "SCHEDULE_ALREADY_GENERATED" },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("an unmaterialized playoff roster is EMPTY_ROSTER, not a 2-player cycle", async () => {
    playoffPipeline([]);
    const res = await callPost();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_EMPTY_ROSTER",
      error: "stageEmptyRoster",
      block: { code: "STAGE_ROSTER_UNUSABLE", overridable: false },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });
});

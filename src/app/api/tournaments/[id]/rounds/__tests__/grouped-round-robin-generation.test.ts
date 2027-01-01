/**
 * Grouped round-robin generation in POST /api/tournaments/[id]/rounds
 * (Phase 5 — docs/plans/multi-stage-pipeline.md §Phased PRs 5).
 *
 * A stage with `StageGroup` rows plays one Berger schedule PER GROUP, and each
 * tournament round is the union of the groups' rounds. What is pinned here is the
 * persistence glue the pure `buildGroupedRoundRobinSchedule` cannot cover:
 *
 *  - the roster is (re)built and snake-assigned inside the round transaction;
 *  - board numbers run 1..N across the whole round, groups in index order;
 *  - `Tournament.rounds` is left ALONE for a multi-stage pipeline (it is the
 *    pipeline's total) but still synced for a single-stage tournament, while
 *    `Stage.rounds` always adopts the real schedule length;
 *  - a group too small to play is a clean 400, not a 500.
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
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings: vi.fn() })),
}));

const tournamentFindUnique = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const roundFindUnique = vi.fn();
const roundCount = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const stageFindMany = vi.fn();
const stageUpdate = vi.fn();
const stageGroupFindMany = vi.fn();
const stageSlotCount = vi.fn();
const stageSlotFindMany = vi.fn();

const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txPairingCreate = vi.fn();
const txTeamPairingCreate = vi.fn();
const txBoardPairingCreate = vi.fn();
const txTournamentUpdate = vi.fn();
const txStageSlotDeleteMany = vi.fn();
const txStageSlotCreateMany = vi.fn();
const txStageSlotFindMany = vi.fn();
const txStageSlotUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    stageGroup: { findMany: (...a: unknown[]) => stageGroupFindMany(...a), count: async () => 0 },
    stageSlot: {
      count: (...a: unknown[]) => stageSlotCount(...a),
      findMany: (...a: unknown[]) => stageSlotFindMany(...a),
    },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      count: (...a: unknown[]) => roundCount(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { generationQueryRaw } from "./helpers/stage-mock";
import { withCreateMany } from "@/test/create-many-adapter";

const RR_STAGE_ID = "stage-rr";
const KO_STAGE_ID = "stage-ko";

const baseTournament = {
  id: "t1",
  type: "ROUND_ROBIN",
  status: "SETUP",
  // Pipeline total: 3 group rounds + 2 bracket rounds. The generator must NOT
  // overwrite this with its own 3.
  rounds: 5,
  replays: 1,
  rrMode: "standard",
  rrSortOrder: "rank",
  rrHostPlayerId: null as string | null,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  boardCount: 2,
  colorForHome: "WHITE",
  allBoardsSameColor: false,
  pairingEngine: "BBP_PAIRINGS",
  pairingAlgorithm: "DUTCH",
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "KEEP",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  chess960: false,
};

function stageRow(
  overrides: Partial<{
    id: string;
    index: number;
    pairingSystem: string;
    status: string;
    rounds: number;
    transitionRule: unknown;
  }>,
) {
  return {
    id: RR_STAGE_ID,
    tournamentId: "t1",
    index: 0,
    name: "Gruppenphase",
    pairingSystem: "ROUND_ROBIN",
    status: "PENDING",
    rounds: 3,
    config: { pairingSystem: "ROUND_ROBIN", groupCount: 2 },
    transitionRule: {
      kind: "TOP_K_PER_GROUP",
      k: 2,
      seeding: "CROSS_GROUP_SNAKE",
      tieAtCut: "TIEBREAK",
    },
    isPlayoff: false,
    parentStageId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

/** Two-stage pipeline: grouped RR (ACTIVE-to-be) → KO. */
function pipeline() {
  return [
    stageRow({}),
    stageRow({
      id: KO_STAGE_ID,
      index: 1,
      pairingSystem: "KNOCKOUT",
      status: "PENDING",
      rounds: 2,
      transitionRule: null,
    }),
  ];
}

function groups(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `g${i}`,
    stageId: RR_STAGE_ID,
    index: i,
    label: `Gruppe ${String.fromCharCode(65 + i)}`,
  }));
}

function player(id: string, startingRank: number, rating = 1500) {
  return {
    id,
    startingRank,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    group: null,
  };
}

function team(id: string, startingRank: number) {
  return {
    id,
    name: id.toUpperCase(),
    startingRank,
    members: [
      { boardNumber: 1, player: { id: `${id}-b1`, ratingNational: 1500, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null } },
      { boardNumber: 2, player: { id: `${id}-b2`, ratingNational: 1400, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null } },
    ],
  };
}

const createdRounds = () =>
  txRoundCreate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
const createdPairings = () =>
  txPairingCreate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
const createdTeamPairings = () =>
  txTeamPairingCreate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...baseTournament });
  stageFindMany.mockImplementation(async () => pipeline());
  stageGroupFindMany.mockImplementation(async () => groups(2));
  stageSlotCount.mockResolvedValue(0);
  stageSlotFindMany.mockResolvedValue([]);
  roundFindFirst.mockResolvedValue(null);
  roundFindMany.mockResolvedValue([]);
  roundCount.mockResolvedValue(0);
  excludedRoundFindMany.mockResolvedValue([]);
  forbiddenPairFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([
    player("p1", 1),
    player("p2", 2),
    player("p3", 3),
    player("p4", 4),
    player("p5", 5),
    player("p6", 6),
    player("p7", 7),
    player("p8", 8),
  ]);
  teamFindMany.mockResolvedValue([team("ta", 1), team("tb", 2), team("tc", 3), team("td", 4)]);

  let roundSeq = 0;
  txRoundCreate.mockImplementation(async (args: unknown) => {
    const data = (args as { data: Record<string, unknown> }).data;
    roundSeq += 1;
    return { id: `r${roundSeq}`, roundNumber: data.roundNumber, status: data.status };
  });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  txTeamPairingCreate.mockImplementation(async () => ({ id: `tp${txTeamPairingCreate.mock.calls.length}` }));
  txBoardPairingCreate.mockResolvedValue({ id: "bp" });
  txStageSlotDeleteMany.mockResolvedValue({ count: 0 });
  txStageSlotCreateMany.mockResolvedValue({ count: 0 });
  txStageSlotFindMany.mockResolvedValue([]);
  txStageSlotUpdate.mockResolvedValue({});

  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The participant re-read of round-1 generation (markStageActive, R2)
      // answers what the prelude snapshot read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: { update: stageUpdate },
      stageSlot: {
        count: stageSlotCount,
        deleteMany: txStageSlotDeleteMany,
        createMany: txStageSlotCreateMany,
        findMany: txStageSlotFindMany,
        update: txStageSlotUpdate,
      },
      round: { create: txRoundCreate, deleteMany: vi.fn(), update: vi.fn() },
      pairing: { create: txPairingCreate, deleteMany: vi.fn(), findMany: vi.fn(async () => []) },
      teamPairing: { create: txTeamPairingCreate, findMany: vi.fn(async () => []), count: vi.fn(async () => 0) },
      boardPairing: { create: txBoardPairingCreate },
      tournament: { update: txTournamentUpdate },
    })),
  );
  roundFindUnique.mockResolvedValue({ id: "r1", roundNumber: 1, status: "PAIRED", pairings: [] });
});

function callPost() {
  return import("../route").then(({ POST }) =>
    POST(new Request("http://x/api/tournaments/t1/rounds", { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    }) as Promise<{ body: unknown; status: number }>,
  );
}

describe("grouped ROUND_ROBIN generation", () => {
  // N2: the pre-R1 sort check must know the stage is grouped (the grouped
  // branch applies rrSortOrder even for rrMode scheveningen/simultaneous).
  test("the sort check is told the active stage is grouped", async () => {
    const { checkPairingOrder } = await import("@/lib/pairing/preflight-sort-check");
    await callPost();
    expect(vi.mocked(checkPairingOrder).mock.calls[0][4]).toMatchObject({ grouped: true });
  });

  test("8 players in 2 groups: 3 rounds, 4 boards each, no cross-group pairing", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);

    const rounds = createdRounds();
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    expect(rounds.every((r) => r.stageId === RR_STAGE_ID && r.status === "PAIRED")).toBe(true);

    const pairings = createdPairings();
    expect(pairings).toHaveLength(12); // 3 rounds x 2 groups x 2 boards

    // Snake over seeds 1..8 with 2 groups: A={p1,p4,p5,p8}, B={p2,p3,p6,p7}.
    const groupA = new Set(["p1", "p4", "p5", "p8"]);
    for (const p of pairings) {
      const white = p.whitePlayerId as string;
      const black = p.blackPlayerId as string;
      expect(groupA.has(white)).toBe(groupA.has(black));
    }
  });

  test("board numbers restart at 1 each round and cover the whole round", async () => {
    await callPost();
    const byRound = new Map<string, number[]>();
    for (const p of createdPairings()) {
      const key = p.roundId as string;
      byRound.set(key, [...(byRound.get(key) ?? []), p.boardNumber as number]);
    }
    expect([...byRound.values()]).toEqual([
      [1, 2, 3, 4],
      [1, 2, 3, 4],
      [1, 2, 3, 4],
    ]);
  });

  test("every entrant meets each group-mate exactly once", async () => {
    await callPost();
    const met = new Map<string, string[]>();
    for (const p of createdPairings()) {
      const w = p.whitePlayerId as string;
      const b = p.blackPlayerId as string;
      met.set(w, [...(met.get(w) ?? []), b]);
      met.set(b, [...(met.get(b) ?? []), w]);
    }
    expect(met.size).toBe(8);
    for (const opponents of met.values()) {
      expect(opponents).toHaveLength(3);
      expect(new Set(opponents).size).toBe(3);
    }
  });

  test("the roster is rebuilt in seed order and snake-assigned, inside the round transaction", async () => {
    txStageSlotFindMany.mockResolvedValue(
      ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id, i) => ({
        id: `slot-${i + 1}`,
        groupId: null,
      })),
    );

    await callPost();

    expect(txStageSlotDeleteMany).toHaveBeenCalledWith({ where: { stageId: RR_STAGE_ID } });
    expect(txStageSlotCreateMany).toHaveBeenCalledWith({
      data: [
        { stageId: RR_STAGE_ID, seed: 1, playerId: "p1" },
        { stageId: RR_STAGE_ID, seed: 2, playerId: "p2" },
        { stageId: RR_STAGE_ID, seed: 3, playerId: "p3" },
        { stageId: RR_STAGE_ID, seed: 4, playerId: "p4" },
        { stageId: RR_STAGE_ID, seed: 5, playerId: "p5" },
        { stageId: RR_STAGE_ID, seed: 6, playerId: "p6" },
        { stageId: RR_STAGE_ID, seed: 7, playerId: "p7" },
        { stageId: RR_STAGE_ID, seed: 8, playerId: "p8" },
      ],
    });
    // Snake with 2 groups: A B B A A B B A.
    expect(
      txStageSlotUpdate.mock.calls.map((c) => (c[0] as { data: { groupId: string } }).data.groupId),
    ).toEqual(["g0", "g1", "g1", "g0", "g0", "g1", "g1", "g0"]);
  });

  test("a cut-fed round-robin stage is refused before any roster is touched", async () => {
    // Any slot carrying `entryRank` means this stage was fed by a transition.
    // Roster-scoped Swiss/RR generation is a later phase, so the prelude's
    // STAGE_SYSTEM_NOT_WIRED guard rejects it — and `replaceStageSlots` is the
    // second line of defense if that guard is ever relaxed.
    stageSlotCount.mockResolvedValue(8);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_SYSTEM_NOT_WIRED",
      block: { code: "STAGE_SYSTEM_NOT_WIRED" },
    });
    expect(txStageSlotDeleteMany).not.toHaveBeenCalled();
  });

  test("Tournament.rounds is NOT clobbered in a multi-stage pipeline", async () => {
    await callPost();
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS" },
    });
    // The STAGE adopts the real schedule length instead.
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: RR_STAGE_ID },
      data: { status: "ACTIVE" },
    });
  });

  test("a single-stage grouped tournament still syncs Tournament.rounds", async () => {
    // Only stage 0 exists → `isMultiStage` is false, so the classic
    // "rewrite Tournament.rounds from the schedule" behavior applies.
    stageFindMany.mockImplementation(async () => [
      stageRow({ rounds: 0, transitionRule: null }),
    ]);
    await callPost();
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: 3, status: "IN_PROGRESS" },
    });
    expect(stageUpdate).toHaveBeenCalledWith({
      where: { id: RR_STAGE_ID },
      data: { status: "ACTIVE", rounds: 3 },
    });
  });

  test("odd-sized groups get one bye row per round carrying the pointsForBye result", async () => {
    // 6 players over 2 groups (snake A B B A A B) → two groups of 3, so every
    // round has one bye per group.
    playerFindMany.mockResolvedValue([
      player("p1", 1),
      player("p2", 2),
      player("p3", 3),
      player("p4", 4),
      player("p5", 5),
      player("p6", 6),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds()).toHaveLength(3);
    const byes = createdPairings().filter((p) => p.blackPlayerId === null);
    expect(byes).toHaveLength(6); // 3 rounds x 2 groups
    expect(byes.every((p) => p.result === "BYE")).toBe(true);
    // Each of the six players sits out exactly once.
    expect(new Set(byes.map((p) => p.whitePlayerId)).size).toBe(6);
  });

  test("a group left with a single entrant is a clean 400, not a 500", async () => {
    // 3 players over 2 groups (snake A B B) → group A has one entrant.
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2), player("p3", 3)]);
    const res = await callPost();
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "STAGE_GROUP_TOO_SMALL" });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("double round-robin doubles the grouped schedule", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, replays: 2, rounds: 8 });
    await callPost();
    expect(createdRounds().map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test("an ungrouped round-robin stage takes the classic single-schedule path", async () => {
    stageGroupFindMany.mockImplementation(async () => []);
    stageFindMany.mockImplementation(async () => [stageRow({ rounds: 0, transitionRule: null })]);
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2), player("p3", 3), player("p4", 4)]);
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(txStageSlotCreateMany).not.toHaveBeenCalled();
    expect(createdRounds()).toHaveLength(3);
  });
});

describe("grouped RR_TEAM generation", () => {
  beforeEach(() => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, type: "RR_TEAM", rounds: 3 });
    stageFindMany.mockImplementation(async () => [
      stageRow({ pairingSystem: "RR_TEAM", rounds: 1 }),
      stageRow({
        id: KO_STAGE_ID,
        index: 1,
        pairingSystem: "KNOCKOUT_TEAM",
        rounds: 1,
        transitionRule: null,
      }),
    ]);
  });

  test("4 teams in 2 groups play one round of two team matches", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds().map((r) => r.roundNumber)).toEqual([1]);
    const matches = createdTeamPairings();
    expect(matches).toHaveLength(2);
    // Snake over seeds 1..4 with 2 groups: A={ta,td}, B={tb,tc}.
    const pairs = matches.map((m) => [m.homeTeamId, m.awayTeamId].sort());
    expect(pairs).toEqual([
      ["ta", "td"],
      ["tb", "tc"],
    ]);
    // Two boards per match.
    expect(txBoardPairingCreate).toHaveBeenCalledTimes(4);
  });

  test("the team roster is seeded onto StageSlot.teamId", async () => {
    txStageSlotFindMany.mockResolvedValue(
      [1, 2, 3, 4].map((i) => ({ id: `slot-${i}`, groupId: null })),
    );
    await callPost();
    expect(txStageSlotCreateMany).toHaveBeenCalledWith({
      data: [
        { stageId: RR_STAGE_ID, seed: 1, teamId: "ta" },
        { stageId: RR_STAGE_ID, seed: 2, teamId: "tb" },
        { stageId: RR_STAGE_ID, seed: 3, teamId: "tc" },
        { stageId: RR_STAGE_ID, seed: 4, teamId: "td" },
      ],
    });
    expect(
      txStageSlotUpdate.mock.calls.map((c) => (c[0] as { data: { groupId: string } }).data.groupId),
    ).toEqual(["g0", "g1", "g1", "g0"]);
  });

  test("Tournament.rounds stays the pipeline total for a team pipeline too", async () => {
    await callPost();
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  // Team leagues, Phase 3 review finding 15: draw numbers and schedule
  // options fix one table's Berger positions; a grouped stage would ignore
  // them silently — refused, explained, nothing written.
  test("draw numbers on a grouped stage: explained 409 SCHEDULE_OPTIONS_GROUPED_STAGE, no round", async () => {
    teamFindMany.mockResolvedValue([
      { ...team("ta", 1), drawNumber: 2 },
      team("tb", 2),
      team("tc", 3),
      team("td", 4),
    ]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("SCHEDULE_OPTIONS_GROUPED_STAGE");
    expect(createdRounds()).toEqual([]);
  });

  test("schedule options on a grouped stage: refused the same way", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, type: "RR_TEAM", rounds: 3, scheduleSwapHomeAway: true });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { code?: string }).code).toBe("SCHEDULE_OPTIONS_GROUPED_STAGE");
  });
});


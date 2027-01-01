/**
 * ROUND_ROBIN (standard / manual / scheveningen / simultaneous) and WAM
 * branches of POST /api/tournaments/[id]/rounds. These branches had ZERO
 * route-level tests. The schedule generators themselves are pure and deeply
 * tested in src/lib/pairing / src/lib/wam — here we pin the persistence glue:
 * which rows get created, bye-result mapping, tournament.rounds/status
 * updates, and the branch-specific guards.
 *
 * NOTE: round-sequence/color conformance to the FIDE Berger tables is pinned
 * in src/lib/pairing/__tests__/round-robin-berger.test.ts (RISK-005, fixed);
 * these tests assert the persistence glue, plus "home = White" once below.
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
  requireTournamentReadAccess: vi.fn(),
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
vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: vi.fn(() => ({})),
}));
vi.mock("@/lib/pairing/preflight-validation", () => ({
  validatePairingInput: vi.fn(() => null),
  formatPreflightError: vi.fn(() => ({ error: "preflight" })),
}));
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
vi.mock("@/lib/pairing/rating-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/rating-snapshot")>()),
  snapshotTournamentRatings: vi.fn(async () => undefined),
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings })),
}));

const tournamentFindUnique = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const roundFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txPairingCreate = vi.fn();
const txTournamentUpdate = vi.fn();

const stageFindMany = vi.fn();
const stageUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    // Grouped round-robin stages (Phase 5): a classic tournament has none, so
    // every spec in this file resolves to the ungrouped generator.
    stageGroup: { findMany: vi.fn(async () => []), count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      // Rounds paired by another system (a converted round robin): none here.
      count: vi.fn(async () => 0),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { MOCK_STAGE_ID, wireStageMirror, generationQueryRaw } from "./helpers/stage-mock";
import { createAutoBackup } from "@/lib/backup";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const baseTournament = {
  id: "t1",
  type: "ROUND_ROBIN",
  status: "SETUP",
  rounds: 7,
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
};

function player(id: string, startingRank: number, rating = 1500, group: string | null = null) {
  return {
    id,
    startingRank,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    group,
  };
}

/** All pairing.create data payloads, in call order. */
function createdPairings() {
  return txPairingCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
}

function createdRounds() {
  return txRoundCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({
    session: { user: { id: "u1" } },
    tournament: { id: "t1", createdById: "u1" },
    access: { kind: "OWNER" },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...baseTournament });
  // No rounds yet → nextRoundNumber = 1.
  roundFindFirst.mockResolvedValue(null);
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([
    player("p1", 1),
    player("p2", 2),
    player("p3", 3),
    player("p4", 4),
  ]);
  forbiddenPairFindMany.mockResolvedValue([]);
  let roundSeq = 0;
  txRoundCreate.mockImplementation(async (args: unknown) => {
    const data = (args as { data: Record<string, unknown> }).data;
    roundSeq += 1;
    return { id: `r${roundSeq}`, roundNumber: data.roundNumber, status: data.status };
  });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The participant re-read of round-1 generation (markStageActive, R2)
      // answers what the prelude snapshot read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: { update: stageUpdate },
      round: { create: txRoundCreate, deleteMany: vi.fn(), update: vi.fn() },
      pairing: { create: txPairingCreate, deleteMany: vi.fn() },
      tournament: { update: txTournamentUpdate },
    }))
  );
  roundFindUnique.mockResolvedValue({ id: "r1", roundNumber: 1, status: "PAIRED", pairings: [] });
});

function callPost() {
  return import("../route").then(({ POST }) =>
    POST(new Request("http://x/api/tournaments/t1/rounds", { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    }) as Promise<{ body: unknown; status: number }>
  );
}

describe("ROUND_ROBIN standard", () => {
  test("4 players: generates the FULL 3-round schedule in one shot, each pair meets exactly once", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);

    const rounds = createdRounds();
    expect(rounds.map((r) => r.roundNumber).sort()).toEqual([1, 2, 3]);
    expect(rounds.every((r) => r.status === "PAIRED" && r.tournamentId === "t1")).toBe(true);

    const pairings = createdPairings();
    expect(pairings).toHaveLength(6); // 3 rounds × 2 boards
    // Unordered matchup multiset: every pair exactly once (the Berger
    // sequence itself is pinned in round-robin-berger.test.ts).
    const keys = pairings
      .map((p) => [p.whitePlayerId, p.blackPlayerId].sort().join("-"))
      .sort();
    expect(keys).toEqual(["p1-p2", "p1-p3", "p1-p4", "p2-p3", "p2-p4", "p3-p4"]);
    expect(pairings.every((p) => p.result === "NOT_PLAYED")).toBe(true);
    // home = White: the first board of round 1 is 1-4 with number 1 White
    // (FIDE Berger table, RISK-005 / FINDING-01).
    expect(pairings[0]).toMatchObject({ whitePlayerId: "p1", blackPlayerId: "p4", boardNumber: 1 });
    expect(pairings[1]).toMatchObject({ whitePlayerId: "p2", blackPlayerId: "p3", boardNumber: 2 });

    // tournament.rounds corrected to the schedule length + status transition.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: 3, status: "IN_PROGRESS" },
    });

    // Response is the created-rounds array.
    expect(res.body).toEqual([
      { id: "r1", roundNumber: expect.any(Number), status: "PAIRED" },
      { id: "r2", roundNumber: expect.any(Number), status: "PAIRED" },
      { id: "r3", roundNumber: expect.any(Number), status: "PAIRED" },
    ]);
  });

  test("odd field (3 players): one bye row per round carrying the pointsForBye result", async () => {
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2), player("p3", 3)]);
    const res = await callPost();
    expect(res.status).toBe(201);

    const pairings = createdPairings();
    const byes = pairings.filter((p) => p.blackPlayerId === null);
    const games = pairings.filter((p) => p.blackPlayerId !== null);
    expect(byes).toHaveLength(3); // one per round
    expect(byes.every((b) => b.result === "BYE")).toBe(true); // pointsForBye = 1
    // Each player sits out exactly once.
    expect(byes.map((b) => b.whitePlayerId).sort()).toEqual(["p1", "p2", "p3"]);
    expect(games).toHaveLength(3);
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: 3, status: "IN_PROGRESS" },
    });
  });

  test("pointsForBye = 0.5 maps bye rows to HALF_POINT_BYE", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, pointsForBye: 0.5 });
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2), player("p3", 3)]);
    await callPost();
    const byes = createdPairings().filter((p) => p.blackPlayerId === null);
    expect(byes).toHaveLength(3);
    expect(byes.every((b) => b.result === "HALF_POINT_BYE")).toBe(true);
  });

  test("fewer than 3 players → 409 NOT_ENOUGH_PARTICIPANTS (minThreePlayersForRoundRobin)", async () => {
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2)]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("minThreePlayersForRoundRobin");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "NOT_ENOUGH_PARTICIPANTS", overridable: false });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("second generate (a round already exists) → 409 SCHEDULE_ALREADY_GENERATED, before any backup", async () => {
    // Schedule exists (rounds=3), R1 completed → nextRoundNumber = 2, which
    // passes the shared rounds-limit guard and must hit the RR-specific one.
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rounds: 3 });
    roundFindFirst.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (
        typeof where.status === "object" &&
        where.status !== null &&
        "notIn" in (where.status as object)
      ) {
        return null; // all completed
      }
      return { roundNumber: 1 };
    });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "roundRobinAlreadyGenerated",
      code: "SCHEDULE_ALREADY_GENERATED",
      block: { code: "SCHEDULE_ALREADY_GENERATED", overridable: false, ack: null },
    });
    // Answered by the shared readiness guards, before the auto-backup.
    expect(vi.mocked(createAutoBackup)).not.toHaveBeenCalled();
  });

  test("rrSortOrder=rating seeds position 1 from the highest-rated player, not startingRank", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrSortOrder: "rating" });
    playerFindMany.mockResolvedValue([
      player("p1", 1, 1500),
      player("p2", 2, 2200), // top rated → position 1
      player("p3", 3, 1800),
    ]);
    await callPost();
    const byes = createdPairings().filter((p) => p.blackPlayerId === null);
    // 3-player schedule: position with the bye in round 1 is position 1
    // (home=0, away=1). Under rating order that is p2.
    expect(byes[0].whitePlayerId).toBe("p2");
  });
});

describe("ROUND_ROBIN manual mode", () => {
  test("creates ONE empty PAIRED round per call and transitions SETUP → IN_PROGRESS", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "manual" });
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds()).toEqual([
      { roundNumber: 1, status: "PAIRED", tournamentId: "t1", stageId: MOCK_STAGE_ID, pairingSystem: "ROUND_ROBIN" },
    ]);
    expect(txPairingCreate).not.toHaveBeenCalled();
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS" },
    });
    expect(res.body).toEqual({ id: "r1", roundNumber: 1, status: "PAIRED" });
  });

  // docs/plans/arbiter-flexibility.md, Phase 3: a round robin continued by
  // hand after Swiss rounds — each new round is pre-filled with pairs who
  // have not met yet (editable), never a rematch.
  test("a round robin converted from Swiss pre-fills pairs who have not met yet", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "manual", status: "IN_PROGRESS" });
    roundFindFirst.mockResolvedValue({ id: "r2", roundNumber: 2, status: "COMPLETED" });
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
        ],
      },
      {
        roundNumber: 2,
        pairingSystem: "SWISS",
        pairings: [
          { whitePlayerId: "p3", blackPlayerId: "p1", result: "BLACK_WIN" },
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "DRAW" },
        ],
      },
    ]);
    playerFindMany.mockResolvedValue([player("p1", 1), player("p2", 2), player("p3", 3), player("p4", 4)]);
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds()).toHaveLength(1);
    const pairs = createdPairings().map((p) => [p.whitePlayerId, p.blackPlayerId].sort().join("-"));
    expect(pairs.sort()).toEqual(["p1-p4", "p2-p3"]);
    for (const p of createdPairings()) expect(p).toMatchObject({ result: "NOT_PLAYED", isManual: false });
  });

  test("a manual round robin that was never converted still starts empty", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "manual", status: "IN_PROGRESS" });
    roundFindFirst.mockResolvedValue({ id: "r1", roundNumber: 1, status: "COMPLETED" });
    roundFindMany.mockResolvedValue([
      { roundNumber: 1, pairingSystem: "ROUND_ROBIN", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }] },
    ]);
    await callPost();
    expect(txPairingCreate).not.toHaveBeenCalled();
  });

  test("manual mode skips the incomplete-round check (next empty round while R1 is IN_PROGRESS)", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...baseTournament,
      rrMode: "manual",
      status: "IN_PROGRESS",
    });
    const incompleteQuery = vi.fn();
    roundFindFirst.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (
        typeof where.status === "object" &&
        where.status !== null &&
        "notIn" in (where.status as object)
      ) {
        incompleteQuery();
        return { roundNumber: 1, status: "IN_PROGRESS" };
      }
      return { roundNumber: 1 };
    });
    const res = await callPost();
    expect(res.status).toBe(201);
    // The blocking query was never issued for manual RR mode.
    expect(incompleteQuery).not.toHaveBeenCalled();
    expect(createdRounds()[0].roundNumber).toBe(2);
  });
});

describe("ROUND_ROBIN scheveningen", () => {
  test("409 GROUPS_INCOMPLETE (playersInGroupsRequired) when one side is empty", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "scheveningen" });
    playerFindMany.mockResolvedValue([
      player("p1", 1, 1500, "A"),
      player("p2", 2, 1500, "A"),
    ]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("playersInGroupsRequired");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "GROUPS_INCOMPLETE", overridable: false });
  });

  test("409 GROUPS_INCOMPLETE (playersWithoutGroup) when players are unassigned", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "scheveningen" });
    playerFindMany.mockResolvedValue([
      player("p1", 1, 1500, "A"),
      player("p2", 2, 1500, "B"),
      player("p3", 3, 1500, null),
    ]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("playersWithoutGroup");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "GROUPS_INCOMPLETE", overridable: false });
  });

  test("2v2: every pairing is CROSS-group and tournament.rounds is set to the schedule length", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "scheveningen" });
    playerFindMany.mockResolvedValue([
      player("a1", 1, 1500, "A"),
      player("a2", 2, 1500, "A"),
      player("b1", 3, 1500, "B"),
      player("b2", 4, 1500, "B"),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const groupOf = (id: string) => (id.startsWith("a") ? "A" : "B");
    const pairings = createdPairings();
    expect(pairings.length).toBeGreaterThan(0);
    for (const p of pairings) {
      expect(groupOf(p.whitePlayerId as string)).not.toBe(
        groupOf(p.blackPlayerId as string),
      );
    }
    const roundsSet = (txTournamentUpdate.mock.calls[0][0] as {
      data: { rounds: number; status: string };
    }).data;
    expect(roundsSet.status).toBe("IN_PROGRESS");
    expect(roundsSet.rounds).toBe(createdRounds().length);
  });
});

describe("ROUND_ROBIN simultaneous", () => {
  test("409 RR_HOST_REQUIRED (hostPlayerRequired) without a configured host", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTournament, rrMode: "simultaneous" });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("hostPlayerRequired");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "RR_HOST_REQUIRED", overridable: false });
  });

  test("409 RR_HOST_REQUIRED (hostPlayerNotInTournament) when the host is not an active player", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...baseTournament,
      rrMode: "simultaneous",
      rrHostPlayerId: "ghost",
    });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("hostPlayerNotInTournament");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "RR_HOST_REQUIRED", overridable: false });
  });

  test("host plays every opponent; opponents never meet each other", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...baseTournament,
      rrMode: "simultaneous",
      rrHostPlayerId: "p1",
    });
    const res = await callPost();
    expect(res.status).toBe(201);
    const games = createdPairings().filter((p) => p.blackPlayerId !== null);
    for (const g of games) {
      expect([g.whitePlayerId, g.blackPlayerId]).toContain("p1");
    }
    const opponents = games
      .map((g) => (g.whitePlayerId === "p1" ? g.blackPlayerId : g.whitePlayerId))
      .sort();
    expect(opponents).toEqual(["p2", "p3", "p4"]);
  });
});

describe("WAM", () => {
  const wamTournament = { ...baseTournament, type: "WAM", rrMode: null };

  test("409 GROUPS_INCOMPLETE (wamPlayersNeedGroup) when any active player lacks a group", async () => {
    tournamentFindUnique.mockResolvedValue({ ...wamTournament });
    playerFindMany.mockResolvedValue([
      { id: "p1", group: "A" },
      { id: "p2", group: null },
    ]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("wamPlayersNeedGroup");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "GROUPS_INCOMPLETE", overridable: false });
  });

  // altbach-day FINDING-29: a group of one player (a typo "X" for "A", or the
  // rest of the group withdrawn) once threw in the round-robin schedule → 500.
  test("409 GROUPS_INCOMPLETE (wamGroupTooSmall) for a group of one player, naming it; nothing written", async () => {
    tournamentFindUnique.mockResolvedValue({ ...wamTournament });
    playerFindMany.mockResolvedValue([
      { id: "p1", group: "A" },
      { id: "p2", group: "A" },
      { id: "p3", group: "A" },
      { id: "p4", group: "X" },
    ]);
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as { error: string; code: string; block: { code: string; overridable: boolean; detail?: string; workarounds: { id: string }[] } };
    expect(body.error).toBe("wamGroupTooSmall");
    expect(body.code).toBe("GROUPS_INCOMPLETE");
    expect(body.block).toMatchObject({ code: "GROUPS_INCOMPLETE", overridable: false });
    expect(body.block.detail).toBe("wamGroupTooSmall");
    expect(body.block.workarounds.map((w) => w.id)).toEqual(["openPlayers", "pairManually"]);
    expect(createdRounds()).toHaveLength(0);
  });

  // The readiness GET runs the same planner in check mode behind the prelude
  // (altbach-day FINDING-24 / 29): it names the refusal the POST answers.
  async function callReadiness() {
    const { GET } = await import("../next/readiness/route");
    return (await GET(new Request("http://x/api/tournaments/t1/rounds/next/readiness"), {
      params: Promise.resolve({ id: "t1" }),
    })) as unknown as { status: number; body: { ready: boolean; blocks: { code: string; error: string }[] } };
  }

  test("readiness names GROUPS_INCOMPLETE for a player without a group and for a group of one; nothing written", async () => {
    tournamentFindUnique.mockResolvedValue({ ...wamTournament });
    playerFindMany.mockResolvedValue([
      { id: "p1", group: "A" },
      { id: "p2", group: null },
    ]);
    let res = await callReadiness();
    expect(res.status).toBe(200);
    expect(res.body.ready).toBe(false);
    expect(res.body.blocks.map((b) => [b.code, b.error])).toEqual([["GROUPS_INCOMPLETE", "wamPlayersNeedGroup"]]);

    playerFindMany.mockResolvedValue([
      { id: "p1", group: "A" },
      { id: "p2", group: "A" },
      { id: "p3", group: "X" },
    ]);
    res = await callReadiness();
    expect(res.body.blocks.map((b) => [b.code, b.error])).toEqual([["GROUPS_INCOMPLETE", "wamGroupTooSmall"]]);
    expect(transaction).not.toHaveBeenCalled();
  });

  test("readiness: groups of two and more are ready", async () => {
    tournamentFindUnique.mockResolvedValue({ ...wamTournament });
    playerFindMany.mockResolvedValue([
      { id: "p1", group: "A" },
      { id: "p2", group: "A" },
      { id: "p3", group: "B" },
      { id: "p4", group: "B" },
    ]);
    const res = await callReadiness();
    expect(res.body).toMatchObject({ ready: true, blocks: [] });
  });

  test("single group of 3: creates the full 3-round group phase with wamPhase=GROUP and bye rows", async () => {
    tournamentFindUnique.mockResolvedValue({ ...wamTournament });
    playerFindMany.mockResolvedValue([
      { id: "p1", group: "A" },
      { id: "p2", group: "A" },
      { id: "p3", group: "A" },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);

    const rounds = createdRounds();
    expect(rounds).toHaveLength(3);
    expect(rounds.every((r) => r.wamPhase === "GROUP" && r.status === "PAIRED")).toBe(true);

    const byes = createdPairings().filter((p) => p.blackPlayerId === null);
    expect(byes).toHaveLength(3);
    expect(byes.every((b) => b.result === "BYE")).toBe(true); // pointsForBye = 1

    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: 3, status: "IN_PROGRESS" },
    });
  });

  test("second generate → 409 SCHEDULE_ALREADY_GENERATED (wamRoundsAlreadyGenerated), before any backup", async () => {
    tournamentFindUnique.mockResolvedValue({ ...wamTournament, rounds: 3 });
    roundFindFirst.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (
        typeof where.status === "object" &&
        where.status !== null &&
        "notIn" in (where.status as object)
      ) {
        return null;
      }
      return { roundNumber: 1 };
    });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "wamRoundsAlreadyGenerated",
      code: "SCHEDULE_ALREADY_GENERATED",
      block: { code: "SCHEDULE_ALREADY_GENERATED", overridable: false },
    });
    expect(vi.mocked(createAutoBackup)).not.toHaveBeenCalled();
  });
});

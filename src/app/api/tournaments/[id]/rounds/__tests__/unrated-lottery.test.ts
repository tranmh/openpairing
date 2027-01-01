/**
 * `POST /api/tournaments/[id]/rounds?unratedLottery=1` — the round-1 "draw lots
 * without ratings" flow (docs/plans/unrated-lottery-round-one.md).
 *
 * Covers the prelude guards (type / round / policy / FIDE mode), the no-op
 * guarantee when the flag is absent, and the SWISS happy path end-to-end:
 * backup first, then shuffle + policy switch + audit in one transaction, then
 * the generator sees the switched policy. The SWISS_TEAM data path is covered
 * by src/lib/pairing/round-generation/__tests__/unrated-lottery.test.ts.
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
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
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
const teamFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txPairingCreate = vi.fn();
const txPlayerUpdate = vi.fn();
const txTeamUpdate = vi.fn();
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
    // Only read for round-robin systems (the non-Swiss guard test).
    stageGroup: { findMany: vi.fn(async () => []), count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { wireStageMirror, generationQueryRaw } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { checkPairingOrder } from "@/lib/pairing/preflight-sort-check";
import { validatePairingInput } from "@/lib/pairing/preflight-validation";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockSortCheck = vi.mocked(checkPairingOrder);
const mockPreflight = vi.mocked(validatePairingInput);
const mockBackup = vi.mocked(createAutoBackup);
const mockLogAudit = vi.mocked(logAudit);

const swissTournament = {
  id: "t1",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 5,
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
  unratedHandling: "ESTIMATE_REQUIRED",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  fideMode: "NONE",
};

function player(id: string, rating: number, startingRank: number, active = true) {
  return {
    id,
    name: id,
    active,
    startingRank,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    clubNumber: null,
    subgroupId: null,
  };
}

// 4 players, 2 of them without a rating.
const roster = [
  player("pA", 1900, 1),
  player("pB", 0, 2),
  player("pC", 1700, 3),
  player("pD", 0, 4),
];

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockSortCheck.mockResolvedValue(null as never);
  mockPreflight.mockReturnValue(null);
  tournamentFindUnique.mockResolvedValue({ ...swissTournament });
  // No non-PENDING round yet → nextRoundNumber === 1.
  roundFindFirst.mockResolvedValue(null);
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue(roster.map((p) => ({ ...p })));
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairings.mockResolvedValue({
    pairings: [
      { white: "pA", black: "pB" },
      { white: "pC", black: "pD" },
    ],
    byes: [],
  });
  txRoundCreate.mockResolvedValue({ id: "r-new", roundNumber: 1, status: "PAIRED" });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: { update: stageUpdate },
      round: { create: txRoundCreate, deleteMany: vi.fn(), update: vi.fn() },
      pairing: { create: txPairingCreate, deleteMany: vi.fn(), count: vi.fn(async () => 0) },
      // update: the lottery; findMany: the participant re-read of round-1
      // generation (markStageActive, R2), answering what the prelude read.
      player: { update: txPlayerUpdate, findMany: (...a: unknown[]) => playerFindMany(...a) },
      team: { update: txTeamUpdate },
      tournament: { update: txTournamentUpdate },
    }))
  );
  roundFindUnique.mockResolvedValue({
    id: "r-new",
    roundNumber: 1,
    status: "PAIRED",
    pairings: [],
  });
});

function callPost(query = "") {
  return import("../route").then(({ POST }) =>
    POST(
      new Request(`http://x/api/tournaments/t1/rounds${query}`, { method: "POST" }),
      { params: Promise.resolve({ id: "t1" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

function lotteryAuditCalls() {
  return mockLogAudit.mock.calls.filter(
    (c) => (c[0] as { type: string }).type === "STARTING_RANK_REGENERATED",
  );
}

describe("POST /rounds without the flag", () => {
  test("is a no-op for the lottery: no rank/policy writes, no lottery audit, sort check still runs", async () => {
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(txPlayerUpdate).not.toHaveBeenCalled();
    expect(txTournamentUpdate).not.toHaveBeenCalled();
    expect(lotteryAuditCalls()).toHaveLength(0);
    expect(mockSortCheck).toHaveBeenCalledTimes(1);
    // The generator still sees the tournament's own policy.
    expect(mockPreflight.mock.calls[0][3]).toMatchObject({
      unratedHandling: "ESTIMATE_REQUIRED",
    });
  });
});

describe("POST /rounds?unratedLottery=1 — guards", () => {
  test("409 UNRATED_LOTTERY_NOT_APPLICABLE (explained, class ii) on a non-Swiss type, before the backup", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, type: "ROUND_ROBIN" });
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "UNRATED_LOTTERY_NOT_APPLICABLE",
      error: "unratedLotteryNotApplicable",
      block: {
        code: "UNRATED_LOTTERY_NOT_APPLICABLE",
        overridable: false,
        workarounds: [expect.objectContaining({ id: "generateWithoutLottery", kind: "action" })],
      },
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("409 when the next round is not round 1", async () => {
    roundFindFirst.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (where.status === "PENDING") return null;
      if (
        typeof where.status === "object" &&
        where.status !== null &&
        "notIn" in (where.status as object)
      ) {
        return null;
      }
      return { roundNumber: 2 }; // → nextRoundNumber === 3
    });
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("UNRATED_LOTTERY_NOT_APPLICABLE");
    expect(mockBackup).not.toHaveBeenCalled();
  });

  test("409 when the policy is not ESTIMATE_REQUIRED (nothing to lift)", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swissTournament,
      unratedHandling: "SORT_TO_END",
    });
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("UNRATED_LOTTERY_NOT_APPLICABLE");
    expect(mockBackup).not.toHaveBeenCalled();
  });

  test("409 FIDE_MODE_LOCKED while the FIDE hard lock is ACTIVE, explained: FIDE_UNRATED_LOTTERY (class ii)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, fideMode: "ACTIVE" });
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "FIDE_MODE_LOCKED",
      error: "fideModeActionBlocked",
      block: {
        code: "FIDE_UNRATED_LOTTERY",
        overridable: false,
        ack: null,
        workarounds: [expect.objectContaining({ id: "openPlayers", href: "/tournaments/t1/players" })],
      },
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  // Guard order pin. The shared "previous round not completed" guard runs
  // BEFORE the lottery guards (it has since the lottery was introduced in
  // 9ca7374e): the lottery guard needs `nextRoundNumber`, which is only
  // derived once every paired round is complete. So repeating the flag while
  // the drawn round 1 is still being played answers the explained 409
  // PREVIOUS_ROUND_INCOMPLETE block (error `roundNotCompletedYet`), not
  // UNRATED_LOTTERY_NOT_APPLICABLE — and writes nothing either way.
  test("a repeated flag while round 1 is still open answers roundNotCompletedYet first, writing nothing", async () => {
    // State right after a successful lottery: policy switched, round 1 PAIRED.
    tournamentFindUnique.mockResolvedValue({
      ...swissTournament,
      unratedHandling: "SORT_TO_END",
    });
    // Both the incomplete-round query and the last-paired-round query see it.
    roundFindFirst.mockResolvedValue({ roundNumber: 1, status: "PAIRED" });
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "roundNotCompletedYet",
      code: "PREVIOUS_ROUND_INCOMPLETE",
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(txPlayerUpdate).not.toHaveBeenCalled();
    expect(generatePairings).not.toHaveBeenCalled();
  });

  // Seven-types sweep (docs/plans/unrated-lottery-round-one.md): only the two
  // Swiss systems pass the type guard; the other five answer 400 before the
  // backup.
  test.each(["ROUND_ROBIN", "RR_TEAM", "WAM", "KNOCKOUT", "KNOCKOUT_TEAM"])(
    "409 UNRATED_LOTTERY_NOT_APPLICABLE for %s, before the backup",
    async (type) => {
      tournamentFindUnique.mockResolvedValue({ ...swissTournament, type });
      const res = await callPost("?unratedLottery=1");
      expect(res.status).toBe(409);
      expect((res.body as { code: string }).code).toBe("UNRATED_LOTTERY_NOT_APPLICABLE");
      expect(mockBackup).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  test("SWISS_TEAM passes the type guard (reaches the backup and the team draw)", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swissTournament,
      type: "SWISS_TEAM",
      boardCount: 2,
    });
    // No team at all → nothing unrated → the lottery is not applied, which is
    // answered only AFTER the prelude guards and the backup.
    teamFindMany.mockResolvedValue([]);
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ block: { code: "UNRATED_LOTTERY_NOT_APPLICABLE" } });
    expect((res.body as { code: string }).code).toBe("UNRATED_LOTTERY_NOT_APPLICABLE");
    expect(mockBackup).toHaveBeenCalledWith("t1", "PAIRING_GENERATION");
    expect(teamFindMany).toHaveBeenCalled();
    expect(txTeamUpdate).not.toHaveBeenCalled();
  });

  test("409 when every active player is rated (the lottery is not applied)", async () => {
    playerFindMany.mockResolvedValue([
      player("pA", 1900, 1),
      player("pB", 1800, 2),
    ]);
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("UNRATED_LOTTERY_NOT_APPLICABLE");
    expect(txPlayerUpdate).not.toHaveBeenCalled();
    expect(txTournamentUpdate).not.toHaveBeenCalled();
    expect(generatePairings).not.toHaveBeenCalled();
  });
});

describe("POST /rounds?unratedLottery=1 — SWISS happy path", () => {
  test("shuffles ranks, switches the policy, audits, then pairs round 1 under SORT_TO_END", async () => {
    const res = await callPost("?unratedLottery=1");
    expect(res.status).toBe(201);

    // The flag implies force: the sort check never runs (a shuffled list
    // would fail it).
    expect(mockSortCheck).not.toHaveBeenCalled();

    // Backup BEFORE the first rank write, so a restore reverts the draw.
    expect(mockBackup).toHaveBeenCalledWith("t1", "PAIRING_GENERATION");
    expect(mockBackup.mock.invocationCallOrder[0]).toBeLessThan(
      txPlayerUpdate.mock.invocationCallOrder[0],
    );

    // Every player gets a fresh rank forming a permutation of 1..4.
    expect(txPlayerUpdate).toHaveBeenCalledTimes(4);
    const written = txPlayerUpdate.mock.calls
      .map((c) => (c[0] as { data: { startingRank: number } }).data.startingRank)
      .sort((a, b) => a - b);
    expect(written).toEqual([1, 2, 3, 4]);

    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { unratedHandling: "SORT_TO_END" },
    });

    const audits = lotteryAuditCalls();
    expect(audits).toHaveLength(1);
    expect(audits[0][0]).toMatchObject({
      tournamentId: "t1",
      type: "STARTING_RANK_REGENERATED",
      meta: { reason: "unrated-lottery", kind: "players", unratedCount: 2 },
    });

    // The generator ran against the refreshed policy, so the preflight
    // accepted the unrated players and the engine was invoked.
    expect(mockPreflight.mock.calls[0][3]).toMatchObject({
      unratedHandling: "SORT_TO_END",
    });
    expect(generatePairings).toHaveBeenCalledTimes(1);
  });
});

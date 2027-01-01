/**
 * Top-level guards of POST /api/tournaments/[id]/rounds — the gate every
 * tournament type passes through before its branch runs. Previously only the
 * SWISS branch had route-level tests; the shared guard chain (auth, 404,
 * completed tournament, incomplete prior round, round limit, pre-R1 sort
 * check, auto-backup) had none.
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
    stageGroup: { findMany: async () => [], count: async () => 0 },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { wireStageMirror, generationQueryRaw } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { checkPairingOrder } from "@/lib/pairing/preflight-sort-check";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { getPairingEngine } from "@/lib/pairing/engine";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockSortCheck = vi.mocked(checkPairingOrder);
const mockBackup = vi.mocked(createAutoBackup);
const mockLogAudit = vi.mocked(logAudit);

const swissTournament = {
  id: "t1",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 9,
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

function player(id: string, rating: number, active = true) {
  return {
    id,
    name: id,
    active,
    ratingNational: rating,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    clubNumber: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockSortCheck.mockResolvedValue(null as never);
  tournamentFindUnique.mockResolvedValue({ ...swissTournament });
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
    return { roundNumber: 3 }; // last non-PENDING round → next = 4
  });
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([player("pA", 1900), player("pB", 1850)]);
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairings.mockResolvedValue({
    pairings: [{ white: "pA", black: "pB" }],
    byes: [],
  });
  txRoundCreate.mockResolvedValue({ id: "r-new", roundNumber: 4, status: "PAIRED" });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The participant re-read of round-1 generation (markStageActive, R2)
      // answers what the prelude snapshot read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: { update: stageUpdate, findMany: stageFindMany },
      round: { create: txRoundCreate, deleteMany: vi.fn(), update: vi.fn() },
      pairing: { create: txPairingCreate, deleteMany: vi.fn(), count: vi.fn(async () => 0) },
      tournament: { update: txTournamentUpdate },
    }))
  );
  roundFindUnique.mockResolvedValue({
    id: "r-new",
    roundNumber: 4,
    status: "PAIRED",
    pairings: [],
  });
});

function callPost(query = "", body?: unknown) {
  return import("../route").then(({ POST }) =>
    POST(
      new Request(
        `http://x/api/tournaments/t1/rounds${query}`,
        body === undefined
          ? { method: "POST" }
          : { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } },
      ),
      { params: Promise.resolve({ id: "t1" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

type BlockBodyShape = {
  error: string;
  code: string;
  block: {
    code: string;
    reason: string;
    consequence: string | null;
    overridable: boolean;
    ack: string | null;
    workarounds: { id: string; kind: string; label: string; href?: string; params?: unknown }[];
  };
};

/** The audit entries of one type the request wrote. */
function auditsOfType(type: string) {
  return mockLogAudit.mock.calls
    .map(([entry]) => entry as { type: string; meta?: Record<string, unknown>; before?: unknown; after?: unknown })
    .filter((entry) => entry.type === type);
}

describe("POST /rounds — shared guard chain", () => {
  test("returns the auth error verbatim when the mutation guard rejects", async () => {
    const authError = { body: { error: "unauthorized" }, status: 401 };
    mockAuth.mockResolvedValue({ error: authError } as never);
    const res = await callPost();
    expect(res).toBe(authError);
    expect(tournamentFindUnique).not.toHaveBeenCalled();
  });

  test("404 tournamentNotFound when the tournament does not exist", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await callPost();
    expect(res.status).toBe(404);
    expect((res.body as { error: string }).error).toBe("tournamentNotFound");
  });

  test("409 TOURNAMENT_COMPLETED explained block on a COMPLETED tournament — no backup, no engine", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, status: "COMPLETED" });
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as BlockBodyShape;
    // The legacy message stays in `error` for existing clients and MCP.
    expect(body.error).toBe("tournamentAlreadyCompleted");
    expect(body.code).toBe("TOURNAMENT_COMPLETED");
    expect(body.block).toEqual({
      code: "TOURNAMENT_COMPLETED",
      reason: "reason.TOURNAMENT_COMPLETED",
      consequence: "consequence.TOURNAMENT_COMPLETED",
      overridable: true,
      ack: "TOURNAMENT_COMPLETED",
      workarounds: [],
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(generatePairings).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  test.each([
    ["?ack=TOURNAMENT_COMPLETED", undefined],
    ["", { acknowledge: ["TOURNAMENT_COMPLETED"] }],
  ])("acknowledged (%s %j): reopens the tournament, backs up, audits, then pairs", async (query, body) => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, status: "COMPLETED" });
    const res = await callPost(query, body);
    expect(res.status).toBe(201);
    expect(generatePairings).toHaveBeenCalledTimes(1);
    // One backup, taken for the override, before its transaction.
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(mockBackup.mock.invocationCallOrder[0]).toBeLessThan(
      txTournamentUpdate.mock.invocationCallOrder[0],
    );
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS", completedAt: null },
    });
    expect(auditsOfType("BLOCK_OVERRIDDEN")).toEqual([
      expect.objectContaining({
        before: { status: "COMPLETED" },
        after: { status: "IN_PROGRESS" },
        meta: expect.objectContaining({ block: "TOURNAMENT_COMPLETED", action: "generateRound" }),
      }),
    ]);
    expect(auditsOfType("TOURNAMENT_STATUS_CHANGED")).toEqual([
      expect.objectContaining({ before: { status: "COMPLETED" }, after: { status: "IN_PROGRESS" } }),
    ]);
  });

  test("an unknown or unrelated acknowledgement lifts nothing", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, status: "COMPLETED" });
    const res = await callPost("?ack=NOPE&ack=ROUNDS_LIMIT_REACHED", { acknowledge: ["KO_MATCH_TIED"] });
    expect(res.status).toBe(409);
    expect((res.body as BlockBodyShape).code).toBe("TOURNAMENT_COMPLETED");
    expect(mockBackup).not.toHaveBeenCalled();
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  test("an acknowledgement of a block that is not there writes nothing extra", async () => {
    const res = await callPost("?ack=TOURNAMENT_COMPLETED");
    expect(res.status).toBe(201);
    expect(mockBackup).toHaveBeenCalledWith("t1", "PAIRING_GENERATION");
    expect(auditsOfType("BLOCK_OVERRIDDEN")).toEqual([]);
    expect(txTournamentUpdate).not.toHaveBeenCalled();
  });

  function withRoundThreeInProgress() {
    roundFindFirst.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (where.status === "PENDING") return null;
      if (
        typeof where.status === "object" &&
        where.status !== null &&
        "notIn" in (where.status as object)
      ) {
        return { roundNumber: 3, status: "IN_PROGRESS" };
      }
      return { roundNumber: 3 };
    });
  }

  test("409 PREVIOUS_ROUND_INCOMPLETE (class ii) when a prior round is still IN_PROGRESS", async () => {
    withRoundThreeInProgress();
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as BlockBodyShape;
    expect(body.error).toBe("roundNotCompletedYet");
    expect(body.code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(body.block).toEqual({
      code: "PREVIOUS_ROUND_INCOMPLETE",
      reason: "reason.PREVIOUS_ROUND_INCOMPLETE",
      consequence: null,
      overridable: false,
      ack: null,
      workarounds: [
        { id: "enterResults", kind: "action", label: "workaround.enterResults", params: { roundNumber: 3 } },
        { id: "forceCompleteRound", kind: "action", label: "workaround.forceCompleteRound", params: { roundNumber: 3 } },
        // Phase 2: a round made by hand may be created over an open round.
        { id: "pairManually", kind: "action", label: "workaround.pairManually" },
      ],
    });
    expect(generatePairings).not.toHaveBeenCalled();
    expect(mockBackup).not.toHaveBeenCalled();
  });

  test("PREVIOUS_ROUND_INCOMPLETE cannot be acknowledged for an engine round", async () => {
    withRoundThreeInProgress();
    const res = await callPost("?ack=PREVIOUS_ROUND_INCOMPLETE", { acknowledge: ["PREVIOUS_ROUND_INCOMPLETE"] });
    expect(res.status).toBe(409);
    expect((res.body as BlockBodyShape).code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(generatePairings).not.toHaveBeenCalled();
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  test("an incomplete round wins over an acknowledgeable block (nothing is reopened first)", async () => {
    withRoundThreeInProgress();
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, status: "COMPLETED" });
    const res = await callPost("?ack=TOURNAMENT_COMPLETED");
    expect(res.status).toBe(409);
    expect((res.body as BlockBodyShape).code).toBe("PREVIOUS_ROUND_INCOMPLETE");
    expect(txTournamentUpdate).not.toHaveBeenCalled();
    expect(mockBackup).not.toHaveBeenCalled();
  });

  test("PENDING placeholder rounds do NOT block generation (they are not 'incomplete')", async () => {
    // Default roundFindFirst returns null for the notIn query — this is the
    // positive control: the request reaches the engine.
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(generatePairings).toHaveBeenCalledTimes(1);
  });

  test("409 ROUNDS_LIMIT_REACHED explained block when the next round would exceed tournament.rounds", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, rounds: 3 });
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as BlockBodyShape;
    expect(body.error).toBe("tournamentRoundsLimit");
    expect(body.code).toBe("ROUNDS_LIMIT_REACHED");
    expect(body.block).toMatchObject({
      code: "ROUNDS_LIMIT_REACHED",
      reason: "reason.ROUNDS_LIMIT_REACHED",
      consequence: "consequence.ROUNDS_LIMIT_REACHED",
      overridable: true,
      ack: "ROUNDS_LIMIT_REACHED",
    });
    expect(body.block.workarounds.map((w) => w.id)).toEqual(["openSettings"]);
    expect(body.block.workarounds[0].href).toBe("/tournaments/t1/edit");
    expect(generatePairings).not.toHaveBeenCalled();
    // A refused click must not leave an auto-backup behind: the backup is
    // taken after the prelude's last refusing guard.
    expect(mockBackup).not.toHaveBeenCalled();
  });

  test("acknowledged ROUNDS_LIMIT_REACHED raises tournament + implicit stage rounds by one, then pairs", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, rounds: 3 });
    const res = await callPost("", { acknowledge: ["ROUNDS_LIMIT_REACHED"] });
    expect(res.status).toBe(201);
    expect(generatePairings).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { rounds: 4 } });
    // The single implicit stage mirrors the budget, as the settings PUT keeps it.
    expect(stageUpdate).toHaveBeenCalledWith({ where: { id: "stage-0" }, data: { rounds: 4 } });
    expect(auditsOfType("BLOCK_OVERRIDDEN")).toEqual([
      expect.objectContaining({
        before: { rounds: 3 },
        after: { rounds: 4 },
        meta: expect.objectContaining({ block: "ROUNDS_LIMIT_REACHED", rounds: 3, next: 4 }),
      }),
    ]);
  });

  test("a completed tournament at its last round: both acknowledgements, one backup, then pairs", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, status: "COMPLETED", rounds: 3 });
    const first = await callPost("?ack=TOURNAMENT_COMPLETED");
    // The completed block is lifted, the budget still answers — nothing written.
    expect(first.status).toBe(409);
    expect((first.body as BlockBodyShape).code).toBe("ROUNDS_LIMIT_REACHED");
    expect(mockBackup).not.toHaveBeenCalled();
    expect(txTournamentUpdate).not.toHaveBeenCalled();

    const res = await callPost("?ack=TOURNAMENT_COMPLETED,ROUNDS_LIMIT_REACHED");
    expect(res.status).toBe(201);
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(auditsOfType("BLOCK_OVERRIDDEN").map((e) => e.meta?.block)).toEqual([
      "TOURNAMENT_COMPLETED",
      "ROUNDS_LIMIT_REACHED",
    ]);
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "IN_PROGRESS", completedAt: null } });
    expect(txTournamentUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { rounds: 4 } });
  });

  test("nextRoundNumber === tournament.rounds is still allowed (limit is strict >)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, rounds: 4 });
    const res = await callPost();
    expect(res.status).toBe(201);
  });

  test("409 PARTICIPANTS_NOT_SORTED with violations when the pre-R1 sort check fires", async () => {
    const violations = [{ rank: 2, name: "B" }];
    mockSortCheck.mockResolvedValue(violations as never);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "PARTICIPANTS_NOT_SORTED",
      error: "participantsNotSorted",
      violations,
    });
    // The shared explained-block shape rides along (class i: acknowledgeable,
    // `force=1` stays its legacy spelling).
    expect((res.body as BlockBodyShape).block).toEqual({
      code: "PARTICIPANTS_NOT_SORTED",
      reason: "reason.PARTICIPANTS_NOT_SORTED",
      consequence: "consequence.PARTICIPANTS_NOT_SORTED",
      overridable: true,
      ack: "PARTICIPANTS_NOT_SORTED",
      workarounds: [
        { id: "openPlayers", kind: "link", label: "workaround.openPlayers", href: "/tournaments/t1/players" },
      ],
    });
    // The 409 must fire BEFORE the auto-backup and the engine.
    expect(mockBackup).not.toHaveBeenCalled();
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("409 payload names the checked criterion and whether FIDE conformity is at stake", async () => {
    mockSortCheck.mockResolvedValue({ players: true } as never);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "PARTICIPANTS_NOT_SORTED",
      criterion: "NATIONAL_RATING",
      fideRatingType: "STANDARD",
      fideRelevant: true,
      fideModeActive: false,
    });
  });

  test("the sort check receives the RR seeding settings (type-aware scope)", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swissTournament,
      rrSortOrder: "rating",
      rrMode: "standard",
    });
    await callPost();
    expect(mockSortCheck).toHaveBeenCalledWith("t1", "SWISS", "NATIONAL_RATING", 4, {
      rrSortOrder: "rating",
      rrMode: "standard",
      grouped: false,
      // Phase 4 review m6: league mode skips the checks; a Swiss is never one.
      leagueLineups: false,
    });
  });

  /** Make this call generate round 1 (no paired round yet). */
  function asRoundOne() {
    roundFindFirst.mockResolvedValue(null);
    txRoundCreate.mockResolvedValue({ id: "r-new", roundNumber: 1, status: "PAIRED" });
    roundFindUnique.mockResolvedValue({ id: "r-new", roundNumber: 1, status: "PAIRED", pairings: [] });
  }

  test("?force=1 proceeds over a failed sort check and records the override on the ONE round-1 entry", async () => {
    asRoundOne();
    mockSortCheck.mockResolvedValue({ players: true } as never);
    const res = await callPost("?force=1");
    expect(res.status).toBe(201);
    expect(mockSortCheck).toHaveBeenCalledTimes(1);
    const roundGenerated = mockLogAudit.mock.calls.filter(
      ([args]) => (args as { type: string }).type === "ROUND_GENERATED",
    );
    expect(roundGenerated).toHaveLength(1);
    expect(roundGenerated[0][0]).toMatchObject({
      meta: {
        roundNumber: 1,
        mode: "swiss",
        startingOrderOverride: {
          criterion: "NATIONAL_RATING",
          fideRelevant: true,
          violations: { players: true },
        },
      },
    });
  });

  test.each([
    ["?force=1", undefined],
    ["?ack=PARTICIPANTS_NOT_SORTED", undefined],
    ["", { acknowledge: ["PARTICIPANTS_NOT_SORTED"] }],
  ])("acknowledged sort check (%s %j): backup + BLOCK_OVERRIDDEN + the round-1 deviation record", async (query, body) => {
    asRoundOne();
    mockSortCheck.mockResolvedValue({ players: true } as never);
    const res = await callPost(query, body);
    expect(res.status).toBe(201);
    expect(mockBackup).toHaveBeenCalledTimes(1);
    expect(mockBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(auditsOfType("BLOCK_OVERRIDDEN")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ block: "PARTICIPANTS_NOT_SORTED" }) }),
    ]);
    expect(auditsOfType("ROUND_GENERATED")[0].meta).toMatchObject({
      startingOrderOverride: { criterion: "NATIONAL_RATING", violations: { players: true } },
    });
  });

  test("?force=1 with a sorted list writes no override", async () => {
    asRoundOne();
    const res = await callPost("?force=1");
    expect(res.status).toBe(201);
    expect(JSON.stringify(mockLogAudit.mock.calls)).not.toContain("startingOrderOverride");
  });

  test("?force=1 writes no override audit entry when generation fails", async () => {
    mockSortCheck.mockResolvedValue({ players: true } as never);
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, rounds: 3 });
    const res = await callPost("?force=1");
    expect(res.status).toBe(409);
    expect((res.body as BlockBodyShape).code).toBe("ROUNDS_LIMIT_REACHED");
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  test("FIDE mode ACTIVE refuses ?force=1 over an unsorted Swiss starting order", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, fideMode: "ACTIVE" });
    mockSortCheck.mockResolvedValue({ players: true } as never);
    const res = await callPost("?force=1");
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "FIDE_MODE_LOCKED",
      error: "fideModeUnsortedStartBlocked",
      // Explained (final review, finding 10): class ii, sort the list first.
      block: {
        code: "FIDE_UNSORTED_START",
        overridable: false,
        ack: null,
        workarounds: [expect.objectContaining({ id: "openPlayers", href: "/tournaments/t1/players" })],
      },
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("FIDE mode ACTIVE does not block a forced start with a board-order-only finding (DSB rule, not FIDE)", async () => {
    asRoundOne();
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, fideMode: "ACTIVE" });
    mockSortCheck.mockResolvedValue({ boardOrder: [{ teamId: "x", teamName: "X" }] } as never);
    const res = await callPost("?force=1");
    expect(res.status).toBe(201);
    expect(JSON.stringify(mockLogAudit.mock.calls)).toContain("startingOrderOverride");
  });

  test("FIDE mode ACTIVE does not block a forced start whose list is sorted", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, fideMode: "ACTIVE" });
    const res = await callPost("?force=1");
    expect(res.status).toBe(201);
  });

  test("creates a PAIRING_GENERATION auto-backup before running the engine", async () => {
    generatePairings.mockImplementation(async () => {
      expect(mockBackup).toHaveBeenCalledWith("t1", "PAIRING_GENERATION");
      return { pairings: [{ white: "pA", black: "pB" }], byes: [] };
    });
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(mockBackup).toHaveBeenCalledTimes(1);
  });

  test("engine failure answers the ENGINE_FAILED block and creates no round", async () => {
    generatePairings.mockRejectedValue(new Error("No perfect matching exists"));
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as BlockBodyShape & { block: { detail?: string } };
    // The raw engine message stays the error (existing toasts, MCP) and is
    // the detail under the translated reason.
    expect(body.error).toBe("No perfect matching exists");
    expect(body.code).toBe("ENGINE_FAILED");
    expect(body.block).toMatchObject({
      code: "ENGINE_FAILED",
      reason: "reason.ENGINE_FAILED",
      consequence: null,
      overridable: false,
      ack: null,
      detail: "No perfect matching exists",
    });
    expect(body.block.workarounds).toEqual([
      { id: "pairManually", kind: "action", label: "workaround.pairManually" },
      {
        id: "tryOtherEngine",
        kind: "action",
        label: "workaround.tryOtherEngine",
        params: { engine: "JAVAFO", engineName: "JaVaFo" },
      },
      { id: "openSettings", kind: "link", label: "workaround.openSettings", href: "/tournaments/t1/edit" },
    ]);
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("a JaVaFo tournament is offered bbpPairings", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, pairingEngine: "JAVAFO" });
    generatePairings.mockRejectedValue(new Error("JaVaFo: no pairing"));
    const res = await callPost();
    const body = res.body as BlockBodyShape;
    expect(body.block.workarounds.find((w) => w.id === "tryOtherEngine")?.params).toEqual({
      engine: "BBP_PAIRINGS",
      engineName: "bbpPairings",
    });
  });

  test("?engine= pairs this one round with the other engine, settings untouched", async () => {
    const res = await callPost("?engine=JAVAFO");
    expect(res.status).toBe(201);
    expect(vi.mocked(getPairingEngine)).toHaveBeenCalledWith("JAVAFO");
    // And the failure answer then offers the configured engine back.
    vi.mocked(getPairingEngine).mockClear();
    generatePairings.mockRejectedValue(new Error("nope"));
    const failed = await callPost("?engine=JAVAFO");
    expect(vi.mocked(getPairingEngine)).toHaveBeenCalledWith("JAVAFO");
    expect((failed.body as BlockBodyShape).block.workarounds.find((w) => w.id === "tryOtherEngine")?.params).toEqual({
      engine: "BBP_PAIRINGS",
      engineName: "bbpPairings",
    });
  });

  test("an unknown ?engine= value is ignored", async () => {
    const res = await callPost("?engine=STOCKFISH");
    expect(res.status).toBe(201);
    expect(vi.mocked(getPairingEngine)).toHaveBeenCalledWith("BBP_PAIRINGS");
  });

  test("unexpected db failure maps to 500 internalServerError", async () => {
    tournamentFindUnique.mockRejectedValue(new Error("db down"));
    const res = await callPost();
    expect(res.status).toBe(500);
    expect((res.body as { error: string }).error).toBe("internalServerError");
  });
});

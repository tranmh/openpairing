/**
 * SWISS_TEAM, RR_TEAM and KNOCKOUT_TEAM branches of POST /rounds. All three
 * had zero route-level tests. Pins: team eligibility filtering, the engine
 * TRF input (withdrawn marking, match-point cumulative scores), teamPairing +
 * boardPairing persistence, team-bye scoring, and team-KO bracket glue
 * (slots, koTotalRounds, tied-match wire shape, completion).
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
vi.mock("@/lib/push/notify-round", () => ({
  notifyRoundPush: vi.fn(async () => ({ sent: 0, failed: 0, removed: 0 })),
}));
vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: vi.fn(() => ({})),
}));
// The REAL preflight decision (spied): the round-1-only rating refusal is
// pinned below. Every team in the other specs is rated, so it passes there.
vi.mock("@/lib/pairing/preflight-validation", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/pairing/preflight-validation")>();
  return {
    ...real,
    validatePairingInput: vi.fn(real.validatePairingInput),
    formatPreflightError: vi.fn(real.formatPreflightError),
  };
});
vi.mock("@/lib/pairing/preflight-sort-check", () => ({
  checkPairingOrder: vi.fn(async () => null),
}));
vi.mock("@/lib/pairing/rating-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pairing/rating-snapshot")>()),
  snapshotTournamentRatings: vi.fn(async () => undefined),
}));

const generatePairings = vi.fn();
const generatePairingsWithTrf = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings, generatePairingsWithTrf })),
}));

const tournamentFindUnique = vi.fn();
const tournamentUpdate = vi.fn();
const roundFindFirst = vi.fn();
const roundFindMany = vi.fn();
const roundFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const teamPairingFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();
const txRoundCreate = vi.fn();
const txRoundDeleteMany = vi.fn();
const txPairingCreate = vi.fn();
const txTeamPairingCreate = vi.fn();
const txBoardPairingCreate = vi.fn();
const txTournamentUpdate = vi.fn();
// refuseWithdrawnTeamsInNewRounds: rows of the new rounds with a withdrawn team.
const txTeamPairingCount = vi.fn();

const stageFindMany = vi.fn();
const stageUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    // The level match is read with its boards (Berlin count, D3.5).
    boardPairing: { findMany: async () => [] },
    stage: {
      findMany: (...a: unknown[]) => stageFindMany(...a),
      update: (...a: unknown[]) => stageUpdate(...a),
    },
    // Grouped round-robin stages (Phase 5): a classic tournament has none, so
    // every spec in this file resolves to the ungrouped generator.
    stageGroup: { findMany: vi.fn(async () => []), count: async () => 0 },
    tournament: {
      findUnique: (...a: unknown[]) => tournamentFindUnique(...a),
      update: (...a: unknown[]) => tournamentUpdate(...a),
    },
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    teamPairing: { findMany: (...a: unknown[]) => teamPairingFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { MOCK_STAGE_ID, wireStageMirror, generationQueryRaw } from "./helpers/stage-mock";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";
import { notifyRoundPush } from "@/lib/push/notify-round";

const mockAuth = vi.mocked(requireTournamentAccess);

const baseTeamTournament = {
  id: "t1",
  status: "SETUP",
  rounds: 7,
  replays: 1,
  rrMode: "standard",
  rrSortOrder: "rank",
  boardCount: 2,
  pointsForBye: 1,
  pointsForRequestedBye: 0.5,
  matchPointsForBye: 2,
  colorForHome: "WHITE",
  allBoardsSameColor: false,
  initialColor: "AUTO",
  pairingEngine: "BBP_PAIRINGS",
  pairingAlgorithm: "DUTCH",
  accelerationType: "NONE",
  clubProtection: false,
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
  sortingDisplay: "NATIONAL_RATING",
  unratedHandling: "KEEP",
  unratedDefaultRating: null,
  fideRatingType: "STANDARD",
  koBracketFormat: "SINGLE_ELIMINATION",
  koGrandFinalMode: null,
  koGamesPerMatch: 1,
  koSeedingMethod: "BY_RATING",
  koThirdPlaceMatch: false,
  koTiebreakPolicy: "MANUAL",
  koTotalRounds: null as number | null,
};

/** Team with `n` members on boards 1..n. */
function team(id: string, startingRank: number, n: number, baseRating = 1800) {
  return {
    id,
    name: id,
    startingRank,
    members: Array.from({ length: n }, (_, i) => ({
      boardNumber: i + 1,
      playerId: `${id}-m${i + 1}`,
      player: {
        id: `${id}-m${i + 1}`,
        ratingNational: baseRating - i * 50,
        ratingInternational: 0,
        ratingNationalAtStart: null,
        ratingInternationalAtStart: null,
      },
    })),
  };
}

/**
 * Team with `n` members on boards 1..n; the boards in `inactive` hold a
 * withdrawn player (Player.active = false).
 */
function teamWithWithdrawn(id: string, startingRank: number, n: number, inactive: number[]) {
  const t = team(id, startingRank, n);
  return {
    ...t,
    members: t.members.map((m) => ({
      ...m,
      player: { ...m.player, active: !inactive.includes(m.boardNumber) },
    })),
  };
}

const createdTeamPairings = () =>
  txTeamPairingCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
const createdBoardPairings = () =>
  txBoardPairingCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );
const createdRounds = () =>
  txRoundCreate.mock.calls.map(
    (c) => (c[0] as { data: Record<string, unknown> }).data,
  );

beforeEach(() => {
  vi.clearAllMocks();
  wireStageMirror(stageFindMany, tournamentFindUnique);
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentUpdate.mockResolvedValue({});
  roundFindFirst.mockResolvedValue(null); // no rounds → nextRoundNumber 1
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue([]);
  teamPairingFindMany.mockResolvedValue([]);
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairingsWithTrf.mockResolvedValue({ pairings: [], byes: [] });
  let roundSeq = 0;
  txRoundCreate.mockImplementation(async (args: unknown) => {
    const data = (args as { data: Record<string, unknown> }).data;
    roundSeq += 1;
    return { id: `r${roundSeq}`, ...data };
  });
  let tpSeq = 0;
  txTeamPairingCreate.mockImplementation(async () => {
    tpSeq += 1;
    return { id: `tp${tpSeq}` };
  });
  txBoardPairingCreate.mockResolvedValue({ id: "bp-x" });
  txPairingCreate.mockResolvedValue({ id: "pairing-x" });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      // The participant re-read of round-1 generation (markStageActive, R2)
      // answers what the prelude snapshot read.
      player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
      // The withdrawn-team re-read of markStageActive (team types): the
      // teams as the prelude read them.
      team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
      // The Tournament-row lock of markStageActive (generation's Tournament step).
      $queryRaw: generationQueryRaw(tournamentFindUnique),
      stage: { update: stageUpdate },
      round: {
        create: txRoundCreate,
        deleteMany: txRoundDeleteMany,
        update: vi.fn(),
      },
      pairing: { create: txPairingCreate, deleteMany: vi.fn() },
      teamPairing: { create: txTeamPairingCreate, count: txTeamPairingCount },
      boardPairing: { create: txBoardPairingCreate },
      tournament: { update: txTournamentUpdate },
    }))
  );
  txTeamPairingCount.mockResolvedValue(0);
  roundFindUnique.mockResolvedValue({
    id: "r1",
    roundNumber: 1,
    status: "PAIRED",
    teamPairings: [],
  });
});

function callPost() {
  return import("../route").then(({ POST }) =>
    POST(new Request("http://x/api/tournaments/t1/rounds", { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    }) as Promise<{ body: unknown; status: number }>
  );
}

describe("SWISS_TEAM", () => {
  const swissTeam = { ...baseTeamTournament, type: "SWISS_TEAM" };

  // Final review, finding 12: a team short of boards was left out of the
  // round silently. It is paired; each board it cannot staff is lost by
  // forfeit (the present player wins +:−), counted in the match score.
  test("a team short of boards is paired: its empty board is lost by forfeit", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 1)]); // B has 1 of 2 boards
    generatePairingsWithTrf.mockResolvedValue({ pairings: [{ white: "A", black: "B" }], byes: [] });
    const res = await callPost();
    expect(res.status).toBe(201);
    const input = generatePairingsWithTrf.mock.calls[0][0] as { players: Array<{ id: string; withdrawn?: boolean }> };
    expect(input.players.find((p) => p.id === "B")?.withdrawn ?? false).toBe(false);
    expect(createdTeamPairings()).toEqual([
      { roundId: "r1", homeTeamId: "A", awayTeamId: "B", homeScore: 1, awayScore: 0, matchNumber: 1 },
    ]);
    expect(createdBoardPairings().map((b) => [b.boardNumber, b.whitePlayerId, b.blackPlayerId, b.result])).toEqual([
      [1, "A-m1", "B-m1", "NOT_PLAYED"],
      [2, "A-m2", null, "WHITE_WIN_FORFEIT"],
    ]);
  });

  test("fewer than 2 teams with an active player → 409 NOT_ENOUGH_PARTICIPANTS", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), teamWithWithdrawn("B", 2, 2, [1, 2])]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("minTwoTeamsWithMembersRequired");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "NOT_ENOUGH_PARTICIPANTS", overridable: false });
    expect(generatePairingsWithTrf).not.toHaveBeenCalled();
  });

  test("engine output persists one teamPairing per match plus boardCount board pairings", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "B" }],
      byes: [],
    });
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds()).toEqual([
      { roundNumber: 1, status: "PAIRED", tournamentId: "t1", stageId: MOCK_STAGE_ID, pairingSystem: "SWISS_TEAM" },
    ]);
    expect(createdTeamPairings()).toEqual([
      { roundId: "r1", homeTeamId: "A", awayTeamId: "B", matchNumber: 1 },
    ]);
    const boards = createdBoardPairings();
    expect(boards).toHaveLength(2);
    // colorForHome=WHITE + alternation: home is white on odd boards only.
    expect(boards[0]).toMatchObject({
      boardNumber: 1,
      whitePlayerId: "A-m1",
      blackPlayerId: "B-m1",
      result: "NOT_PLAYED",
      teamPairingId: "tp1",
    });
    expect(boards[1]).toMatchObject({
      boardNumber: 2,
      whitePlayerId: "B-m2",
      blackPlayerId: "A-m2",
    });
    // SETUP → IN_PROGRESS.
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  // R3 (global lock order, src/lib/rounds/lock.ts: Round rows before Player
  // rows): the PENDING placeholder with this round number is an existing
  // round — discarded before the round-1 Player rating snapshot, so a player
  // move (rounds locked first, then the moved players) cannot wait on the
  // generation in a cycle.
  test("round 1: the PENDING placeholder is discarded before the Player rating snapshot", async () => {
    const { snapshotTournamentRatings } = await import("@/lib/pairing/rating-snapshot");
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
    generatePairingsWithTrf.mockResolvedValue({ pairings: [{ white: "A", black: "B" }], byes: [] });

    const res = await callPost();

    expect(res.status).toBe(201);
    expect(txRoundDeleteMany).toHaveBeenCalledWith({
      where: { tournamentId: "t1", roundNumber: 1, status: "PENDING" },
    });
    const snapshot = vi.mocked(snapshotTournamentRatings);
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(txRoundDeleteMany.mock.invocationCallOrder[0]).toBeLessThan(snapshot.mock.invocationCallOrder[0]);
    expect(snapshot.mock.invocationCallOrder[0]).toBeLessThan(txRoundCreate.mock.invocationCallOrder[0]);
  });

  test("bye team gets homeScore = boardCount × pointsForBye and per-board bye rows", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2)]);
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "B" }],
      byes: [{ player: "C" }],
    });
    const res = await callPost();
    expect(res.status).toBe(201);

    const byeTp = createdTeamPairings().find((tp) => tp.awayTeamId === null);
    expect(byeTp).toMatchObject({
      homeTeamId: "C",
      awayTeamId: null,
      homeScore: 2, // 2 boards × pointsForBye 1
      awayScore: 0,
    });
    const byeBoards = createdBoardPairings().filter((b) => b.blackPlayerId === null);
    expect(byeBoards).toHaveLength(2);
    expect(byeBoards.every((b) => b.result === "BYE")).toBe(true);
  });

  test("ineligible teams (no active player) are still sent to the engine, marked withdrawn (TRF 'Z' history)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), teamWithWithdrawn("Z", 3, 1, [1])]);
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "B" }],
      byes: [],
    });
    await callPost();
    const input = generatePairingsWithTrf.mock.calls[0][0] as {
      players: Array<{ id: string; withdrawn?: boolean }>;
    };
    const withdrawnFlags = new Map(input.players.map((p) => [p.id, p.withdrawn ?? false]));
    expect(withdrawnFlags.get("A")).toBe(false);
    expect(withdrawnFlags.get("B")).toBe(false);
    expect(withdrawnFlags.get("Z")).toBe(true);
  });

  test("cumulative MATCH points (win=1, draw=0.5, bye=1) are passed to the engine for TRF injection", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam, status: "IN_PROGRESS" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2)]);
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
      return { roundNumber: 1 };
    });
    roundFindMany.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (where.status === "COMPLETED" || where.roundNumber !== undefined) {
        return [
          {
            roundNumber: 1,
            teamPairings: [
              // A beat B 1.5-0.5 on boards; C had a bye.
              { homeTeamId: "A", awayTeamId: "B", homeScore: 1.5, awayScore: 0.5 },
              { homeTeamId: "C", awayTeamId: null, homeScore: 2, awayScore: 0 },
            ],
          },
        ];
      }
      return [];
    });
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "C" }],
      byes: [{ player: "B" }],
    });
    await callPost();
    const scores = generatePairingsWithTrf.mock.calls[0][1] as Map<string, number>;
    expect(scores.get("A")).toBe(1); // match win
    expect(scores.get("B")).toBe(0); // match loss
    expect(scores.get("C")).toBe(1); // bye counts as a full match point
  });

  /** Unrated team: every member has rating 0. */
  function unratedTeam(id: string, startingRank: number, n: number) {
    const t = team(id, startingRank, n);
    for (const m of t.members) m.player.ratingNational = 0;
    return t;
  }

  // altbach-day FINDING-03: an explained block (409), the lottery its first way out.
  test("round 1: an unrated team refuses with the explained NO_RATING_FOR_DISPLAY (lottery dialog)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam, unratedHandling: "ESTIMATE_REQUIRED" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), unratedTeam("B", 2, 2)]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "NO_RATING_FOR_DISPLAY",
      count: 1,
      affectedNames: ["B"],
      block: { code: "NO_RATING_FOR_DISPLAY", overridable: false },
    });
    expect((res.body as { block: { workarounds: { id: string }[] } }).block.workarounds[0].id).toBe("drawUnratedLottery");
    expect(generatePairingsWithTrf).not.toHaveBeenCalled();
  });

  test("round 2: a late unrated team is paired, not refused", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...swissTeam,
      status: "IN_PROGRESS",
      unratedHandling: "ESTIMATE_REQUIRED",
    });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), unratedTeam("L", 3, 2)]);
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
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "L" }],
      byes: [{ player: "B" }],
    });
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(generatePairingsWithTrf).toHaveBeenCalledTimes(1);
    const input = generatePairingsWithTrf.mock.calls[0][0] as {
      players: Array<{ id: string; rating: number }>;
    };
    expect(input.players.find((p) => p.id === "L")?.rating).toBe(0);
  });

  test("engine failure answers the ENGINE_FAILED block, raw message kept as error and detail", async () => {
    tournamentFindUnique.mockResolvedValue({ ...swissTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
    generatePairingsWithTrf.mockRejectedValue(new Error("bbpPairings exited 1"));
    const res = await callPost();
    expect(res.status).toBe(409);
    const body = res.body as {
      error: string;
      code: string;
      block: { code: string; reason: string; detail: string; overridable: boolean; workarounds: { id: string; params?: unknown }[] };
    };
    expect(body.error).toBe("bbpPairings exited 1");
    expect(body.code).toBe("ENGINE_FAILED");
    expect(body.block).toMatchObject({
      code: "ENGINE_FAILED",
      reason: "reason.ENGINE_FAILED",
      detail: "bbpPairings exited 1",
      overridable: false,
    });
    // Phase 2: the hand-made team round (filled in the team pairing editor)
    // first, then the other engine and the settings.
    expect(body.block.workarounds).toEqual([
      expect.objectContaining({ id: "pairManually" }),
      expect.objectContaining({ id: "tryOtherEngine", params: { engine: "JAVAFO", engineName: "JaVaFo" } }),
      expect.objectContaining({ id: "openSettings" }),
    ]);
    expect(txRoundCreate).not.toHaveBeenCalled();
  });
});

describe("withdrawn team members are never seated (all three team systems)", () => {
  // boardCount 2. "A" lost its board-1 player but has a reserve on board 3,
  // who moves up; "W" lost its board-2 player and has no reserve, so it
  // cannot field a full team: it is paired anyway, its board 2 lost by
  // forfeit (final review, finding 12).
  test("SWISS_TEAM: the reserve moves up; a team without a full active lineup is still paired", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "SWISS_TEAM" });
    teamFindMany.mockResolvedValue([
      teamWithWithdrawn("A", 1, 3, [1]),
      teamWithWithdrawn("B", 2, 2, []),
      teamWithWithdrawn("W", 3, 2, [2]),
    ]);
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "B" }],
      byes: [],
    });
    const res = await callPost();
    expect(res.status).toBe(201);

    const input = generatePairingsWithTrf.mock.calls[0][0] as {
      players: Array<{ id: string; withdrawn?: boolean }>;
    };
    const withdrawnFlags = new Map(input.players.map((p) => [p.id, p.withdrawn ?? false]));
    expect(withdrawnFlags.get("A")).toBe(false);
    expect(withdrawnFlags.get("W")).toBe(false);

    const seated = createdBoardPairings().flatMap((b) => [b.whitePlayerId, b.blackPlayerId]);
    expect(seated).not.toContain("A-m1");
    expect(seated).toContain("A-m2");
    expect(seated).toContain("A-m3");
  });

  test("SWISS_TEAM: a bye team's board rows seat only active members", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "SWISS_TEAM" });
    teamFindMany.mockResolvedValue([
      teamWithWithdrawn("A", 1, 2, []),
      teamWithWithdrawn("B", 2, 2, []),
      teamWithWithdrawn("C", 3, 3, [2]),
    ]);
    generatePairingsWithTrf.mockResolvedValue({
      pairings: [{ white: "A", black: "B" }],
      byes: [{ player: "C" }],
    });
    const res = await callPost();
    expect(res.status).toBe(201);
    const byeBoards = createdBoardPairings().filter((b) => b.blackPlayerId === null);
    expect(byeBoards.map((b) => [b.boardNumber, b.whitePlayerId])).toEqual([
      [1, "C-m1"],
      [2, "C-m3"],
    ]);
  });

  test("RR_TEAM: withdrawn members are skipped; a team without a full active lineup plays, its empty board lost by forfeit", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "RR_TEAM" });
    teamFindMany.mockResolvedValue([
      teamWithWithdrawn("A", 1, 3, [1]),
      teamWithWithdrawn("B", 2, 2, []),
      teamWithWithdrawn("C", 3, 2, []),
      teamWithWithdrawn("W", 4, 2, [2]),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const teamsPaired = new Set(
      createdTeamPairings().flatMap((tp) => [tp.homeTeamId, tp.awayTeamId]),
    );
    expect(teamsPaired.has("W")).toBe(true);
    const seated = createdBoardPairings().flatMap((b) => [b.whitePlayerId, b.blackPlayerId]);
    expect(seated).not.toContain("A-m1");
    expect(seated).toContain("A-m3");
    expect(seated).not.toContain("W-m2");
    // W meets each of the three others once: board 2 goes to the opponent by forfeit.
    const forfeits = createdBoardPairings().filter((b) => b.blackPlayerId === null);
    expect(forfeits).toHaveLength(3);
    expect(forfeits.every((b) => b.boardNumber === 2 && b.result === "WHITE_WIN_FORFEIT")).toBe(true);
    const wMatches = createdTeamPairings().filter((tp) => tp.homeTeamId === "W" || tp.awayTeamId === "W");
    expect(wMatches).toHaveLength(3);
    for (const m of wMatches) {
      expect(m.homeTeamId === "W" ? [m.homeScore, m.awayScore] : [m.awayScore, m.homeScore]).toEqual([0, 1]);
    }
  });

  test("KNOCKOUT_TEAM: a team short of boards stays in the bracket; its empty board is lost by forfeit", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 });
    teamFindMany.mockResolvedValue([
      teamWithWithdrawn("A", 1, 2, []),
      teamWithWithdrawn("B", 2, 2, [2]),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const [match] = createdTeamPairings();
    expect(match).toMatchObject({ homeTeamId: "A", awayTeamId: "B", homeScore: 1, awayScore: 0 });
    expect(createdBoardPairings().map((b) => [b.boardNumber, b.whitePlayerId, b.blackPlayerId, b.result])).toEqual([
      [1, "A-m1", "B-m1", "NOT_PLAYED"],
      [2, "A-m2", null, "WHITE_WIN_FORFEIT"],
    ]);
  });

  test("KNOCKOUT_TEAM: a withdrawn member is not seated; the reserve moves up", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 });
    teamFindMany.mockResolvedValue([
      teamWithWithdrawn("A", 1, 3, [2]),
      teamWithWithdrawn("B", 2, 2, []),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const seated = createdBoardPairings().flatMap((b) => [b.whitePlayerId, b.blackPlayerId]);
    expect(seated).not.toContain("A-m2");
    expect(seated).toEqual(expect.arrayContaining(["A-m1", "A-m3", "B-m1", "B-m2"]));
  });
});

/**
 * A withdrawn team (Team.active = false, docs/plans/arbiter-flexibility.md
 * Phase 2) is treated like a withdrawn player: never paired again, its played
 * matches stay. Swiss team keeps it in the engine's history as withdrawn.
 */
describe("a withdrawn team is never paired (all three team systems)", () => {
  const withdrawn = (t: ReturnType<typeof team>) => ({ ...t, active: false });

  test("SWISS_TEAM: marked withdrawn for the engine and not paired", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "SWISS_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), withdrawn(team("W", 3, 2))]);
    generatePairingsWithTrf.mockResolvedValue({ pairings: [{ white: "A", black: "B" }], byes: [] });
    const res = await callPost();
    expect(res.status).toBe(201);
    const input = generatePairingsWithTrf.mock.calls[0][0] as { players: Array<{ id: string; withdrawn?: boolean }> };
    expect(new Map(input.players.map((p) => [p.id, p.withdrawn ?? false])).get("W")).toBe(true);
    expect(createdTeamPairings().flatMap((tp) => [tp.homeTeamId, tp.awayTeamId])).not.toContain("W");
  });

  test("SWISS_TEAM: two active teams left are enough, a withdrawn third does not count", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "SWISS_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), withdrawn(team("B", 2, 2)), withdrawn(team("W", 3, 2))]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("minTwoTeamsWithMembersRequired");
  });

  test("RR_TEAM: the schedule leaves the withdrawn team out", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "RR_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2), withdrawn(team("W", 4, 2))]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const paired = new Set(createdTeamPairings().flatMap((tp) => [tp.homeTeamId, tp.awayTeamId]));
    expect(paired.has("W")).toBe(false);
    expect([...paired].filter(Boolean).sort()).toEqual(["A", "B", "C"]);
  });

  test("KNOCKOUT_TEAM: the bracket is seeded from active teams only", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), withdrawn(team("W", 3, 2))]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const paired = createdTeamPairings().flatMap((tp) => [tp.homeTeamId, tp.awayTeamId]);
    expect(paired).not.toContain("W");
    expect(paired).toEqual(expect.arrayContaining(["A", "B"]));
  });
});

// A team withdrawn while the plan was made (after its read, before the
// transaction) must not be newly paired: after the Tournament-row lock
// (markStageActive) the new rounds are re-read like the Swiss individual
// generation does (refuseWithdrawnInNewRound, Phase 4).
describe("a team withdrawn during generation refuses (409 entrantsChangedDuringGeneration)", () => {
  const withdrawnWhere = (roundIds: string[]) => ({
    where: {
      roundId: { in: roundIds },
      OR: [{ homeTeam: { active: false } }, { awayTeam: { active: false } }],
    },
  });

  function expectEntrantsChanged(res: { status: number; body: unknown }) {
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "entrantsChangedDuringGeneration",
      code: "ENTRANTS_CHANGED_DURING_GENERATION",
    });
  }

  test("SWISS_TEAM: the new round is re-read under the lock; a withdrawn team refuses", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "SWISS_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
    generatePairingsWithTrf.mockResolvedValue({ pairings: [{ white: "A", black: "B" }], byes: [] });
    expect((await callPost()).status).toBe(201);
    expect(txTeamPairingCount).toHaveBeenCalledWith(withdrawnWhere(["r1"]));

    txTeamPairingCount.mockResolvedValue(1);
    expectEntrantsChanged(await callPost());
  });

  test("RR_TEAM schedule: every round of the schedule is re-read; a withdrawn team refuses", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "RR_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2)]);
    expect((await callPost()).status).toBe(201);
    expect(txTeamPairingCount).toHaveBeenCalledWith(withdrawnWhere(["r1", "r2", "r3"]));

    txTeamPairingCount.mockResolvedValue(1);
    expectEntrantsChanged(await callPost());
  });

  test("RR_TEAM pre-filled manual round (after a conversion): a withdrawn team refuses", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...baseTeamTournament,
      type: "RR_TEAM",
      rrMode: "manual",
      status: "IN_PROGRESS",
    });
    roundFindFirst.mockResolvedValue({ id: "r0", roundNumber: 1, status: "COMPLETED" });
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS_TEAM",
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B" },
          { homeTeamId: "C", awayTeamId: "D" },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2), team("D", 4, 2)]);
    txTeamPairingCount.mockResolvedValue(1);
    expectEntrantsChanged(await callPost());
    expect(txTeamPairingCount).toHaveBeenCalledWith(withdrawnWhere(["r1"]));
  });

  test("KNOCKOUT_TEAM first round: the seeded bracket is re-read; a withdrawn team refuses", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2)]);
    expect((await callPost()).status).toBe(201);
    expect(txTeamPairingCount).toHaveBeenCalledWith(withdrawnWhere(["r1"]));

    txTeamPairingCount.mockResolvedValue(1);
    expectEntrantsChanged(await callPost());
  });

  test("KNOCKOUT_TEAM next round: winners advance whatever Team.active says, no re-check", async () => {
    tournamentFindUnique.mockResolvedValue({
      ...baseTeamTournament,
      type: "KNOCKOUT_TEAM",
      rounds: 0,
      status: "IN_PROGRESS",
      koTotalRounds: 2,
    });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2), team("D", 4, 2)]);
    roundFindFirst.mockImplementation(async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (where.status === "PENDING") return null;
      if (typeof where.status === "object" && where.status !== null && "notIn" in (where.status as object)) {
        return null;
      }
      if (where.status === "COMPLETED" && where.koBracketType === "WINNER") {
        return {
          id: "round-1",
          roundNumber: 1,
          status: "COMPLETED",
          koBracketType: "WINNER",
          koRoundIndex: 0,
          koTiebreakStage: null,
          koManualResolutions: null,
          teamPairings: [
            { homeTeamId: "A", awayTeamId: "D", homeScore: 2, awayScore: 0, koBracketSlot: 1, koMatchNumber: 1 },
            { homeTeamId: "B", awayTeamId: "C", homeScore: 2, awayScore: 0, koBracketSlot: 2, koMatchNumber: 1 },
          ],
        };
      }
      return { roundNumber: 1 };
    });
    txTeamPairingCount.mockResolvedValue(1);
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdTeamPairings()).toEqual([
      expect.objectContaining({ homeTeamId: "A", awayTeamId: "B" }),
    ]);
    expect(txTeamPairingCount).not.toHaveBeenCalled();
  });
});

describe("RR_TEAM", () => {
  const rrTeam = { ...baseTeamTournament, type: "RR_TEAM" };

  test("fewer than 3 eligible teams → 409 NOT_ENOUGH_PARTICIPANTS (minThreeTeamsForRoundRobin)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...rrTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("minThreeTeamsForRoundRobin");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "NOT_ENOUGH_PARTICIPANTS", overridable: false });
  });

  test("3 teams: full 3-round schedule, one bye teamPairing per round, rounds+status updated", async () => {
    tournamentFindUnique.mockResolvedValue({ ...rrTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2)]);
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds().map((r) => r.roundNumber).sort()).toEqual([1, 2, 3]);

    const tps = createdTeamPairings();
    const byes = tps.filter((tp) => tp.awayTeamId === null);
    const matches = tps.filter((tp) => tp.awayTeamId !== null);
    expect(byes).toHaveLength(3);
    expect(byes.every((b) => b.homeScore === 2 && b.awayScore === 0)).toBe(true);
    expect(byes.map((b) => b.homeTeamId).sort()).toEqual(["A", "B", "C"]);
    expect(matches).toHaveLength(3);
    // Each pair of teams meets exactly once.
    const keys = matches
      .map((m) => [m.homeTeamId, m.awayTeamId].sort().join("-"))
      .sort();
    expect(keys).toEqual(["A-B", "A-C", "B-C"]);

    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { rounds: 3, status: "IN_PROGRESS" },
    });
  });

  test("a team round robin converted from Swiss team pre-fills matches of teams that have not met", async () => {
    tournamentFindUnique.mockResolvedValue({ ...rrTeam, rrMode: "manual", status: "IN_PROGRESS" });
    roundFindFirst.mockResolvedValue({ id: "r1", roundNumber: 1, status: "COMPLETED" });
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS_TEAM",
        teamPairings: [
          { homeTeamId: "A", awayTeamId: "B" },
          { homeTeamId: "C", awayTeamId: "D" },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2), team("D", 4, 2)]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const matches = createdTeamPairings().map((tp) => [tp.homeTeamId, tp.awayTeamId].sort().join("-"));
    expect(matches.sort()).toEqual(["A-C", "B-D"]);
    expect(createdBoardPairings()).toHaveLength(4);
  });

  test("manual mode creates a single empty PAIRED round", async () => {
    tournamentFindUnique.mockResolvedValue({ ...rrTeam, rrMode: "manual" });
    teamFindMany.mockResolvedValue([]);
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(createdRounds()).toEqual([
      { roundNumber: 1, status: "PAIRED", tournamentId: "t1", stageId: MOCK_STAGE_ID, pairingSystem: "RR_TEAM" },
    ]);
    expect(txTeamPairingCreate).not.toHaveBeenCalled();
    expect(res.body).toEqual({ id: "r1", roundNumber: 1, status: "PAIRED" });
    // The push trigger runs (it finds no match in an empty round and sends nothing).
    expect(notifyRoundPush).toHaveBeenCalledWith("r1", "paired");
  });
});

describe("push trigger of a new team round (docs/plans/web-push-notifications.md §3)", () => {
  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s round 1 fires the paired push", async (type) => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type, rounds: type === "KNOCKOUT_TEAM" ? 0 : 3 });
    // A round robin needs three teams.
    const teams = [team("A", 1, 2, 1900), team("B", 2, 2, 1700)];
    teamFindMany.mockResolvedValue(type === "RR_TEAM" ? [...teams, team("C", 3, 2, 1600)] : teams);
    generatePairingsWithTrf.mockResolvedValue({ pairings: [{ white: "A", black: "B" }], byes: [] });
    const res = await callPost();
    expect(res.status).toBe(201);
    expect(notifyRoundPush).toHaveBeenCalledWith("r1", "paired");
  });

  test("KNOCKOUT_TEAM: a push failure does not fail the generation", async () => {
    vi.mocked(notifyRoundPush).mockRejectedValueOnce(new Error("push down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 });
    teamFindMany.mockResolvedValue([team("A", 1, 2, 1900), team("B", 2, 2, 1700)]);
    const res = await callPost();
    expect(res.status).toBe(201);
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    error.mockRestore();
  });
});

describe("KNOCKOUT_TEAM", () => {
  const koTeam = { ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 };

  // Pre-existing defect: MANUAL team seeding read teams in DB row order.
  test("loads teams in startingRank order (MANUAL seeds = Team.startingRank)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam, koSeedingMethod: "MANUAL" });
    teamFindMany.mockResolvedValue([team("A", 1, 2, 1700), team("B", 2, 2, 1900)]);
    const res = await callPost();
    expect(res.status).toBe(201);
    // The generator's entrant load (the prelude's withdrawn-team read comes first).
    const entrantLoad = teamFindMany.mock.calls.find((c) => (c[0] as { orderBy?: unknown }).orderBy !== undefined);
    expect(entrantLoad?.[0]).toMatchObject({ orderBy: { startingRank: "asc" } });
    // Manual: rank 1 (A) is the top seed although B is stronger.
    expect(createdTeamPairings()[0]).toMatchObject({ homeTeamId: "A", awayTeamId: "B" });
  });

  test("BY_RATING average tie → team name decides (like sortTeams rating_avg)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam, koSeedingMethod: "BY_RATING" });
    teamFindMany.mockResolvedValue([
      { ...team("tz", 1, 2, 1800), name: "Zeta" },
      { ...team("ta", 2, 2, 1800), name: "Alpha" },
      { ...team("tm", 3, 2, 1800), name: "Mid" },
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    // 3 teams: seed 1 (Alpha) gets the bye.
    const bye = createdTeamPairings().find((tp) => tp.awayTeamId === null);
    expect(bye).toMatchObject({ homeTeamId: "ta" });
  });

  test("R1 with 2 teams: one bracket match with slot/match numbers, boards generated, koTotalRounds=1", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2, 1900), team("B", 2, 2, 1700)]);
    const res = await callPost();
    expect(res.status).toBe(201);

    expect(createdRounds()).toEqual([
      {
        roundNumber: 1,
        status: "PAIRED",
        tournamentId: "t1",
        stageId: MOCK_STAGE_ID,
        pairingSystem: "KNOCKOUT_TEAM",
        koBracketType: "WINNER",
        koRoundIndex: 0,
      },
    ]);
    expect(createdTeamPairings()).toEqual([
      {
        roundId: "r1",
        homeTeamId: "A",
        awayTeamId: "B",
        koBracketSlot: 1,
        koMatchNumber: 1,
        matchNumber: 1,
      },
    ]);
    expect(createdBoardPairings()).toHaveLength(2);
    expect(txTournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "IN_PROGRESS", koTotalRounds: 1 },
    });
  });

  test("3 teams: top-rated team receives the bye teamPairing with matchPointsForBye", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam });
    teamFindMany.mockResolvedValue([
      team("A", 1, 2, 2000),
      team("B", 2, 2, 1800),
      team("C", 3, 2, 1600),
    ]);
    const res = await callPost();
    expect(res.status).toBe(201);
    const byeTp = createdTeamPairings().find((tp) => tp.awayTeamId === null);
    expect(byeTp).toMatchObject({
      homeTeamId: "A", // top seed by rating
      homeScore: 2, // matchPointsForBye
      koBracketSlot: 1,
      koMatchNumber: 1,
    });
  });

  test("fewer than 2 teams → 409 NOT_ENOUGH_PARTICIPANTS (minTwoTeamsRequired)", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam });
    teamFindMany.mockResolvedValue([team("A", 1, 2)]);
    const res = await callPost();
    expect(res.status).toBe(409);
    expect((res.body as { error: string }).error).toBe("minTwoTeamsRequired");
    expect((res.body as { code: string; block: { code: string; overridable: boolean } }).block).toMatchObject({ code: "NOT_ENOUGH_PARTICIPANTS", overridable: false });
  });

  test("tied team match (aggregate equal) → 409 KO_MATCH_TIED block with team-id wire shape", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam, status: "IN_PROGRESS" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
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
      if (where.status === "COMPLETED" && where.koBracketType === "WINNER") {
        return {
          id: "round-1",
          roundNumber: 1,
          status: "COMPLETED",
          koBracketType: "WINNER",
          koRoundIndex: 0,
          koTiebreakStage: null,
          koManualResolutions: null,
          teamPairings: [
            {
              homeTeamId: "A",
              awayTeamId: "B",
              homeScore: 1,
              awayScore: 1,
              koBracketSlot: 1,
              koMatchNumber: 1,
            },
          ],
        };
      }
      return { roundNumber: 1 };
    });
    const res = await callPost();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "koMatchTiedNeedsResolution",
      code: "KO_MATCH_TIED",
      roundNumber: 1,
      tiedMatches: [{ slotNumber: 1, whitePlayerId: "A", blackPlayerId: "B" }],
      block: { code: "KO_MATCH_TIED", overridable: false },
    });
    expect(txRoundCreate).not.toHaveBeenCalled();
  });

  test("decided final → tournament COMPLETED with 200 message", async () => {
    tournamentFindUnique.mockResolvedValue({ ...koTeam, status: "IN_PROGRESS" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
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
      if (where.status === "COMPLETED" && where.koBracketType === "WINNER") {
        return {
          id: "round-1",
          roundNumber: 1,
          status: "COMPLETED",
          koBracketType: "WINNER",
          koRoundIndex: 0,
          koTiebreakStage: null,
          koManualResolutions: null,
          teamPairings: [
            {
              homeTeamId: "A",
              awayTeamId: "B",
              homeScore: 2,
              awayScore: 0,
              koBracketSlot: 1,
              koMatchNumber: 1,
            },
          ],
        };
      }
      return { roundNumber: 1 };
    });
    const res = await callPost();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Tournament completed" });
    expect(tournamentUpdate).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
  });
});

// ─── R10: forced round 1 over a failed sort check, team / KO types ──────────
// The override must land on the single round-1 ROUND_GENERATED entry of the
// generator (Swiss team, RR team, KO team); the route's fallback row then
// writes nothing. Never two rows, never a silent override.
describe("forced round 1 with sort violations — audit record per type", () => {
  async function forced() {
    const { POST } = await import("../route");
    return (await POST(
      new Request("http://x/api/tournaments/t1/rounds?force=1", { method: "POST" }),
      { params: Promise.resolve({ id: "t1" }) },
    )) as unknown as { body: unknown; status: number };
  }
  const roundGeneratedCalls = async () => {
    const { logAudit } = await import("@/lib/audit");
    return vi
      .mocked(logAudit)
      .mock.calls.filter(([a]) => (a as { type: string }).type === "ROUND_GENERATED")
      .map(([a]) => a as { meta: Record<string, unknown> });
  };
  const sortCheck = async () =>
    vi.mocked((await import("@/lib/pairing/preflight-sort-check")).checkPairingOrder);

  test("SWISS_TEAM: one ROUND_GENERATED for round 1 carrying the team-order override", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "SWISS_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2)]);
    generatePairingsWithTrf.mockResolvedValue({ pairings: [{ white: "A", black: "B" }], byes: [] });
    (await sortCheck()).mockResolvedValueOnce({ teamOrder: true } as never);
    const res = await forced();
    expect(res.status).toBe(201);
    const calls = await roundGeneratedCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0].meta).toMatchObject({
      mode: "swiss-team",
      startingOrderOverride: { fideRelevant: true, violations: { teamOrder: true } },
    });
  });

  test("RR_TEAM: the all-rounds entry (contains round 1) carries the override", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "RR_TEAM" });
    teamFindMany.mockResolvedValue([team("A", 1, 2), team("B", 2, 2), team("C", 3, 2)]);
    (await sortCheck()).mockResolvedValueOnce({
      boardOrder: [{ teamId: "A", teamName: "A" }],
    } as never);
    const res = await forced();
    expect(res.status).toBe(201);
    const calls = await roundGeneratedCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0].meta).toMatchObject({
      startingOrderOverride: { fideRelevant: false, violations: { boardOrder: [{ teamId: "A" }] } },
    });
  });

  test("KNOCKOUT_TEAM: the generator's round-1 entry carries the override → exactly one row", async () => {
    tournamentFindUnique.mockResolvedValue({ ...baseTeamTournament, type: "KNOCKOUT_TEAM", rounds: 0 });
    teamFindMany.mockResolvedValue([team("A", 1, 2, 1900), team("B", 2, 2, 1700)]);
    (await sortCheck()).mockResolvedValueOnce({
      boardOrder: [{ teamId: "B", teamName: "B" }],
    } as never);
    const res = await forced();
    expect(res.status).toBe(201);
    const calls = await roundGeneratedCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0].meta).toMatchObject({
      mode: "knockout-team",
      roundNumber: 1,
      startingOrderOverride: { violations: { boardOrder: [{ teamId: "B" }] } },
    });
  });
});

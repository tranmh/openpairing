import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockFindUnique = vi.fn();
const mockTransaction = vi.fn();
const mockSyncTournamentStatus = vi.fn();

// tx-scoped mocks so individual tests can assert on args / override behavior.
const mockTxTeamPairingFindMany = vi.fn();
const mockTxTeamPairingUpdate = vi.fn();
const mockTxBoardPairingFindMany = vi.fn();
const mockTxBoardPairingUpdate = vi.fn();
const mockTxRoundUpdate = vi.fn();
const mockTxRoundFindUnique = vi.fn();
const mockTxPairingUpdate = vi.fn();
const mockTxResultDisputeUpdate = vi.fn();
const mockTxHighlightUpdateMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    resultDispute: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => mockTransaction(fn),
  },
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({
    session: { user: { id: "arbiter-of-A", role: "ARBITER" } },
  })),
}));

// The knockout later-round guard (FINDING-05) has its own tests
// (src/lib/results/__tests__/ko-later-round.test.ts): no later round here.
vi.mock("@/lib/results/ko-later-round", () => ({
  snapshotKoOutcome: vi.fn(async () => null),
  koOutcomeChangeBlock: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "arbiter-of-A" })),
}));

vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: (...args: unknown[]) => mockSyncTournamentStatus(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockTxTeamPairingFindMany.mockResolvedValue([]);
  mockTxBoardPairingFindMany.mockResolvedValue([]);
  mockTxRoundFindUnique.mockResolvedValue({ status: "IN_PROGRESS" });
  mockSyncTournamentStatus.mockResolvedValue("IN_PROGRESS");
  mockTransaction.mockImplementation(async (fn) =>
    fn({
      $queryRaw: async () => [{ status: "IN_PROGRESS" }],
      resultDispute: { update: mockTxResultDisputeUpdate, findUnique: async () => ({ status: "PENDING" }) },
      // The individual dispute's round-status step (disputeIndividualRoundStatus):
      // the game's round, the tournament's type, the round's games.
      pairing: {
        update: mockTxPairingUpdate,
        findUnique: async () => ({ roundId: "round-1" }),
        findMany: async () => [{ result: "WHITE_WIN", blackPlayerId: "b", whitePlayerId: "w", boardNumber: 1, koBracketSlot: null, koMatchNumber: null }, { result: "NOT_PLAYED", blackPlayerId: "d", whitePlayerId: "c", boardNumber: 2, koBracketSlot: null, koMatchNumber: null }],
      },
      tournament: { findUnique: async () => ({ type: "SWISS", koGamesPerMatch: 1 }) },
      boardPairing: {
        update: mockTxBoardPairingUpdate,
        findMany: mockTxBoardPairingFindMany,
      },
      teamPairing: {
        findMany: mockTxTeamPairingFindMany,
        update: mockTxTeamPairingUpdate,
      },
      round: { update: mockTxRoundUpdate, findUnique: mockTxRoundFindUnique },
      highlight: { updateMany: mockTxHighlightUpdateMany },
    }),
  );
});

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

describe("PATCH /api/tournaments/[id]/disputes/[disputeId]", () => {
  it("rejects a dispute whose pairing belongs to a DIFFERENT tournament (IDOR)", async () => {
    // Security: requireTournamentAccess(id) authorizes the caller for
    // tournament A. The route then loads the dispute by id and writes
    // results — without verifying the dispute (via pairing.round or
    // boardPairing.teamPairing.round) actually belongs to tournament A.
    // An ARBITER who owns tournament A could PATCH a disputeId that
    // lives under tournament B and tamper with B's game results.
    mockFindUnique.mockResolvedValue({
      id: "dispute-1",
      pairingId: "pairing-1",
      boardPairingId: null,
      raisedByPlayerId: "p-1",
      status: "PENDING",
      // Nested rounds drive the cross-tenant check.
      pairing: { round: { tournamentId: "tournament-B" } },
      boardPairing: null,
    });

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "RESOLVED", resolution: "OK", finalResult: "WHITE_WIN" }), {
      params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-1" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("accepts a dispute whose pairing belongs to the authorized tournament", async () => {
    mockFindUnique.mockResolvedValue({
      id: "dispute-2",
      pairingId: "pairing-2",
      boardPairingId: null,
      raisedByPlayerId: "p-1",
      status: "PENDING",
      pairing: { roundId: "round-1", round: { tournamentId: "tournament-A" } },
      boardPairing: null,
    });

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "RESOLVED", resolution: "OK", finalResult: "WHITE_WIN" }), {
      params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-2" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });

  it("rejects a board-pairing dispute whose teamPairing.round is in a different tournament", async () => {
    mockFindUnique.mockResolvedValue({
      id: "dispute-3",
      pairingId: null,
      boardPairingId: "bp-1",
      raisedByPlayerId: "p-1",
      status: "PENDING",
      pairing: null,
      boardPairing: { teamPairing: { round: { tournamentId: "tournament-B" } } },
    });

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "RESOLVED", resolution: "OK", finalResult: "BLACK_WIN" }), {
      params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-3" }),
    })) as unknown as { status: number };

    expect(res.status).toBe(404);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  describe("team-board dispute resolution recomputes teamPairing scores", () => {
    function boardDispute(overrides: Partial<Record<string, unknown>> = {}) {
      return {
        id: "dispute-4",
        pairingId: null,
        boardPairingId: "bp-4",
        raisedByPlayerId: "p-home-4",
        status: "PENDING",
        pairing: null,
        boardPairing: {
          id: "bp-4",
          teamPairingId: "tp-1",
          teamPairing: {
            id: "tp-1",
            roundId: "round-1",
            round: { tournamentId: "tournament-A" },
          },
        },
        ...overrides,
      };
    }

    it("recomputes and persists teamPairing homeScore/awayScore via calculateTeamMatchScore semantics", async () => {
      mockFindUnique.mockResolvedValue(boardDispute());

      // Team match: home is white on boards 1 and 4, black on board 2, white
      // on board 3. Before the fix, board 4 is WHITE_WIN (home wins) giving
      // home 1 + 1 (black win on bd2) + 0.5 (draw bd3) + 1 = 3.5, away 2.5.
      // The dispute flips board 4 to BLACK_WIN (home, on white, loses) —
      // home should become 1 + 1 + 0.5 + 0 = 2.5, away 0 + 0 + 0.5 + 1 = 1.5.
      mockTxTeamPairingFindMany.mockResolvedValue([
        {
          id: "tp-1",
          roundId: "round-1",
          homeTeam: { members: [{ playerId: "p-home-1" }, { playerId: "p-home-2" }, { playerId: "p-home-3" }, { playerId: "p-home-4" }] },
          boardPairings: [
            { id: "bp-1", whitePlayerId: "p-home-1", blackPlayerId: "p-away-1", result: "WHITE_WIN" },
            { id: "bp-2", whitePlayerId: "p-away-2", blackPlayerId: "p-home-2", result: "BLACK_WIN" },
            { id: "bp-3", whitePlayerId: "p-home-3", blackPlayerId: "p-away-3", result: "DRAW" },
            { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "WHITE_WIN" },
          ],
        },
      ]);
      // Re-fetched inside the tx after the board write — board 4 now BLACK_WIN.
      mockTxBoardPairingFindMany.mockResolvedValue([
        { id: "bp-1", whitePlayerId: "p-home-1", blackPlayerId: "p-away-1", result: "WHITE_WIN" },
        { id: "bp-2", whitePlayerId: "p-away-2", blackPlayerId: "p-home-2", result: "BLACK_WIN" },
        { id: "bp-3", whitePlayerId: "p-home-3", blackPlayerId: "p-away-3", result: "DRAW" },
        { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "BLACK_WIN" },
      ]);

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "RESOLVED", resolution: "Board 4 result corrected", finalResult: "BLACK_WIN" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-4" }) },
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(mockTxBoardPairingUpdate).toHaveBeenCalledWith({
        where: { id: "bp-4" },
        data: { result: "BLACK_WIN" },
      });
      expect(mockTxTeamPairingUpdate).toHaveBeenCalledWith({
        where: { id: "tp-1" },
        data: { homeScore: 2.5, awayScore: 1.5 },
      });
    });

    it("matches the reported failure scenario: 3.5-2.5 home match becomes 2.5-3.5 after board 4 flips", async () => {
      mockFindUnique.mockResolvedValue(boardDispute());

      // Six boards, home on white throughout. Before the dispute:
      // bd1 WIN, bd2 WIN, bd3 DRAW, bd4 WIN (disputed), bd5 LOSS, bd6 LOSS
      // -> home = 1+1+0.5+1+0+0 = 3.5, away = 0+0+0.5+0+1+1 = 2.5.
      mockTxTeamPairingFindMany.mockResolvedValue([
        {
          id: "tp-1",
          roundId: "round-1",
          homeTeam: {
            members: [
              { playerId: "p-home-1" },
              { playerId: "p-home-2" },
              { playerId: "p-home-3" },
              { playerId: "p-home-4" },
              { playerId: "p-home-5" },
              { playerId: "p-home-6" },
            ],
          },
          boardPairings: [
            { id: "bp-1", whitePlayerId: "p-home-1", blackPlayerId: "p-away-1", result: "WHITE_WIN" },
            { id: "bp-2", whitePlayerId: "p-home-2", blackPlayerId: "p-away-2", result: "WHITE_WIN" },
            { id: "bp-3", whitePlayerId: "p-home-3", blackPlayerId: "p-away-3", result: "DRAW" },
            { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "WHITE_WIN" },
            { id: "bp-5", whitePlayerId: "p-home-5", blackPlayerId: "p-away-5", result: "BLACK_WIN" },
            { id: "bp-6", whitePlayerId: "p-home-6", blackPlayerId: "p-away-6", result: "BLACK_WIN" },
          ],
        },
      ]);
      // Dispute flips board 4 WHITE_WIN -> BLACK_WIN (home loses that
      // board instead of winning it): home = 1+1+0.5+0+0+0 = 2.5,
      // away = 0+0+0.5+1+1+1 = 3.5.
      mockTxBoardPairingFindMany.mockResolvedValue([
        { id: "bp-1", whitePlayerId: "p-home-1", blackPlayerId: "p-away-1", result: "WHITE_WIN" },
        { id: "bp-2", whitePlayerId: "p-home-2", blackPlayerId: "p-away-2", result: "WHITE_WIN" },
        { id: "bp-3", whitePlayerId: "p-home-3", blackPlayerId: "p-away-3", result: "DRAW" },
        { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "BLACK_WIN" },
        { id: "bp-5", whitePlayerId: "p-home-5", blackPlayerId: "p-away-5", result: "BLACK_WIN" },
        { id: "bp-6", whitePlayerId: "p-home-6", blackPlayerId: "p-away-6", result: "BLACK_WIN" },
      ]);

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "RESOLVED", resolution: "Board 4 overturned on appeal", finalResult: "BLACK_WIN" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-4" }) },
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(mockTxTeamPairingUpdate).toHaveBeenCalledWith({
        where: { id: "tp-1" },
        data: { homeScore: 2.5, awayScore: 3.5 },
      });
    });

    it("calls syncTournamentStatus after a resolution that changes results", async () => {
      mockFindUnique.mockResolvedValue(boardDispute());
      mockTxTeamPairingFindMany.mockResolvedValue([
        {
          id: "tp-1",
          roundId: "round-1",
          homeTeam: { members: [{ playerId: "p-home-4" }] },
          boardPairings: [
            { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "WHITE_WIN" },
          ],
        },
      ]);
      mockTxBoardPairingFindMany.mockResolvedValue([
        { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "BLACK_WIN" },
      ]);

      const { PATCH } = await import("../route");
      await PATCH(
        fakeRequest({ status: "RESOLVED", resolution: "flip", finalResult: "BLACK_WIN" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-4" }) },
      );

      expect(mockSyncTournamentStatus).toHaveBeenCalledWith("tournament-A");
    });

    it("reopens a COMPLETED round to IN_PROGRESS when finalResult is NOT_PLAYED", async () => {
      mockFindUnique.mockResolvedValue(boardDispute());
      mockTxTeamPairingFindMany.mockResolvedValue([
        {
          id: "tp-1",
          roundId: "round-1",
          homeTeam: { members: [{ playerId: "p-home-4" }] },
          boardPairings: [
            { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "WHITE_WIN" },
          ],
        },
      ]);
      // The board dispute reverts the result to NOT_PLAYED — the board still
      // has a black player, so it counts as "unplayed" for round-status purposes.
      mockTxBoardPairingFindMany.mockResolvedValue([
        { id: "bp-4", whitePlayerId: "p-home-4", blackPlayerId: "p-away-4", result: "NOT_PLAYED" },
      ]);
      mockTxRoundFindUnique.mockResolvedValue({ status: "COMPLETED" });

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "RESOLVED", resolution: "Result withdrawn pending replay", finalResult: "NOT_PLAYED" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-4" }) },
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(mockTxRoundUpdate).toHaveBeenCalledWith({
        where: { id: "round-1" },
        data: { status: "IN_PROGRESS" },
      });
      expect(mockSyncTournamentStatus).toHaveBeenCalledWith("tournament-A");
    });

    it("does NOT touch teamPairing scores or call syncTournamentStatus for a REJECTED dispute", async () => {
      mockFindUnique.mockResolvedValue(boardDispute({ status: "PENDING" }));

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "REJECTED", resolution: "Not enough evidence" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-4" }) },
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(mockTxBoardPairingUpdate).not.toHaveBeenCalled();
      expect(mockTxTeamPairingFindMany).not.toHaveBeenCalled();
      expect(mockTxTeamPairingUpdate).not.toHaveBeenCalled();
      expect(mockSyncTournamentStatus).not.toHaveBeenCalled();
    });
  });

  describe("individual-pairing dispute resolution", () => {
    function pairingDispute(overrides: Partial<Record<string, unknown>> = {}) {
      return {
        id: "dispute-5",
        pairingId: "pairing-5",
        boardPairingId: null,
        raisedByPlayerId: "p-1",
        status: "PENDING",
        pairing: { id: "pairing-5", roundId: "round-1", round: { tournamentId: "tournament-A" } },
        boardPairing: null,
        ...overrides,
      };
    }

    it("writes the pairing result and calls syncTournamentStatus on RESOLVED", async () => {
      mockFindUnique.mockResolvedValue(pairingDispute());

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "RESOLVED", resolution: "Corrected", finalResult: "WHITE_WIN" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-5" }) },
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(mockTxPairingUpdate).toHaveBeenCalledWith({
        where: { id: "pairing-5" },
        data: { result: "WHITE_WIN" },
      });
      expect(mockSyncTournamentStatus).toHaveBeenCalledWith("tournament-A");
    });

    it("a final result that flips a knockout match a later round was paired from → 409 KO_RESULT_LATER_ROUND, no sync (FINDING-05)", async () => {
      const { snapshotKoOutcome, koOutcomeChangeBlock } = await import("@/lib/results/ko-later-round");
      vi.mocked(snapshotKoOutcome).mockResolvedValueOnce({} as never);
      vi.mocked(koOutcomeChangeBlock).mockResolvedValueOnce({
        code: "KO_RESULT_LATER_ROUND",
        error: { ns: "tournamentApi", key: "koResultChangesLaterRound" },
        params: { roundNumber: 1, laterRound: 2, latestRound: 2 },
        workaroundParams: { deleteRound: { roundNumber: 2 } },
      });
      mockFindUnique.mockResolvedValue(pairingDispute());

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "RESOLVED", resolution: "Corrected", finalResult: "BLACK_WIN" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-5" }) },
      )) as unknown as { status: number; body: unknown };

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "KO_RESULT_LATER_ROUND" });
      expect(mockSyncTournamentStatus).not.toHaveBeenCalled();
    });

    it("does not call syncTournamentStatus for a REJECTED individual dispute", async () => {
      mockFindUnique.mockResolvedValue(pairingDispute());

      const { PATCH } = await import("../route");
      const res = (await PATCH(
        fakeRequest({ status: "REJECTED", resolution: "Not enough evidence" }),
        { params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-5" }) },
      )) as unknown as { status: number };

      expect(res.status).toBe(200);
      expect(mockTxPairingUpdate).not.toHaveBeenCalled();
      expect(mockSyncTournamentStatus).not.toHaveBeenCalled();
    });
  });
});

describe("PATCH dispute — round deleted while the decision waited (G5)", () => {
  it("the lock finds no round (the dispute went with it) → 404 disputeNotFound, nothing written", async () => {
    mockTransaction.mockImplementation(async (fn) =>
      fn({
        $queryRaw: async () => [],
        resultDispute: { update: mockTxResultDisputeUpdate, findUnique: async () => null },
        pairing: { update: mockTxPairingUpdate },
      }),
    );
    mockFindUnique.mockResolvedValue({
      id: "dispute-2",
      pairingId: "pairing-2",
      boardPairingId: null,
      raisedByPlayerId: "p-1",
      status: "PENDING",
      pairing: { roundId: "round-1", round: { tournamentId: "tournament-A" } },
      boardPairing: null,
    });

    const { PATCH } = await import("../route");
    const res = (await PATCH(fakeRequest({ status: "RESOLVED", resolution: "OK", finalResult: "WHITE_WIN" }), {
      params: Promise.resolve({ id: "tournament-A", disputeId: "dispute-2" }),
    })) as unknown as { status: number; body: unknown };

    expect(res).toEqual({ status: 404, body: { error: "disputeNotFound" } });
    expect(mockTxResultDisputeUpdate).not.toHaveBeenCalled();
    expect(mockTxPairingUpdate).not.toHaveBeenCalled();
  });
});

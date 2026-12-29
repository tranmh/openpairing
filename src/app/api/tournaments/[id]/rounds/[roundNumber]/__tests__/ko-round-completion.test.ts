/// <reference types="vitest/globals" />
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
  requireAuth: vi.fn(),
  requireTournamentAccess: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    stage: {
      findMany: vi.fn().mockResolvedValue([{ status: "ACTIVE" }]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    round: {
      findUnique: vi.fn(),
      update: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
    },
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    pairing: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    boardPairing: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    teamPairing: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
  systemActor: vi.fn(() => ({ type: "system", label: "auto-status" })),
}));

vi.mock("@/lib/pairing/team-score", () => ({
  calculateTeamMatchScore: vi.fn(() => ({ homeScore: 0, awayScore: 0 })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockRoundUpdate = vi.mocked(db.round.update);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockPairingUpdate = vi.mocked(db.pairing.update);
const mockPairingFindMany = vi.mocked(db.pairing.findMany);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1/rounds/1",
  } as Request;
}

const params = Promise.resolve({ id: "t1", roundNumber: "1" });

const baseRoundPairings = [
  // slot 1: 4 player vs 4 player KO match, 5 games per match
  { id: "p1-g1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, blackPlayerId: "pB", whitePlayerId: "pA", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p1-g2", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 2, blackPlayerId: "pB", whitePlayerId: "pA", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p1-g3", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 3, blackPlayerId: "pB", whitePlayerId: "pA", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p1-g4", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 4, blackPlayerId: "pB", whitePlayerId: "pA", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p1-g5", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 5, blackPlayerId: "pB", whitePlayerId: "pA", result: "NOT_PLAYED", roundId: "r1" },
  // slot 2:
  { id: "p2-g1", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 1, blackPlayerId: "pD", whitePlayerId: "pC", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p2-g2", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 2, blackPlayerId: "pD", whitePlayerId: "pC", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p2-g3", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 3, blackPlayerId: "pD", whitePlayerId: "pC", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p2-g4", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 4, blackPlayerId: "pD", whitePlayerId: "pC", result: "NOT_PLAYED", roundId: "r1" },
  { id: "p2-g5", boardNumber: 2, koBracketSlot: 2, koMatchNumber: 5, blackPlayerId: "pD", whitePlayerId: "pC", result: "NOT_PLAYED", roundId: "r1" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  mockRoundFindUnique.mockResolvedValue({
    id: "r1",
    tournamentId: "t1",
    roundNumber: 1,
    status: "PAIRED",
    pairings: baseRoundPairings,
  } as never);
  mockTournamentFindUnique.mockResolvedValue({
    type: "KNOCKOUT",
    koGamesPerMatch: 5,
  } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The round row lock answers the status the pre-read saw.
      $queryRaw: async () => [{ status: ((await mockRoundFindUnique.getMockImplementation()?.({} as never)) as { status?: string } | null)?.status }],
      pairing: {
        update: mockPairingUpdate,
        findMany: mockPairingFindMany,
      },
      round: { update: mockRoundUpdate },
      tournamentAuditEvent: { create: vi.fn().mockResolvedValue({}) },
    });
  });
  mockRoundUpdate.mockResolvedValue({} as never);
  mockPairingUpdate.mockResolvedValue({} as never);
});

describe("PATCH /api/tournaments/[id]/rounds/[roundNumber] — KO match-decided round completion", () => {
  async function callPatch(body: unknown) {
    const { PATCH } = await import("../route");
    return PATCH(makeRequest(body), { params }) as Promise<{
      body: unknown;
      status: number;
    }>;
  }

  test("marks round COMPLETED when both 5-game matches are decided 3-0 with 2 games still NOT_PLAYED", async () => {
    // Two slots, each with 3 played games (3-0) and 2 NOT_PLAYED.
    const updatedPairings = [
      // slot 1: 3-0 white sweep
      { id: "p1-g1", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "WHITE_WIN" },
      { id: "p1-g2", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "WHITE_WIN" },
      { id: "p1-g3", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "WHITE_WIN" },
      { id: "p1-g4", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      { id: "p1-g5", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      // slot 2: 0-3 black sweep
      { id: "p2-g1", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "BLACK_WIN" },
      { id: "p2-g2", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "BLACK_WIN" },
      { id: "p2-g3", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "BLACK_WIN" },
      { id: "p2-g4", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
      { id: "p2-g5", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
    ];
    mockPairingFindMany.mockResolvedValue(updatedPairings as never);

    const res = await callPatch({
      results: [
        { pairingId: "p1-g3", result: "WHITE_WIN" },
        { pairingId: "p2-g3", result: "BLACK_WIN" },
      ],
    });

    expect(res.status).toBe(200);
    expect(mockRoundUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "COMPLETED" },
    });
  });

  test("keeps round IN_PROGRESS when one slot is still ongoing (1-1 in 5)", async () => {
    const updatedPairings = [
      // slot 1: ongoing 1-1
      { id: "p1-g1", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "WHITE_WIN" },
      { id: "p1-g2", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "BLACK_WIN" },
      { id: "p1-g3", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      { id: "p1-g4", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      { id: "p1-g5", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      // slot 2: decided
      { id: "p2-g1", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "WHITE_WIN" },
      { id: "p2-g2", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "WHITE_WIN" },
      { id: "p2-g3", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "WHITE_WIN" },
      { id: "p2-g4", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
      { id: "p2-g5", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
    ];
    mockPairingFindMany.mockResolvedValue(updatedPairings as never);

    const res = await callPatch({
      results: [{ pairingId: "p1-g2", result: "BLACK_WIN" }],
    });

    expect(res.status).toBe(200);
    // Should mark IN_PROGRESS, not COMPLETED
    const updateCalls = mockRoundUpdate.mock.calls;
    expect(updateCalls).toContainEqual([
      { where: { id: "r1" }, data: { status: "IN_PROGRESS" } },
    ]);
    expect(updateCalls).not.toContainEqual([
      { where: { id: "r1" }, data: { status: "COMPLETED" } },
    ]);
  });

  test("regression: bug-report scenario — 4-player KO with koGamesPerMatch=5 and only 2/10 games played stays IN_PROGRESS, not stuck-at-PAIRED", async () => {
    // The reported bug: round status stays at IN_PROGRESS but the user
    // sees no path forward. After this fix, the round should go to
    // IN_PROGRESS (not COMPLETED) because no slot is yet decided.
    const updatedPairings = [
      // slot 1: only game 1 played, 1-0
      { id: "p1-g1", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "WHITE_WIN" },
      { id: "p1-g2", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      { id: "p1-g3", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      { id: "p1-g4", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      { id: "p1-g5", roundId: "r1", boardNumber: 1, koBracketSlot: 1, blackPlayerId: "pB", result: "NOT_PLAYED" },
      // slot 2: only game 1 played, 0-1
      { id: "p2-g1", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "BLACK_WIN" },
      { id: "p2-g2", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
      { id: "p2-g3", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
      { id: "p2-g4", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
      { id: "p2-g5", roundId: "r1", boardNumber: 2, koBracketSlot: 2, blackPlayerId: "pD", result: "NOT_PLAYED" },
    ];
    mockPairingFindMany.mockResolvedValue(updatedPairings as never);

    const res = await callPatch({
      results: [
        { pairingId: "p1-g1", result: "WHITE_WIN" },
        { pairingId: "p2-g1", result: "BLACK_WIN" },
      ],
    });

    expect(res.status).toBe(200);
    const updateCalls = mockRoundUpdate.mock.calls;
    expect(updateCalls).not.toContainEqual([
      { where: { id: "r1" }, data: { status: "COMPLETED" } },
    ]);
  });

  test("non-KO tournament (SWISS) keeps existing 'every result entered' completion check", async () => {
    mockTournamentFindUnique.mockResolvedValue({
      type: "SWISS",
      koGamesPerMatch: 1,
    } as never);
    mockRoundFindUnique.mockResolvedValue({
      id: "r1",
      tournamentId: "t1",
      roundNumber: 1,
      status: "PAIRED",
      pairings: [
        { id: "p1", boardNumber: 1, koBracketSlot: null, koMatchNumber: null, blackPlayerId: "pB", whitePlayerId: "pA", result: "NOT_PLAYED", roundId: "r1" },
        { id: "p2", boardNumber: 2, koBracketSlot: null, koMatchNumber: null, blackPlayerId: "pD", whitePlayerId: "pC", result: "NOT_PLAYED", roundId: "r1" },
      ],
    } as never);
    const updatedPairings = [
      { id: "p1", roundId: "r1", boardNumber: 1, koBracketSlot: null, blackPlayerId: "pB", result: "WHITE_WIN" },
      { id: "p2", roundId: "r1", boardNumber: 2, koBracketSlot: null, blackPlayerId: "pD", result: "BLACK_WIN" },
    ];
    mockPairingFindMany.mockResolvedValue(updatedPairings as never);

    const res = await callPatch({
      results: [
        { pairingId: "p1", result: "WHITE_WIN" },
        { pairingId: "p2", result: "BLACK_WIN" },
      ],
    });

    expect(res.status).toBe(200);
    expect(mockRoundUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "COMPLETED" },
    });
  });
});

/**
 * Final review, finding 9: a Swiss tournament with an appended knockout stage
 * keeps `type: "SWISS"`; the round's own system (stamped, else its stage's)
 * decides whether the knockout completion rule applies.
 */
describe("PATCH result entry — a knockout stage of a Swiss pipeline", () => {
  const decidedTwoNil = [
    { id: "k-g1", roundId: "r1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 1, whitePlayerId: "pA", blackPlayerId: "pB", result: "WHITE_WIN" },
    { id: "k-g2", roundId: "r1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 2, whitePlayerId: "pB", blackPlayerId: "pA", result: "BLACK_WIN" },
    { id: "k-g3", roundId: "r1", boardNumber: 1, koBracketSlot: 1, koMatchNumber: 3, whitePlayerId: "pA", blackPlayerId: "pB", result: "NOT_PLAYED" },
  ];
  const roundRow = (extra: Record<string, unknown>) => ({
    id: "r1",
    tournamentId: "t1",
    roundNumber: 1,
    status: "IN_PROGRESS",
    koTiebreakStage: null,
    stageId: "s-ko",
    pairings: decidedTwoNil.map((p) => (p.id === "k-g2" ? { ...p, result: "NOT_PLAYED" } : p)),
    ...extra,
  });

  async function callPatch(body: unknown) {
    const { PATCH } = await import("../route");
    return PATCH(makeRequest(body), { params }) as Promise<{ body: unknown; status: number }>;
  }

  test("a 2–0 in a best of three completes the round (stamped KNOCKOUT)", async () => {
    mockTournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: 3 } as never);
    mockRoundFindUnique.mockResolvedValue(roundRow({ pairingSystem: "KNOCKOUT", koRoundIndex: 1 }) as never);
    mockPairingFindMany.mockResolvedValue(decidedTwoNil as never);
    const res = await callPatch({ results: [{ pairingId: "k-g2", result: "BLACK_WIN" }] });
    expect(res.status).toBe(200);
    expect(mockRoundUpdate).toHaveBeenCalledWith({ where: { id: "r1" }, data: { status: "COMPLETED" } });
  });

  test("an unstamped round: the stage's KNOCKOUT system decides", async () => {
    mockTournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: 3 } as never);
    mockRoundFindUnique.mockResolvedValue(roundRow({ pairingSystem: null }) as never);
    vi.mocked(db.stage.findUnique).mockResolvedValue({ pairingSystem: "KNOCKOUT" } as never);
    mockPairingFindMany.mockResolvedValue(decidedTwoNil as never);
    const res = await callPatch({ results: [{ pairingId: "k-g2", result: "BLACK_WIN" }] });
    expect(res.status).toBe(200);
    expect(mockRoundUpdate).toHaveBeenCalledWith({ where: { id: "r1" }, data: { status: "COMPLETED" } });
  });
});

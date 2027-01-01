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
  requireTournamentAccess: vi.fn(),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const completedRoundFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const pairingDeleteMany = vi.fn();
const pairingCreate = vi.fn();
const pairingFindMany = vi.fn().mockResolvedValue([]);
const excludedRoundUpdateMany = vi.fn();
const auditCreate = vi.fn().mockResolvedValue({ id: "audit-1" });
const transaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: tournamentFindUnique },
    round: { findUnique: roundFindUnique, findMany: completedRoundFindMany },
    excludedRound: { findMany: excludedRoundFindMany },
    player: { findMany: playerFindMany },
    forbiddenPair: { findMany: forbiddenPairFindMany },
    pairing: { deleteMany: pairingDeleteMany, create: pairingCreate, findMany: pairingFindMany },
    tournamentAuditEvent: { create: auditCreate },
    // The full regenerate's started-online-game check (none here).
    onlineGame: { findFirst: async () => null },
    $transaction: transaction,
  },
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings })),
}));

vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: vi.fn(() => ({})),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const params = Promise.resolve({ id: "t1", roundNumber: "3" });

beforeEach(() => {
  vi.resetAllMocks();
  pairingFindMany.mockResolvedValue([]);
  auditCreate.mockResolvedValue({ id: "audit-1" });
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  tournamentFindUnique.mockResolvedValue({
    id: "t1",
    type: "SWISS",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    pairingEngine: "BBP_PAIRINGS",
    pairingAlgorithm: "DUTCH",
    accelerationType: "NONE",
    initialColor: "AUTO",
    clubProtection: false,
    rounds: 7,
    sortingDisplay: "NATIONAL_RATING",
  });
  roundFindUnique.mockResolvedValueOnce({ id: "round3-id", status: "PAIRED", roundNumber: 3 });
  // After-update read at end of route
  roundFindUnique.mockResolvedValueOnce({ id: "round3-id", pairings: [] });
  completedRoundFindMany.mockResolvedValue([]);
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairings.mockResolvedValue({
    pairings: [{ white: "pA", black: "pB" }],
    byes: [],
  });
  // $transaction immediately invokes its callback with a tx that proxies to our mocks
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      $queryRaw: async () => [{ status: "PAIRED" }],
      pairing: {
        deleteMany: pairingDeleteMany,
        create: pairingCreate,
        findMany: pairingFindMany,
        findFirst: async () => null,
      },
      onlineGame: { findFirst: async () => null },
      excludedRound: { updateMany: excludedRoundUpdateMany },
      // deleteOnlineMirror: the mirror rows of the online games deleted with their pairings.
      broadcastGame: { deleteMany: async () => ({ count: 0 }) },
      tournamentAuditEvent: { create: auditCreate },
    }))
  );
});

describe("POST /api/tournaments/[id]/rounds/[roundNumber]/regenerate — excluded byes", () => {
  async function callPost() {
    const { POST } = await import("../route");
    return POST(new Request("http://x"), { params }) as Promise<{ body: unknown; status: number }>;
  }

  test("creates a HALF_POINT_BYE Pairing row for each ExcludedRound player when pointsForRequestedBye=0.5", async () => {
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pZ" }]);
    playerFindMany.mockResolvedValue([
      { id: "pA", active: true, ratingNational: 1900, ratingInternational: 0, clubNumber: null },
      { id: "pB", active: true, ratingNational: 1850, ratingInternational: 0, clubNumber: null },
      { id: "pZ", active: true, ratingNational: 1700, ratingInternational: 0, clubNumber: null },
    ]);

    await callPost();

    // The engine should be called with pZ filtered out / inactive
    expect(generatePairings).toHaveBeenCalled();

    // Two pairing.create calls: one for pA-pB (NOT_PLAYED), one for pZ (HALF_POINT_BYE)
    const calls = pairingCreate.mock.calls.map((c) => c[0].data);
    const byeRow = calls.find((d) => d.whitePlayerId === "pZ");
    expect(byeRow).toBeDefined();
    expect(byeRow.blackPlayerId).toBeNull();
    expect(byeRow.result).toBe("HALF_POINT_BYE");
    expect(byeRow.roundId).toBe("round3-id");
  });

  // D4 Q6: FIDE C.04.2 Art. 3.2 — a participant who withdrew is no longer
  // paired; an exclusion still on file gives them no requested-bye row.
  test("a withdrawn player with an exclusion still on file gets no row", async () => {
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pZ" }, { playerId: "pW" }]);
    playerFindMany.mockResolvedValue([
      { id: "pA", active: true, ratingNational: 1900, ratingInternational: 0, clubNumber: null },
      { id: "pB", active: true, ratingNational: 1850, ratingInternational: 0, clubNumber: null },
      { id: "pZ", active: true, ratingNational: 1700, ratingInternational: 0, clubNumber: null },
      { id: "pW", active: false, ratingNational: 1600, ratingInternational: 0, clubNumber: null },
    ]);

    await callPost();

    const rows = pairingCreate.mock.calls.map((c) => c[0].data);
    expect(rows.map((d) => d.whitePlayerId).sort()).toEqual(["pA", "pZ"]);
    expect(rows.some((d) => d.whitePlayerId === "pW" || d.blackPlayerId === "pW")).toBe(false);
  });

  test("uses BYE (full point) when pointsForRequestedBye=1", async () => {
    tournamentFindUnique.mockResolvedValueOnce({
      id: "t1",
      type: "SWISS",
      pointsForBye: 1,
      pointsForRequestedBye: 1,
      pairingEngine: "BBP_PAIRINGS",
      pairingAlgorithm: "DUTCH",
      accelerationType: "NONE",
      initialColor: "AUTO",
      clubProtection: false,
      rounds: 7,
      sortingDisplay: "NATIONAL_RATING",
    });
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pZ" }]);
    playerFindMany.mockResolvedValue([
      { id: "pA", active: true, ratingNational: 1900, ratingInternational: 0, clubNumber: null },
      { id: "pB", active: true, ratingNational: 1850, ratingInternational: 0, clubNumber: null },
      { id: "pZ", active: true, ratingNational: 1700, ratingInternational: 0, clubNumber: null },
    ]);

    await callPost();

    const calls = pairingCreate.mock.calls.map((c) => c[0].data);
    const byeRow = calls.find((d) => d.whitePlayerId === "pZ");
    expect(byeRow.result).toBe("BYE");
  });

  test("uses ZERO_POINT_BYE when pointsForRequestedBye=0", async () => {
    tournamentFindUnique.mockResolvedValueOnce({
      id: "t1",
      type: "SWISS",
      pointsForBye: 1,
      pointsForRequestedBye: 0,
      pairingEngine: "BBP_PAIRINGS",
      pairingAlgorithm: "DUTCH",
      accelerationType: "NONE",
      initialColor: "AUTO",
      clubProtection: false,
      rounds: 7,
      sortingDisplay: "NATIONAL_RATING",
    });
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pZ" }]);
    playerFindMany.mockResolvedValue([
      { id: "pA", active: true, ratingNational: 1900, ratingInternational: 0, clubNumber: null },
      { id: "pB", active: true, ratingNational: 1850, ratingInternational: 0, clubNumber: null },
      { id: "pZ", active: true, ratingNational: 1700, ratingInternational: 0, clubNumber: null },
    ]);

    await callPost();

    const calls = pairingCreate.mock.calls.map((c) => c[0].data);
    const byeRow = calls.find((d) => d.whitePlayerId === "pZ");
    expect(byeRow.result).toBe("ZERO_POINT_BYE");
  });

  test("excludes REJECTED requests from the read and approves PENDING ones it applies", async () => {
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pZ" }]);
    playerFindMany.mockResolvedValue([
      { id: "pA", active: true, ratingNational: 1900, ratingInternational: 0, clubNumber: null },
      { id: "pB", active: true, ratingNational: 1850, ratingInternational: 0, clubNumber: null },
      { id: "pZ", active: true, ratingNational: 1700, ratingInternational: 0, clubNumber: null },
    ]);

    await callPost();

    // Read must not pick up REJECTED requests
    const where = excludedRoundFindMany.mock.calls[0][0].where;
    expect(where.roundId).toBe("round3-id");
    expect(where.status).toEqual({ in: ["AUTO", "APPROVED", "PENDING"] });

    // Applying a regenerate is the arbiter's approval: PENDING → APPROVED,
    // so the player's portal stops showing a stale "pending" state.
    expect(excludedRoundUpdateMany).toHaveBeenCalledWith({
      where: { roundId: "round3-id", status: "PENDING" },
      data: { status: "APPROVED" },
    });
  });

  test("creates no extra Pairing rows when no ExcludedRound entries exist", async () => {
    excludedRoundFindMany.mockResolvedValue([]);
    playerFindMany.mockResolvedValue([
      { id: "pA", active: true, ratingNational: 1900, ratingInternational: 0, clubNumber: null },
      { id: "pB", active: true, ratingNational: 1850, ratingInternational: 0, clubNumber: null },
    ]);

    await callPost();

    const calls = pairingCreate.mock.calls.map((c) => c[0].data);
    expect(calls.find((d) => d.result === "HALF_POINT_BYE")).toBeUndefined();
  });
});

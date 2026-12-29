/**
 * Result-entry edges of PATCH /rounds/[roundNumber] (individual branch):
 * pairing-scope validation, bye protection, the Zod result-code allow-list
 * (bye codes are NOT writable through the results PATCH), round-status
 * transitions, and the behavioral entry-vs-override audit/backup contract
 * (auto-backup-coverage.test.ts only greps the source for these).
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
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
// The knockout later-round guard (FINDING-05) has its own tests
// (src/lib/results/__tests__/ko-later-round.test.ts): no later round here.
vi.mock("@/lib/results/ko-later-round", () => ({
  snapshotKoOutcome: vi.fn(async () => null),
  koOutcomeChangeBlock: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => null),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const transaction = vi.fn();
const txPairingUpdate = vi.fn();
const txPairingFindMany = vi.fn();
const txRoundUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { syncTournamentStatus } from "@/lib/tournament-status";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockAudit = vi.mocked(logAudit);
const mockBackup = vi.mocked(createAutoBackup);
const mockSync = vi.mocked(syncTournamentStatus);

const basePairings = [
  { id: "pr1", whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" },
  { id: "pr2", whitePlayerId: "p3", blackPlayerId: "p4", result: "NOT_PLAYED" },
  { id: "bye1", whitePlayerId: "p5", blackPlayerId: null, result: "BYE" },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: null });
  roundFindUnique.mockResolvedValue({
    id: "round-1",
    roundNumber: 1,
    status: "PAIRED",
    koTiebreakStage: null,
    pairings: basePairings.map((p) => ({ ...p })),
  });
  txPairingFindMany.mockResolvedValue(basePairings.map((p) => ({ ...p })));
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      // The round row lock answers the status the pre-read saw.
      $queryRaw: async () => [{ status: ((await roundFindUnique.getMockImplementation()?.()) as { status?: string } | null)?.status }],
      pairing: { update: txPairingUpdate, findMany: txPairingFindMany },
      round: { update: txRoundUpdate },
    })
  );
});

function callPatch(body: unknown) {
  return import("../route").then(({ PATCH }) =>
    PATCH(
      new Request("http://x/api/tournaments/t1/rounds/1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "t1", roundNumber: "1" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("PATCH results — scope validation", () => {
  test("pairingId from another round → 400 pairingNotInRound, transaction never starts", async () => {
    const res = await callPatch({
      results: [{ pairingId: "foreign", result: "WHITE_WIN" }],
    });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("pairingNotInRound");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("result on a bye pairing → 400 cannotUpdateByeResult", async () => {
    const res = await callPatch({
      results: [{ pairingId: "bye1", result: "WHITE_WIN" }],
    });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("cannotUpdateByeResult");
    expect(transaction).not.toHaveBeenCalled();
  });

  test.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE", "1-0", "white_win"])(
    "result code %s is rejected by the schema with 400 validationFailed",
    async (code) => {
      const res = await callPatch({ results: [{ pairingId: "pr1", result: code }] });
      expect(res.status).toBe(400);
      expect((res.body as { error: string }).error).toBe("validationFailed");
      expect(transaction).not.toHaveBeenCalled();
    }
  );

  test("empty results array → 400 validationFailed (min 1)", async () => {
    const res = await callPatch({ results: [] });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
  });
});

describe("PATCH results — round status transitions", () => {
  test("partial results on a PAIRED round move it to IN_PROGRESS", async () => {
    txPairingFindMany.mockResolvedValue([
      { ...basePairings[0], result: "WHITE_WIN" },
      { ...basePairings[1] }, // still NOT_PLAYED
      { ...basePairings[2] },
    ]);
    const res = await callPatch({
      results: [{ pairingId: "pr1", result: "WHITE_WIN" }],
    });
    expect(res.status).toBe(200);
    expect(txRoundUpdate).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "IN_PROGRESS" },
    });
  });

  test("all results in → round COMPLETED (byes never block completion)", async () => {
    txPairingFindMany.mockResolvedValue([
      { ...basePairings[0], result: "WHITE_WIN" },
      { ...basePairings[1], result: "DRAW" },
      { ...basePairings[2] }, // bye row already carries BYE
    ]);
    await callPatch({
      results: [
        { pairingId: "pr1", result: "WHITE_WIN" },
        { pairingId: "pr2", result: "DRAW" },
      ],
    });
    expect(txRoundUpdate).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "COMPLETED" },
    });
    // Tournament-status sync runs after the transaction.
    expect(mockSync).toHaveBeenCalledWith("t1");
  });
});

describe("PATCH results — entry vs override contract (behavioral)", () => {
  test("first-time entry: NO auto-backup, RESULT_ENTERED audit with from=NOT_PLAYED changes", async () => {
    // The game as read under the round lock (before the write), then the
    // round's games after it.
    txPairingFindMany.mockResolvedValueOnce(basePairings.map((p) => ({ ...p })));
    txPairingFindMany.mockResolvedValue([
      { ...basePairings[0], result: "WHITE_WIN" },
      { ...basePairings[1] },
      { ...basePairings[2] },
    ]);
    await callPatch({ results: [{ pairingId: "pr1", result: "WHITE_WIN" }] });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "RESULT_ENTERED",
        meta: expect.objectContaining({
          overrideCount: 0,
          changes: [{ pairingId: "pr1", from: "NOT_PLAYED", to: "WHITE_WIN" }],
        }),
      }),
      expect.anything()
    );
  });

  test("changing an existing result: RESULT_OVERRIDDEN auto-backup + audit with the before value", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-1",
      roundNumber: 1,
      status: "IN_PROGRESS",
      koTiebreakStage: null,
      pairings: [
        { ...basePairings[0], result: "WHITE_WIN" },
        { ...basePairings[1] },
        { ...basePairings[2] },
      ],
    });
    // Under the round lock the game still carries WHITE_WIN.
    txPairingFindMany.mockResolvedValueOnce([
      { ...basePairings[0], result: "WHITE_WIN" },
      { ...basePairings[1] },
      { ...basePairings[2] },
    ]);
    await callPatch({ results: [{ pairingId: "pr1", result: "BLACK_WIN" }] });
    expect(mockBackup).toHaveBeenCalledWith("t1", "RESULT_OVERRIDDEN", 1);
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "RESULT_OVERRIDDEN",
        meta: expect.objectContaining({
          overrideCount: 1,
          changes: [{ pairingId: "pr1", from: "WHITE_WIN", to: "BLACK_WIN" }],
        }),
      }),
      expect.anything()
    );
  });

  test("re-submitting the SAME result is an entry, not an override (no backup)", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-1",
      roundNumber: 1,
      status: "IN_PROGRESS",
      koTiebreakStage: null,
      pairings: [
        { ...basePairings[0], result: "WHITE_WIN" },
        { ...basePairings[1] },
        { ...basePairings[2] },
      ],
    });
    await callPatch({ results: [{ pairingId: "pr1", result: "WHITE_WIN" }] });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "RESULT_ENTERED" }),
      expect.anything()
    );
  });
});

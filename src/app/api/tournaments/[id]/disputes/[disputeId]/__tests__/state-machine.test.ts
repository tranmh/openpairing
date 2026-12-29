/**
 * Dispute-resolution state machine of PATCH /disputes/[disputeId] — the
 * existing suite covers IDOR + team-score recompute. Here: the
 * status/finalResult combinations (including the schema hole that RESOLVED
 * without finalResult is accepted), re-resolution of settled disputes, the
 * error-shape imprecision, and RISK-029 (individual path never reopens a
 * COMPLETED round, unlike the team path).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
// The knockout later-round guard (FINDING-05) has its own tests
// (src/lib/results/__tests__/ko-later-round.test.ts): no later round here.
vi.mock("@/lib/results/ko-later-round", () => ({
  snapshotKoOutcome: vi.fn(async () => null),
  koOutcomeChangeBlock: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => {}),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => null),
}));

const disputeFindUnique = vi.fn();
const transaction = vi.fn();
const txDisputeUpdate = vi.fn();
const txPairingUpdate = vi.fn();
const txHighlightUpdateMany = vi.fn();
const txRoundUpdate = vi.fn();
const txRoundFindUnique = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    resultDispute: { findUnique: (...a: unknown[]) => disputeFindUnique(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { PATCH } from "../route";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockAudit = vi.mocked(logAudit);
const mockSync = vi.mocked(syncTournamentStatus);

const individualDispute = {
  id: "d1",
  status: "OPEN",
  pairingId: "pr1",
  boardPairingId: null,
  raisedByPlayerId: "p1",
  pairing: { roundId: "round-1", round: { tournamentId: "t1" } },
  boardPairing: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  disputeFindUnique.mockResolvedValue({ ...individualDispute });
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      $queryRaw: async () => [{ status: "IN_PROGRESS" }],
      // Under the round lock the dispute is as the pre-read saw it.
      resultDispute: {
        update: txDisputeUpdate,
        findUnique: async () => ({
          status: ((await disputeFindUnique.getMockImplementation()?.()) as { status?: string } | null)?.status,
        }),
      },
      // The individual dispute's round-status step (disputeIndividualRoundStatus):
      // the game's round, the tournament's type, the round's games.
      pairing: {
        update: txPairingUpdate,
        findUnique: async () => ({ roundId: "round-1" }),
        findMany: async () => [{ result: "WHITE_WIN", blackPlayerId: "b", whitePlayerId: "w", boardNumber: 1, koBracketSlot: null, koMatchNumber: null }, { result: "NOT_PLAYED", blackPlayerId: "d", whitePlayerId: "c", boardNumber: 2, koBracketSlot: null, koMatchNumber: null }],
      },
      tournament: { findUnique: async () => ({ type: "SWISS", koGamesPerMatch: 1 }) },
      highlight: { updateMany: txHighlightUpdateMany },
      round: { update: txRoundUpdate, findUnique: txRoundFindUnique },
      boardPairing: { update: vi.fn(), findMany: vi.fn(async () => []) },
      teamPairing: { findMany: vi.fn(async () => []), update: vi.fn() },
    })
  );
});

function callPatch(body: unknown) {
  return PATCH(
    new Request("http://x/api/tournaments/t1/disputes/d1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "t1", disputeId: "d1" }) }
  ) as Promise<Response>;
}

describe("dispute PATCH — transitions", () => {
  test("RESOLVED with finalResult writes the pairing result, revokes highlights, audits, syncs status", async () => {
    const res = await callPatch({
      status: "RESOLVED",
      resolution: "board result corrected",
      finalResult: "BLACK_WIN",
    });
    expect(res.status).toBe(200);
    expect(txDisputeUpdate).toHaveBeenCalledWith({
      where: { id: "d1" },
      data: expect.objectContaining({
        status: "RESOLVED",
        resolution: "board result corrected",
        resolvedByUserId: "u1",
      }),
    });
    expect(txPairingUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: { result: "BLACK_WIN" },
    });
    expect(txHighlightUpdateMany).toHaveBeenCalledWith({
      where: { playerId: "p1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "DISPUTE_RESOLVED",
        before: { status: "OPEN" },
        after: { status: "RESOLVED", finalResult: "BLACK_WIN" },
      }),
      expect.anything()
    );
    expect(mockSync).toHaveBeenCalledWith("t1");
  });

  test("REJECTED never touches the pairing result and skips the status sync", async () => {
    const res = await callPatch({ status: "REJECTED", resolution: "no evidence" });
    expect(res.status).toBe(200);
    expect(txPairingUpdate).not.toHaveBeenCalled();
    expect(txHighlightUpdateMany).not.toHaveBeenCalled();
    expect(mockSync).not.toHaveBeenCalled();
  });

  test("MARKED PIN: RESOLVED WITHOUT finalResult is accepted — the dispute closes but NO result is written (the doc comment says finalResult is required when RESOLVED; the schema does not enforce it)", async () => {
    const res = await callPatch({ status: "RESOLVED", resolution: "talked to both players" });
    expect(res.status).toBe(200);
    expect(txDisputeUpdate).toHaveBeenCalled();
    expect(txPairingUpdate).not.toHaveBeenCalled();
    expect(mockSync).not.toHaveBeenCalled();
  });

  test("MARKED PIN: an already-RESOLVED dispute can be re-resolved (no terminal-state guard) — the audit's before shows the prior status", async () => {
    disputeFindUnique.mockResolvedValue({ ...individualDispute, status: "RESOLVED" });
    const res = await callPatch({
      status: "REJECTED",
      resolution: "reverting the earlier resolution",
    });
    expect(res.status).toBe(200);
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({ before: { status: "RESOLVED" } }),
      expect.anything()
    );
  });

  test("invalid status value → 400 (Zod)", async () => {
    const res = await callPatch({ status: "OPEN", resolution: "x" });
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  test("resolution longer than 2000 chars → 400", async () => {
    const res = await callPatch({
      status: "REJECTED",
      resolution: "x".repeat(2001),
    });
    expect(res.status).toBe(400);
  });

  // Only a malformed or invalid body is the caller's fault (400
  // invalidRequest). A database failure — e.g. Prisma P2028 when the round
  // lock is not granted in time — is a server error: it takes route()'s
  // standard 500 path (internalServerError, admin alert) like every other
  // route.
  test("a db failure answers 500 internalServerError through route(), not 400", async () => {
    transaction.mockRejectedValue(new Error("db down"));
    const res = await callPatch({
      status: "RESOLVED",
      resolution: "x",
      finalResult: "DRAW",
    });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internalServerError" });
  });

  test("a lock-wait timeout (Prisma P2028) answers 500, not 400 invalidRequest", async () => {
    transaction.mockRejectedValue(
      Object.assign(new Error("Transaction API error: Unable to start a transaction in the given time."), {
        code: "P2028",
      }),
    );
    const res = await callPatch({ status: "REJECTED", resolution: "x" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internalServerError" });
  });

  test("a malformed JSON body still answers 400 invalidRequest", async () => {
    const res = (await PATCH(
      new Request("http://x/api/tournaments/t1/disputes/d1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "{not json",
      }),
      { params: Promise.resolve({ id: "t1", disputeId: "d1" }) },
    )) as Response;
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalidRequest" });
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("RISK-029 — the individual path recomputes the round status (fixed)", () => {
  // Decision D7-7: a round with an open game is not complete. Like the team
  // branch, a dispute resolved to NOT_PLAYED on a COMPLETED round reopens it
  // (IN_PROGRESS), and the tournament status is synced afterwards.
  test("resolving an individual dispute to NOT_PLAYED on a COMPLETED round reopens the round", async () => {
    txRoundFindUnique.mockResolvedValue({ id: "round-1", status: "COMPLETED", tournamentId: "t1" });
    const res = await callPatch({
      status: "RESOLVED",
      resolution: "game never happened",
      finalResult: "NOT_PLAYED",
    });
    expect(res.status).toBe(200);
    expect(txPairingUpdate).toHaveBeenCalledWith({
      where: { id: "pr1" },
      data: { result: "NOT_PLAYED" },
    });
    expect(txRoundUpdate).toHaveBeenCalledWith({
      where: { id: "round-1" },
      data: { status: "IN_PROGRESS" },
    });
    expect(mockSync).toHaveBeenCalledWith("t1");
  });
});

/**
 * PATCH /rounds/[roundNumber] body robustness (BUG-011/BUG-014 class):
 * `JSON.parse("null")` is valid JSON, so request.json() can resolve to null.
 * On TEAM tournaments the handler dereferenced `body.boardPlayerUpdates`
 * before any schema check → TypeError → catch-all 500 on a client-sendable
 * body. Malformed JSON (SyntaxError) also landed in the 500. Both must be
 * answered by the existing validation: 400 validationFailed.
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
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn(async () => null),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const teamPairingFindMany = vi.fn();
const transaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    teamPairing: { findMany: (...a: unknown[]) => teamPairingFindMany(...a) },
    boardPairing: { findMany: vi.fn(async () => []) },
    pairing: { findMany: vi.fn(async () => []) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";

const mockAuth = vi.mocked(requireTournamentAccess);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
  roundFindUnique.mockResolvedValue({
    id: "round-1",
    roundNumber: 1,
    status: "IN_PROGRESS",
    koTiebreakStage: null,
    pairings: [],
  });
  teamPairingFindMany.mockResolvedValue([]);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({})
  );
});

function callPatch(rawBody: string) {
  return import("../route").then(({ PATCH }) =>
    PATCH(
      new Request("http://x/api/tournaments/t1/rounds/1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      }),
      { params: Promise.resolve({ id: "t1", roundNumber: "1" }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("PATCH round — non-object bodies on a TEAM tournament", () => {
  test("JSON null body → 400 validationFailed, not 500", async () => {
    const res = await callPatch("null");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("malformed JSON body → 400 validationFailed, not 500", async () => {
    const res = await callPatch("{nope");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("JSON primitive body (5) → 400 validationFailed (guard: never reached the transaction)", async () => {
    const res = await callPatch("5");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("PATCH round — non-object bodies on an INDIVIDUAL tournament", () => {
  test("JSON null body → 400 validationFailed (Zod already answered; guard against regression)", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: null });
    const res = await callPatch("null");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
  });

  test("malformed JSON body → 400 validationFailed, not 500", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: null });
    const res = await callPatch("{nope");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("validationFailed");
  });
});

describe("PATCH round — reopen action still requires an object body", () => {
  test("a COMPLETED round with body null hits the completed-round lock (400 roundAlreadyCompleted), not a crash", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-1",
      roundNumber: 1,
      status: "COMPLETED",
      koTiebreakStage: null,
      pairings: [],
    });
    const res = await callPatch("null");
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("roundAlreadyCompleted");
  });
});

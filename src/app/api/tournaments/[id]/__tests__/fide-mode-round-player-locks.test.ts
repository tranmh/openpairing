/// <reference types="vitest/globals" />
// FIDE-mode hard lock on the two Workstream-A surfaces the first iteration
// skipped: round deletion after results exist, and rating/title edits after
// round 1 (docs/plans/fide-endorsement.md, Workstream A).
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
  requireConfigPermission: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    round: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
    },
    pairing: {
      count: vi.fn(),
    },
    player: {
      findUnique: vi.fn(),
    },
    // Online play: the rounds DELETE counts running games (none here).
    onlineGame: { count: vi.fn(async () => 0) },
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
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

vi.mock("@/lib/tournament-status", () => ({
  syncTournamentStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/knockout", () => ({
  gamesForStage: vi.fn(() => 1),
  summarizeKoRoundStatus: vi.fn(() => ({
    isCompleted: false,
    hasAnyResult: false,
  })),
}));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockTournamentFindUnique = vi.mocked(db.tournament.findUnique);
const mockTournamentUpdate = vi.mocked(db.tournament.update);
const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockRoundFindFirst = vi.mocked(db.round.findFirst);
const mockPairingCount = vi.mocked(db.pairing.count);
const mockPlayerFindUnique = vi.mocked(db.player.findUnique);
const mockRoundCount = vi.mocked(db.round.count);
const mockTransaction = vi.mocked(db.$transaction);
const mockLogAudit = vi.mocked(logAudit);
const mockBackup = vi.mocked(createAutoBackup);

const txRound = {
  delete: vi.fn().mockResolvedValue({}),
  deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  count: vi.fn().mockResolvedValue(1),
};
const txPlayer = {
  update: vi.fn().mockResolvedValue({ id: "p1", tournamentId: "t1" }),
};

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
    url: "https://test/api/tournaments/t1",
  } as Request;
}

/** A bodyless DELETE — request.json() rejects, like a real fetch without body. */
function makeBodylessRequest(): Request {
  return {
    json: () => Promise.reject(new SyntaxError("Unexpected end of JSON input")),
    url: "https://test/api/tournaments/t1",
  } as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1", role: "ARBITER" } },
  } as never);
  mockTransaction.mockImplementation(async (cb: unknown) => {
    if (typeof cb !== "function") return cb;
    return (cb as (tx: unknown) => unknown)({
      // The rounds DELETE round lock (lockRoundForDelete) answers a PAIRED
      // round; its guards and the FIDE count are repeated on the same mocks.
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join("?").includes('FROM "Round" WHERE "id" = ? FOR UPDATE') ? [{ status: "PAIRED" }] : [],
      tournament: { update: mockTournamentUpdate },
      round: { ...txRound, findFirst: mockRoundFindFirst },
      pairing: { count: mockPairingCount },
      player: txPlayer,
      onlineGame: { count: async () => 0 },
    });
  });
  mockTournamentUpdate.mockResolvedValue({ id: "t1" } as never);
  txRound.count.mockResolvedValue(1);
});

function expectRevoked(action: string) {
  const revokeCall = mockTournamentUpdate.mock.calls.find(
    ([args]) =>
      (args as { data: Record<string, unknown> }).data.fideMode === "REVOKED",
  );
  expect(revokeCall).toBeDefined();
  const auditCall = mockLogAudit.mock.calls.find(
    ([args]) => (args as { type: string }).type === "FIDE_MODE_REVOKED",
  );
  expect(auditCall).toBeDefined();
  expect(
    (auditCall![0] as unknown as { meta: { action: string } }).meta.action,
  ).toBe(action);
}

function expectNotRevoked() {
  expect(
    mockTournamentUpdate.mock.calls.some(
      ([args]) =>
        (args as { data: Record<string, unknown> }).data.fideMode === "REVOKED",
    ),
  ).toBe(false);
  expect(
    mockLogAudit.mock.calls.some(
      ([args]) => (args as { type: string }).type === "FIDE_MODE_REVOKED",
    ),
  ).toBe(false);
}

describe("DELETE /api/tournaments/[id]/rounds/[n] — FIDE mode lock", () => {
  const params = Promise.resolve({ id: "t1", roundNumber: "3" });

  function mockSwissRound(fideMode: string, recordedResults: number) {
    mockRoundFindUnique.mockResolvedValue({
      id: "r3",
      status: "IN_PROGRESS",
      roundNumber: 3,
    } as never);
    mockTournamentFindUnique.mockResolvedValue({
      type: "SWISS",
      rrMode: null,
      fideMode,
    } as never);
    // The round being deleted IS the latest non-PENDING round.
    mockRoundFindFirst.mockResolvedValue({ roundNumber: 3 } as never);
    mockPairingCount.mockResolvedValue(recordedResults as never);
  }

  async function callDelete(request: Request) {
    const { DELETE } = await import("../rounds/[roundNumber]/route");
    return DELETE(request, { params }) as Promise<{
      body: { error?: string; code?: string; success?: boolean };
      status: number;
    }>;
  }

  test("blocks deleting a round with recorded results while ACTIVE: 409 + FIDE_MODE_LOCKED, no backup, no delete, no ROUND_DELETED audit", async () => {
    mockSwissRound("ACTIVE", 4);

    const res = await callDelete(makeBodylessRequest());

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "fideModeActionBlocked",
      code: "FIDE_MODE_LOCKED",
    });
    expect(mockBackup).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "ROUND_DELETED",
      ),
    ).toBe(false);
  });

  test("breakGlass: true revokes FIDE mode inside the transaction and deletes the round", async () => {
    mockSwissRound("ACTIVE", 4);

    const res = await callDelete(makeRequest({ breakGlass: true }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true });
    expect(txRound.delete).toHaveBeenCalledWith({ where: { id: "r3" } });
    expectRevoked("ROUND_DELETION");
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "ROUND_DELETED",
      ),
    ).toBe(true);
  });

  test("deleting a round with NO recorded results stays allowed while ACTIVE (regenerating an unplayed round is not a pairing override)", async () => {
    mockSwissRound("ACTIVE", 0);

    const res = await callDelete(makeBodylessRequest());

    expect(res.status).toBe(200);
    expect(txRound.delete).toHaveBeenCalledWith({ where: { id: "r3" } });
    expectNotRevoked();
  });

  test("does not gate round deletion when fideMode is NONE", async () => {
    mockSwissRound("NONE", 4);

    const res = await callDelete(makeBodylessRequest());

    expect(res.status).toBe(200);
    expect(txRound.delete).toHaveBeenCalled();
    // The results query is only issued while ACTIVE.
    expect(mockPairingCount).not.toHaveBeenCalled();
    expectNotRevoked();
  });
});

describe("PUT /api/tournaments/[id]/players/[playerId] — FIDE mode lock", () => {
  const params = Promise.resolve({ id: "t1", playerId: "p1" });

  const existingPlayer = {
    name: "Alice Arbiter",
    email: null,
    title: "FM",
    ratingNational: 1900,
    ratingInternational: 2100,
    fideId: null,
    nationalId: null,
    federation: null,
    sex: null,
    club: "SC Alt",
    clubNumber: null,
    klassenstufe: null,
    pkz: null,
    dwzIndex: null,
    kFactor: null,
    group: null,
    type: null,
    pointsAdd: null,
    active: true,
    birthDate: null,
    ratingNationalAtStart: 1900,
    ratingInternationalAtStart: 2100,
  };

  const baseBody = {
    name: "Alice Arbiter",
    title: "FM",
    ratingNational: 1900,
    ratingInternational: 2100,
    club: "SC Alt",
  };

  function mockPlayer(fideMode: string, roundCount: number) {
    mockPlayerFindUnique.mockResolvedValue(existingPlayer as never);
    mockRoundCount.mockResolvedValue(roundCount as never);
    mockTournamentFindUnique.mockResolvedValue({ fideMode } as never);
  }

  async function callPut(body: unknown) {
    const { PUT } = await import("../players/[playerId]/route");
    return PUT(makeRequest(body), { params }) as Promise<{
      body: { error?: string; code?: string };
      status: number;
    }>;
  }

  test("blocks a rating change after round 1 while ACTIVE with 409 + FIDE_MODE_LOCKED", async () => {
    mockPlayer("ACTIVE", 1);

    const res = await callPut({ ...baseBody, ratingNational: 2000 });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      error: "fideModeActionBlocked",
      code: "FIDE_MODE_LOCKED",
    });
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(txPlayer.update).not.toHaveBeenCalled();
  });

  test("blocks a title change after round 1 while ACTIVE", async () => {
    mockPlayer("ACTIVE", 2);

    const res = await callPut({ ...baseBody, title: "IM" });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "FIDE_MODE_LOCKED" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test("breakGlass: true revokes FIDE mode inside the transaction and applies the rating edit", async () => {
    mockPlayer("ACTIVE", 1);

    const res = await callPut({
      ...baseBody,
      ratingNational: 2000,
      breakGlass: true,
    });

    expect(res.status).toBe(200);
    expect(txPlayer.update).toHaveBeenCalled();
    expectRevoked("RATING_TITLE_EDIT");
    // The ordinary player-edit audit trail is preserved alongside the revoke.
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "PLAYER_UPDATED",
      ),
    ).toBe(true);
    expect(
      mockLogAudit.mock.calls.some(
        ([args]) => (args as { type: string }).type === "RATING_UPDATED_MANUALLY",
      ),
    ).toBe(true);
  });

  test("non-rating/title edits stay allowed while ACTIVE with rounds", async () => {
    mockPlayer("ACTIVE", 1);

    const res = await callPut({ ...baseBody, club: "SC Neu" });

    expect(res.status).toBe(200);
    expect(txPlayer.update).toHaveBeenCalled();
    expectNotRevoked();
  });

  test("rating change stays allowed while ACTIVE before any round is generated", async () => {
    mockPlayer("ACTIVE", 0);

    const res = await callPut({ ...baseBody, ratingNational: 2000 });

    expect(res.status).toBe(200);
    expect(txPlayer.update).toHaveBeenCalled();
    expectNotRevoked();
  });

  test("does not gate rating edits when fideMode is NONE", async () => {
    mockPlayer("NONE", 1);

    const res = await callPut({ ...baseBody, ratingNational: 2000 });

    expect(res.status).toBe(200);
    expect(txPlayer.update).toHaveBeenCalled();
    expectNotRevoked();
  });
});

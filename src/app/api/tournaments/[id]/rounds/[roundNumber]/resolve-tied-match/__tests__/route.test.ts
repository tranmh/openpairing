/**
 * POST /rounds/[roundNumber]/resolve-tied-match — previously ZERO tests.
 * The arbiter's manual pick for a tied KO match: winner-in-match validation
 * (individual AND team), the accumulate/replace semantics of
 * Round.koManualResolutions, and the audit trail.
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

const roundFindUnique = vi.fn();
const roundUpdate = vi.fn();
const txQueryRaw = vi.fn();
const txRoundFindUnique = vi.fn();
const transaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    round: {
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      update: (...a: unknown[]) => roundUpdate(...a),
    },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";

const mockAuth = vi.mocked(requireTournamentAccess);
const mockAudit = vi.mocked(logAudit);

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  roundFindUnique.mockResolvedValue({
    id: "round-2",
    roundNumber: 2,
    koManualResolutions: null,
    pairings: [
      {
        id: "pr1",
        whitePlayerId: "p1",
        blackPlayerId: "p2",
        koBracketSlot: 1,
        koMatchNumber: 1,
      },
    ],
    teamPairings: [],
  });
  roundUpdate.mockResolvedValue({});
  txQueryRaw.mockResolvedValue([{ status: "COMPLETED" }]);
  // By default the in-transaction re-read sees what the pre-read saw.
  txRoundFindUnique.mockImplementation((...a: unknown[]) => roundFindUnique(...a));
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      $queryRaw: txQueryRaw,
      round: { findUnique: txRoundFindUnique, update: roundUpdate },
      tournamentAuditEvent: { create: vi.fn() },
    }),
  );
});

function callPost(body: unknown, roundNumber = "2") {
  return import("../route").then(({ POST }) =>
    POST(
      new Request(`http://x/api/tournaments/t1/rounds/${roundNumber}/resolve-tied-match`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "t1", roundNumber }) }
    ) as Promise<{ body: unknown; status: number }>
  );
}

describe("resolve-tied-match — validation", () => {
  test("invalid body → 400 invalidInput with details", async () => {
    const res = await callPost({ slotNumber: 0, winnerId: "" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "invalidInput" });
    expect((res.body as { details?: unknown }).details).toBeDefined();
    expect(roundUpdate).not.toHaveBeenCalled();
  });

  test("round not found → 404", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = await callPost({ slotNumber: 1, winnerId: "p1" });
    expect(res.status).toBe(404);
  });

  test("no pairing at the slot → 404 koTiedMatchNotFound", async () => {
    const res = await callPost({ slotNumber: 9, winnerId: "p1" });
    expect(res.status).toBe(404);
    expect((res.body as { error: string }).error).toBe("koTiedMatchNotFound");
  });

  test("winner who is not in the match → 400 koResolutionWinnerNotInMatch, nothing stored", async () => {
    const res = await callPost({ slotNumber: 1, winnerId: "intruder" });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("koResolutionWinnerNotInMatch");
    expect(roundUpdate).not.toHaveBeenCalled();
  });
});

describe("resolve-tied-match — storage semantics", () => {
  test("stores the pick on Round.koManualResolutions and audits RESULT_OVERRIDDEN", async () => {
    const res = await callPost({ slotNumber: 1, winnerId: "p2" });
    expect(res.status).toBe(200);
    expect(roundUpdate).toHaveBeenCalledWith({
      where: { id: "round-2" },
      data: { koManualResolutions: [{ slotNumber: 1, winnerId: "p2" }] },
    });
    expect(res.body).toEqual({ resolutions: [{ slotNumber: 1, winnerId: "p2" }] });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "RESULT_OVERRIDDEN",
        meta: expect.objectContaining({
          reason: "ko_tied_manual_resolve",
          slotNumber: 1,
          winnerId: "p2",
        }),
      }),
      expect.anything(), // the transaction client: audited atomically with the write
    );
  });

  test("re-posting the SAME slot replaces the prior pick; other slots accumulate", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      koManualResolutions: [
        { slotNumber: 1, winnerId: "p1" },
        { slotNumber: 2, winnerId: "x1" },
      ],
      pairings: [
        { id: "pr1", whitePlayerId: "p1", blackPlayerId: "p2", koBracketSlot: 1, koMatchNumber: 1 },
        { id: "pr2", whitePlayerId: "x1", blackPlayerId: "x2", koBracketSlot: 2, koMatchNumber: 1 },
      ],
      teamPairings: [],
    });
    const res = await callPost({ slotNumber: 1, winnerId: "p2" });
    expect(res.status).toBe(200);
    expect(roundUpdate).toHaveBeenCalledWith({
      where: { id: "round-2" },
      data: {
        koManualResolutions: [
          { slotNumber: 2, winnerId: "x1" }, // untouched
          { slotNumber: 1, winnerId: "p2" }, // replaced
        ],
      },
    });
  });

  test("team KO: the winner must be one of the two TEAM ids of the slot", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      koManualResolutions: null,
      pairings: [],
      teamPairings: [
        { id: "tp1", homeTeamId: "A", awayTeamId: "B", koBracketSlot: 1, koMatchNumber: 1 },
      ],
    });
    let res = await callPost({ slotNumber: 1, winnerId: "C" });
    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe("koResolutionWinnerNotInMatch");

    res = await callPost({ slotNumber: 1, winnerId: "B" });
    expect(res.status).toBe(200);
    expect(roundUpdate).toHaveBeenCalledWith({
      where: { id: "round-2" },
      data: { koManualResolutions: [{ slotNumber: 1, winnerId: "B" }] },
    });
  });
});

describe("resolve-tied-match — concurrent resolves of one round (KNOCKOUT and KNOCKOUT_TEAM)", () => {
  // Two arbiters resolving two different tied slots of the same round both
  // read koManualResolutions, merged in JS and wrote the whole array: the
  // second write dropped the first pick. The merge now runs in a transaction
  // that takes the round lock first and re-reads the stored resolutions.
  test.each([
    [
      "KNOCKOUT",
      {
        pairings: [
          { id: "pr1", whitePlayerId: "p1", blackPlayerId: "p2", koBracketSlot: 1, koMatchNumber: 1 },
          { id: "pr2", whitePlayerId: "x1", blackPlayerId: "x2", koBracketSlot: 2, koMatchNumber: 1 },
        ],
        teamPairings: [],
      },
      { slotNumber: 1, winnerId: "p2" },
      { slotNumber: 2, winnerId: "x1" },
    ],
    [
      "KNOCKOUT_TEAM",
      {
        pairings: [],
        teamPairings: [
          { id: "tp1", homeTeamId: "A", awayTeamId: "B", koBracketSlot: 1, koMatchNumber: 1 },
          { id: "tp2", homeTeamId: "C", awayTeamId: "D", koBracketSlot: 2, koMatchNumber: 1 },
        ],
      },
      { slotNumber: 1, winnerId: "B" },
      { slotNumber: 2, winnerId: "C" },
    ],
  ] as const)(
    "%s: a pick committed by another resolve while this one waited is kept",
    async (_type, games, pick, concurrentPick) => {
      roundFindUnique.mockResolvedValue({
        id: "round-2",
        roundNumber: 2,
        koManualResolutions: null,
        ...games,
      });
      // Committed by the concurrent resolve while this one waited for the lock.
      txRoundFindUnique.mockResolvedValue({ koManualResolutions: [concurrentPick] });

      const res = await callPost(pick);

      expect(res.status).toBe(200);
      expect(roundUpdate).toHaveBeenCalledTimes(1);
      expect(roundUpdate).toHaveBeenCalledWith({
        where: { id: "round-2" },
        data: { koManualResolutions: [concurrentPick, pick] },
      });
      expect(res.body).toEqual({ resolutions: [concurrentPick, pick] });
    },
  );

  test("the round lock is the first statement, before the re-read and the write; the audit is on the transaction", async () => {
    const res = await callPost({ slotNumber: 1, winnerId: "p2" });

    expect(res.status).toBe(200);
    expect(txQueryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = txQueryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?").replace(/\s+/g, " ").trim()).toBe(
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
    );
    expect(values).toEqual(["round-2"]);
    const lock = txQueryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(txRoundFindUnique.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(roundUpdate.mock.invocationCallOrder[0]);
    expect(mockAudit.mock.calls[0][1]).toBeDefined();
  });
});

describe("resolve-tied-match — round deleted while it waited for the lock (G5)", () => {
  test("the lock finds no round → the pre-check's 404, nothing written", async () => {
    roundFindUnique.mockResolvedValue({
      id: "round-2",
      roundNumber: 2,
      koManualResolutions: null,
      pairings: [{ id: "pr1", whitePlayerId: "p1", blackPlayerId: "p2", koBracketSlot: 1, koMatchNumber: 1 }],
      teamPairings: [],
    });
    txQueryRaw.mockResolvedValue([]);
    txRoundFindUnique.mockResolvedValue(null);

    const res = await callPost({ slotNumber: 1, winnerId: "p2" });

    expect(res.status).toBe(404);
    expect((res.body as { error: string }).error).toBe("noCompletedRoundToAdvance");
    expect(roundUpdate).not.toHaveBeenCalled();
  });
});

/**
 * POST /rounds/[roundNumber]/regenerate with `{ keepPaired: true }` —
 * "pair the rest automatically" (Swiss-Chess "automatisch fortsetzen").
 *
 * The arbiter pairs a few boards by hand in a PAIRED round; the engine then
 * pairs every remaining player. Full boards (and requested byes of excluded
 * players) are kept; their players go to the engine as inactive ("Z" in the
 * TRF) so they still feed the score groups but are never paired again.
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
const createAutoBackup = vi.fn();
vi.mock("@/lib/backup", () => ({ createAutoBackup: (...a: unknown[]) => createAutoBackup(...a) }));
const logAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => logAudit(...a),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({
  stampChess960Positions: vi.fn(async () => undefined),
}));
const notifyRoundPublished = vi.fn(async () => undefined);
vi.mock("@/lib/notify/round-published", () => ({
  notifyRoundPublished: (...a: unknown[]) => notifyRoundPublished(...(a as [])),
}));
// Push: a regenerate goes through the change flow (snapshot before, diff after),
// never through the "paired" push of a new round.
const PUSH_BEFORE = { tournamentId: "t1", roundNumber: 2, view: null, messages: [] };
const snapshotRoundPush = vi.fn(async (..._a: unknown[]) => PUSH_BEFORE);
const fireRoundChanged = vi.fn();
vi.mock("@/lib/push/change", () => ({
  snapshotRoundPush: (...a: unknown[]) => snapshotRoundPush(...a),
  fireRoundChanged: (...a: unknown[]) => fireRoundChanged(...a),
}));
const notifyRoundPush = vi.fn(async () => ({ sent: 0, failed: 0, removed: 0 }));
vi.mock("@/lib/push/notify-round", () => ({
  notifyRoundPush: (...a: unknown[]) => notifyRoundPush(...(a as [])),
}));
const buildPairingControls = vi.fn((..._a: unknown[]) => ({}));
vi.mock("@/lib/pairing/pairing-controls", () => ({
  buildPairingControls: (...a: unknown[]) => buildPairingControls(...a),
}));

const generatePairings = vi.fn();
vi.mock("@/lib/pairing/engine", () => ({
  getPairingEngine: vi.fn(() => ({ generatePairings })),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const roundFindMany = vi.fn();
const excludedRoundFindMany = vi.fn();
const playerFindMany = vi.fn();
const pairingFindMany = vi.fn();
const forbiddenPairFindMany = vi.fn();
const transaction = vi.fn();
const txPairingDeleteMany = vi.fn();
const txPairingCreate = vi.fn();
const txPairingUpdate = vi.fn();
const txPairingFindMany = vi.fn();
const txExcludedRoundUpdateMany = vi.fn();
const txQueryRaw = vi.fn();
const onlineGameFindFirst = vi.fn();
const txOnlineGameFindFirst = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: {
      findUnique: (...a: unknown[]) => roundFindUnique(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
    },
    excludedRound: { findMany: (...a: unknown[]) => excludedRoundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    pairing: { findMany: (...a: unknown[]) => pairingFindMany(...a) },
    forbiddenPair: { findMany: (...a: unknown[]) => forbiddenPairFindMany(...a) },
    onlineGame: { findFirst: (...a: unknown[]) => onlineGameFindFirst(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { withCreateMany } from "@/test/create-many-adapter";

const mockAuth = vi.mocked(requireTournamentAccess);

const swissTournament = {
  id: "t1",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 7,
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
  chess960: false,
  chess960Mode: null,
  fideMode: "OFF",
  fideRatingType: "STANDARD",
};

const PLAYER_IDS = ["pA", "pB", "pC", "pD", "pE", "pF", "pG"];
const playerRow = (id: string, i: number) => ({
  id,
  name: `Player ${id}`,
  active: true,
  ratingNational: 2000 - i * 50,
  ratingInternational: 0,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
  clubNumber: null,
  subgroupId: null,
});

/** Manual round: pA–pB paired by hand, everyone else still on their own bye row. */
const manualRound = () => [
  { id: "r1", boardNumber: 1, whitePlayerId: "pA", blackPlayerId: "pB", result: "BYE", isManual: true },
  { id: "r3", boardNumber: 2, whitePlayerId: "pC", blackPlayerId: null, result: "BYE", isManual: true },
  { id: "r4", boardNumber: 3, whitePlayerId: "pD", blackPlayerId: null, result: "BYE", isManual: true },
  { id: "r5", boardNumber: 4, whitePlayerId: "pE", blackPlayerId: null, result: "BYE", isManual: true },
  { id: "r6", boardNumber: 5, whitePlayerId: "pF", blackPlayerId: null, result: "BYE", isManual: true },
  { id: "r7", boardNumber: 6, whitePlayerId: "pG", blackPlayerId: null, result: "BYE", isManual: true },
];

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ ...swissTournament });
  roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "PAIRED", stageId: null });
  roundFindMany.mockResolvedValue([]);
  excludedRoundFindMany.mockResolvedValue([]);
  playerFindMany.mockResolvedValue(PLAYER_IDS.map(playerRow));
  pairingFindMany.mockResolvedValue(manualRound());
  forbiddenPairFindMany.mockResolvedValue([]);
  generatePairings.mockResolvedValue({
    pairings: [
      { white: "pC", black: "pD" },
      { white: "pE", black: "pF" },
    ],
    byes: [{ player: "pG" }],
  });
  // Under the lock the round's pairings are still the ones read before the
  // engine run (the keep-paired snapshot check passes).
  // (the same rows, without recording a pre-read call).
  txPairingFindMany.mockImplementation(async (...a: unknown[]) => pairingFindMany.getMockImplementation()?.(...a));
  txQueryRaw.mockResolvedValue([{ status: "PAIRED" }]);
  onlineGameFindFirst.mockResolvedValue(null);
  txOnlineGameFindFirst.mockResolvedValue(null);
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb(withCreateMany({
      $queryRaw: txQueryRaw,
      pairing: {
        deleteMany: txPairingDeleteMany,
        create: txPairingCreate,
        update: txPairingUpdate,
        findMany: txPairingFindMany,
        // The full regenerate's hand-made re-check under the lock.
        findFirst: async () => null,
      },
      // The full regenerate's started-online-game re-check under the lock.
      onlineGame: { findFirst: (...a: unknown[]) => txOnlineGameFindFirst(...a) },
      excludedRound: { updateMany: txExcludedRoundUpdateMany },
      // deleteOnlineMirror: the mirror rows of the online games deleted with their pairings.
      broadcastGame: { deleteMany: async () => ({ count: 0 }) },
    })),
  );
});

function callPost(body?: unknown) {
  return import("../route").then(({ POST }) =>
    POST(
      new Request("http://x/api/tournaments/t1/rounds/2/regenerate", {
        method: "POST",
        ...(body === undefined
          ? {}
          : { body: typeof body === "string" ? body : JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
      }),
      { params: Promise.resolve({ id: "t1", roundNumber: "2" }) },
    ) as Promise<{ body: unknown; status: number }>,
  );
}

const errorOf = (res: { body: unknown }) => (res.body as { error: string }).error;

describe("regenerate keepPaired — guards", () => {
  test.each(["ROUND_ROBIN", "RR_TEAM", "KNOCKOUT", "KNOCKOUT_TEAM", "SWISS_TEAM", "WAM"])(
    "%s → 400 keepPairedSwissOnly, nothing touched",
    async (type) => {
      tournamentFindUnique.mockResolvedValue({ ...swissTournament, type });
      const res = await callPost({ keepPaired: true });
      expect(res.status).toBe(400);
      expect(errorOf(res)).toBe("keepPairedSwissOnly");
      expect(generatePairings).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  test("round not PAIRED → 400 regenerateOnlyWhenPaired", async () => {
    roundFindUnique.mockResolvedValue({ id: "round-2", roundNumber: 2, status: "IN_PROGRESS", stageId: null });
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("regenerateOnlyWhenPaired");
  });

  test("a game result on a full board → 400 keepPairedResultsEntered", async () => {
    pairingFindMany.mockResolvedValue([
      { ...manualRound()[0], result: "WHITE_WIN" },
      ...manualRound().slice(1),
    ]);
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("keepPairedResultsEntered");
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("fewer than 2 unpaired players → 400 keepPairedTooFew", async () => {
    playerFindMany.mockResolvedValue(["pA", "pB", "pC"].map(playerRow));
    pairingFindMany.mockResolvedValue(manualRound().slice(0, 2));
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("keepPairedTooFew");
    expect(generatePairings).not.toHaveBeenCalled();
  });

  test("non-boolean keepPaired → 400 validationFailed", async () => {
    const res = await callPost({ keepPaired: "yes" });
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("validationFailed");
  });

  test("malformed JSON body → 400 validationFailed", async () => {
    const res = await callPost("{not json");
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("validationFailed");
  });

  test("engine failure → 400 with the engine message, boards untouched", async () => {
    generatePairings.mockRejectedValue(new Error("no legal pairing"));
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("no legal pairing");
    expect(transaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });
});

describe("regenerate keepPaired — happy path", () => {
  test("kept players go to the engine as inactive; only the unpaired are paired", async () => {
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(200);
    const input = generatePairings.mock.calls[0][0] as {
      players: Array<{ id: string; withdrawn?: boolean }>;
    };
    expect(input.players.map((p) => p.id)).toEqual(PLAYER_IDS);
    const withdrawn = input.players.filter((p) => p.withdrawn).map((p) => p.id);
    expect(withdrawn).toEqual(["pA", "pB"]);
    // Controls (club protection, forbidden pairs …) are built for the remainder only.
    const controlPlayers = buildPairingControls.mock.calls[0][1] as Array<{ id: string }>;
    expect(controlPlayers.map((p) => p.id)).toEqual(["pC", "pD", "pE", "pF", "pG"]);
  });

  test("deletes only the non-kept rows, renumbers kept + new boards, marks engine rows non-manual", async () => {
    await callPost({ keepPaired: true });
    expect(txPairingDeleteMany).toHaveBeenCalledTimes(1);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({
      where: { roundId: "round-2", id: { in: ["r3", "r4", "r5", "r6", "r7"] } },
    });
    // Kept row: renumbered, placeholder bye result on a full board reset to NOT_PLAYED.
    expect(txPairingUpdate).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { boardNumber: 1, result: "NOT_PLAYED" },
    });
    const created = txPairingCreate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
    expect(created).toEqual([
      expect.objectContaining({ boardNumber: 2, whitePlayerId: "pC", blackPlayerId: "pD", result: "NOT_PLAYED", isManual: false, roundId: "round-2" }),
      expect.objectContaining({ boardNumber: 3, whitePlayerId: "pE", blackPlayerId: "pF", result: "NOT_PLAYED", isManual: false }),
      expect.objectContaining({ boardNumber: 4, whitePlayerId: "pG", blackPlayerId: null, result: "BYE", isManual: false }),
    ]);
  });

  test("auto-backup, PENDING bye requests approved, audit carries the keep-paired mode", async () => {
    await callPost({ keepPaired: true });
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_REGENERATED", 2);
    expect(txExcludedRoundUpdateMany).toHaveBeenCalledWith({
      where: { roundId: "round-2", status: "PENDING" },
      data: { status: "APPROVED" },
    });
    const audit = logAudit.mock.calls[0][0] as { type: string; meta: Record<string, unknown> };
    expect(audit.type).toBe("ROUND_REGENERATED");
    expect(audit.meta).toMatchObject({ roundNumber: 2, mode: "swiss-keep-paired", kept: 1 });
    expect(notifyRoundPublished).toHaveBeenCalledWith("round-2");
  });

  test("excluded players keep their requested-bye row and are not paired", async () => {
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pG" }]);
    pairingFindMany.mockResolvedValue([
      ...manualRound().slice(0, 5),
      { id: "r7", boardNumber: 6, whitePlayerId: "pG", blackPlayerId: null, result: "HALF_POINT_BYE", isManual: false },
    ]);
    generatePairings.mockResolvedValue({
      pairings: [
        { white: "pC", black: "pD" },
        { white: "pE", black: "pF" },
      ],
      byes: [],
    });
    await callPost({ keepPaired: true });
    const input = generatePairings.mock.calls[0][0] as {
      players: Array<{ id: string; withdrawn?: boolean }>;
    };
    expect(input.players.filter((p) => p.withdrawn).map((p) => p.id)).toEqual(["pA", "pB", "pG"]);
    expect(txPairingDeleteMany).toHaveBeenCalledWith({
      where: { roundId: "round-2", id: { in: ["r3", "r4", "r5", "r6"] } },
    });
    expect(txPairingUpdate).toHaveBeenCalledWith({ where: { id: "r7" }, data: { boardNumber: 4 } });
  });

  // D4 Q6: FIDE C.04.2 Art. 3.2 — a participant who withdrew is no longer
  // paired; their requested-bye row goes and no new one is written.
  test("a withdrawn player's requested-bye row is dropped, none is created", async () => {
    excludedRoundFindMany.mockResolvedValue([{ playerId: "pG" }]);
    playerFindMany.mockResolvedValue(PLAYER_IDS.map((id, i) => ({ ...playerRow(id, i), active: id !== "pG" })));
    pairingFindMany.mockResolvedValue([
      ...manualRound().slice(0, 5),
      { id: "r7", boardNumber: 6, whitePlayerId: "pG", blackPlayerId: null, result: "HALF_POINT_BYE", isManual: false },
    ]);
    generatePairings.mockResolvedValue({
      pairings: [
        { white: "pC", black: "pD" },
        { white: "pE", black: "pF" },
      ],
      byes: [],
    });
    await callPost({ keepPaired: true });
    expect(txPairingDeleteMany).toHaveBeenCalledWith({
      where: { roundId: "round-2", id: { in: ["r3", "r4", "r5", "r6", "r7"] } },
    });
    const created = [
      ...txPairingCreate.mock.calls.map((c) => (c[0] as { data: { whitePlayerId: string } }).data),
    ];
    expect(created.some((d) => d.whitePlayerId === "pG")).toBe(false);
  });

  test("absent body keeps today's full regenerate (deletes every row of the round)", async () => {
    generatePairings.mockResolvedValue({ pairings: [], byes: [] });
    await callPost();
    expect(txPairingDeleteMany).toHaveBeenCalledWith({ where: { roundId: "round-2" } });
    expect(pairingFindMany).not.toHaveBeenCalled();
  });
});

describe("regenerate — online play: a started game counts as an entered result", () => {
  const STARTED = { where: { roundId: "round-2", status: { in: ["ACTIVE", "PAUSED", "FINISHED"] } }, select: { id: true } };

  test("full: a started game → 400 regenerateOnlyWhenPaired, no engine run, nothing written", async () => {
    onlineGameFindFirst.mockResolvedValue({ id: "g1" });
    const res = await callPost();
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("regenerateOnlyWhenPaired");
    expect(onlineGameFindFirst).toHaveBeenCalledWith(STARTED);
    expect(generatePairings).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  test("full: a game started during the engine run → 400 under the round lock, nothing deleted", async () => {
    txOnlineGameFindFirst.mockResolvedValue({ id: "g1" });
    const res = await callPost();
    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("regenerateOnlyWhenPaired");
    expect(txOnlineGameFindFirst).toHaveBeenCalledWith(STARTED);
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
    expect(txPairingCreate).not.toHaveBeenCalled();
  });

  test("pair the rest keeps the games: no online-game check, the full boards stay", async () => {
    onlineGameFindFirst.mockResolvedValue({ id: "g1" });
    txOnlineGameFindFirst.mockResolvedValue({ id: "g1" });
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(200);
    expect(onlineGameFindFirst).not.toHaveBeenCalled();
    // The full board r1 (pA–pB) is kept: only the single-seat rows are deleted.
    expect(txPairingDeleteMany).toHaveBeenCalledWith({
      where: { roundId: "round-2", id: { in: ["r3", "r4", "r5", "r6", "r7"] } },
    });
  });
});

describe("regenerate — push notifications (the change flow)", () => {
  test.each([
    ["keepPaired", { keepPaired: true }],
    ["full", undefined],
  ])("%s: snapshot before the transaction, changed push after it, no paired push", async (_name, body) => {
    if (body === undefined) generatePairings.mockResolvedValue({ pairings: [], byes: [] });
    const res = await callPost(body);
    expect(res.status).toBe(200);
    expect(snapshotRoundPush).toHaveBeenCalledWith("round-2");
    expect(snapshotRoundPush.mock.invocationCallOrder[0]).toBeLessThan(transaction.mock.invocationCallOrder[0]);
    expect(fireRoundChanged).toHaveBeenCalledWith(PUSH_BEFORE, "round-2");
    expect(fireRoundChanged.mock.invocationCallOrder[0]).toBeGreaterThan(transaction.mock.invocationCallOrder[0]);
    expect(notifyRoundPush).not.toHaveBeenCalled();
  });

  test("keepPaired and the full regenerate each mail the round once", async () => {
    await callPost({ keepPaired: true });
    expect(notifyRoundPublished).toHaveBeenCalledTimes(1);
    vi.clearAllMocks();
    generatePairings.mockResolvedValue({ pairings: [], byes: [] });
    await callPost();
    expect(notifyRoundPublished).toHaveBeenCalledTimes(1);
    expect(notifyRoundPublished).toHaveBeenCalledWith("round-2");
  });

  test("a refused rebuild (409) sends no push", async () => {
    txPairingFindMany.mockResolvedValue([{ ...manualRound()[0], blackPlayerId: "pC" }, ...manualRound().slice(2)]);
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(409);
    expect(fireRoundChanged).not.toHaveBeenCalled();
  });
});

describe("regenerate (full and keepPaired) — round lock first (global lock order)", () => {
  // Both paths delete/rewrite pairing rows of an existing round. They take the
  // round row lock first (src/lib/rounds/lock.ts) like every result writer,
  // so a regenerate and a result write on the same round serialize instead
  // of interleaving, and re-check "still PAIRED" on the status as locked.
  const lockSql = () => {
    const [strings, ...values] = txQueryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    return [strings.join("?").replace(/\s+/g, " ").trim(), values];
  };

  test.each([
    ["keepPaired", { keepPaired: true }],
    ["full", undefined],
  ] as const)("%s: locks the round row before deleting or writing any pairing", async (_label, body) => {
    const res = await callPost(body);

    expect(res.status).toBe(200);
    expect(txQueryRaw).toHaveBeenCalledTimes(1);
    expect(lockSql()).toEqual([
      'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
      ["round-2"],
    ]);
    const lock = txQueryRaw.mock.invocationCallOrder[0];
    expect(lock).toBeLessThan(txPairingDeleteMany.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(txPairingCreate.mock.invocationCallOrder[0]);
    expect(lock).toBeLessThan(txPairingFindMany.mock.invocationCallOrder[0]);
  });

  test.each([
    ["keepPaired", { keepPaired: true }],
    ["full", undefined],
  ] as const)("%s: 400 regenerateOnlyWhenPaired when the round started while the regenerate waited", async (_label, body) => {
    txQueryRaw.mockResolvedValue([{ status: "IN_PROGRESS" }]);

    const res = await callPost(body);

    expect(res.status).toBe(400);
    expect(errorOf(res)).toBe("regenerateOnlyWhenPaired");
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
    expect(txPairingCreate).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});

// G2b: the selection (kept rows, rows to remove) is read before the engine
// runs, seconds before the transaction. A manual edit or colour swap that
// commits in that window leaves the round PAIRED, so the status re-check
// passes; the rebuild then kept boards whose players the engine also paired
// (double-seated) or updated a row the edit deleted (P2025, a 500). Under the
// lock the pairings must still be the ones the engine ran on.
describe("regenerate keepPaired — the pairings must be unchanged under the round lock", () => {
  const writes = () =>
    txPairingDeleteMany.mock.calls.length +
    txPairingUpdate.mock.calls.length +
    txPairingCreate.mock.calls.length +
    txExcludedRoundUpdateMany.mock.calls.length;

  test("unchanged pairings under the lock → the rebuild runs", async () => {
    // (the same rows, without recording a pre-read call).
  txPairingFindMany.mockImplementation(async (...a: unknown[]) => pairingFindMany.getMockImplementation()?.(...a));
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(200);
    expect(txPairingDeleteMany).toHaveBeenCalledTimes(1);
  });

  test("a manual edit committed during the engine run → 409 regenerateOnlyWhenPaired, nothing written", async () => {
    // pC was seated against pA on the kept board; pB's game and pC's bye row are gone.
    txPairingFindMany.mockResolvedValue([
      { ...manualRound()[0], blackPlayerId: "pC" },
      ...manualRound().slice(2),
    ]);
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(409);
    expect(errorOf(res)).toBe("regenerateOnlyWhenPaired");
    expect(writes()).toBe(0);
    expect(logAudit).not.toHaveBeenCalled();
    expect(notifyRoundPublished).not.toHaveBeenCalled();
  });

  test("a colour swap committed during the engine run → 409, nothing written", async () => {
    txPairingFindMany.mockResolvedValue([
      { ...manualRound()[0], whitePlayerId: "pB", blackPlayerId: "pA" },
      ...manualRound().slice(1),
    ]);
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(409);
    expect(writes()).toBe(0);
  });

  test("a result changed during the engine run → 409, nothing written", async () => {
    txPairingFindMany.mockResolvedValue([
      { ...manualRound()[0], result: "NOT_PLAYED" },
      ...manualRound().slice(1),
    ]);
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(409);
    expect(writes()).toBe(0);
  });
});

describe("regenerate — round deleted while it waited for the lock (G5)", () => {
  test.each([
    ["keepPaired", { keepPaired: true }],
    ["full regenerate", undefined],
  ] as const)("%s: the lock finds no round → 404 roundNotFound, nothing written", async (_label, body) => {
    txQueryRaw.mockResolvedValue([]);

    const res = await callPost(body);

    expect(res.status).toBe(404);
    expect(errorOf(res)).toBe("roundNotFound");
    expect(txPairingDeleteMany).not.toHaveBeenCalled();
    expect(txPairingCreate).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});

/**
 * Final review, finding 2: the unfinished earlier round is game history too.
 * `db.round.findMany` is answered from a small round table filtered like
 * Prisma would (status / roundNumber), so the test does not pin the query.
 */
type FakeRound = { roundNumber: number; status: string; pairings: { whitePlayerId: string; blackPlayerId: string | null; result: string }[] };
function matchesStatus(status: string, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter === "string") return status === filter;
  const f = filter as { not?: string; in?: string[]; notIn?: string[] };
  if (f.not !== undefined && status === f.not) return false;
  if (f.in && !f.in.includes(status)) return false;
  if (f.notIn && f.notIn.includes(status)) return false;
  return true;
}
function answerRoundsFrom(table: FakeRound[]) {
  return async (args: { where?: { status?: unknown; roundNumber?: { lt?: number } } }) =>
    table
      .filter((r) => matchesStatus(r.status, args?.where?.status))
      .filter((r) => args?.where?.roundNumber?.lt === undefined || r.roundNumber < args.where.roundNumber.lt)
      .sort((a, b) => a.roundNumber - b.roundNumber);
}

describe("pair the rest: an unfinished earlier round is game history", () => {
  test("round 1 still paired (no result) reaches the engine before round 2 is paired", async () => {
    roundFindMany.mockImplementation(
      answerRoundsFrom([
        { roundNumber: 1, status: "PAIRED", pairings: [{ whitePlayerId: "pC", blackPlayerId: "pD", result: "NOT_PLAYED" }] },
        { roundNumber: 2, status: "PAIRED", pairings: [] },
      ]),
    );
    const res = await callPost({ keepPaired: true });
    expect(res.status).toBe(200);
    const input = generatePairings.mock.calls[0][0] as { gameHistory: { white: string; black: string }[][] };
    expect(input.gameHistory).toHaveLength(1);
    expect(input.gameHistory[0]).toEqual([expect.objectContaining({ white: "pC", black: "pD", result: 0, blackScore: 0 })]);
  });
});

/**
 * F-A4: a regenerate of a paired round 1 whose field the rating display
 * cannot rank answers generation's explained 409 (NO_RATING_FOR_DISPLAY /
 * BLANKET_DEFAULT_NOT_CONFIGURED) with its settings / rating ways out — not
 * the plain 400. No lottery: round 1 exists already.
 */
describe("regenerate round 1 — the rating preflight answers the explained block (F-A4)", () => {
  type Block = { code: string; block: { code: string; workarounds: { id: string }[] } };
  const unratedRound1 = (unratedHandling: string) => {
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, unratedHandling, unratedDefaultRating: null });
    roundFindUnique.mockResolvedValue({ id: "round-1", roundNumber: 1, status: "PAIRED", stageId: null, pairings: [] });
    playerFindMany.mockResolvedValue(PLAYER_IDS.map((id, i) => ({ ...playerRow(id, i), ratingNational: 0 })));
  };
  const workaroundIds = (res: { body: unknown }) => (res.body as Block).block.workarounds.map((w) => w.id);

  test.each([
    ["full", undefined],
    ["keep-paired", { keepPaired: true }],
  ])("%s: NO_RATING_FOR_DISPLAY, ways out without the lottery, nothing written", async (_label, body) => {
    unratedRound1("ESTIMATE_REQUIRED");
    const res = await callPost(body);
    expect(res.status).toBe(409);
    expect((res.body as Block).code).toBe("NO_RATING_FOR_DISPLAY");
    expect(workaroundIds(res)).toEqual(["sortUnratedToEnd", "changeRatingDisplay", "updateRatings"]);
    expect(generatePairings).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test.each([
    ["full", undefined],
    ["keep-paired", { keepPaired: true }],
  ])("%s: BLANKET_DEFAULT_NOT_CONFIGURED opens the settings", async (_label, body) => {
    unratedRound1("BLANKET_DEFAULT");
    const res = await callPost(body);
    expect(res.status).toBe(409);
    expect((res.body as Block).code).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
    expect(workaroundIds(res)).toEqual(["openSettings", "sortUnratedToEnd", "updateRatings"]);
  });

  test("from round 2 on an unrated field is paired as before (no preflight)", async () => {
    playerFindMany.mockResolvedValue(PLAYER_IDS.map((id, i) => ({ ...playerRow(id, i), ratingNational: 0 })));
    tournamentFindUnique.mockResolvedValue({ ...swissTournament, unratedHandling: "ESTIMATE_REQUIRED" });
    const res = await callPost();
    expect(res.status).toBe(200);
  });
});

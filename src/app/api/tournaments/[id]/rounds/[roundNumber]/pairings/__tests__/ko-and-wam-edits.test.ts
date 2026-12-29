/// <reference types="vitest/globals" />
/**
 * PATCH …/rounds/[n]/pairings in a knockout round and in a WAM round
 * (docs/plans/arbiter-flexibility.md, Phase 2).
 *
 * Knockout: the edit keeps the bracket slot fields consistent — a round made
 * by hand gets its slots from the editor's board order, an automatic round
 * keeps the slots of the rows the arbiter did not touch, a multi-game match
 * keeps one slot, and a layout that would corrupt advancement (a player in
 * two matches, more games than the match has) is refused before anything is
 * written. A tiebreak sub-round's games stay in their parent match's slot.
 *
 * WAM: the standings are kept per group, so a game across groups would count
 * nowhere — an acknowledgeable block says so.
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
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    tournament: { findUniqueOrThrow: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({ stampChess960Positions: vi.fn().mockResolvedValue(undefined) }));

import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";

const mockRoundFindUnique = vi.mocked(db.round.findUnique);
const mockPlayerFindMany = vi.mocked(db.player.findMany);
const mockTournament = vi.mocked(db.tournament.findUniqueOrThrow);
const mockTransaction = vi.mocked(db.$transaction);
const mockAuth = vi.mocked(requireTournamentAccess);

interface Row {
  id: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  isManual: boolean;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
}

let roundRow: Record<string, unknown>;
let rows: Row[];
let parentRound: Record<string, unknown> | null;
let txPairing: Record<"findMany" | "deleteMany" | "update" | "create", ReturnType<typeof vi.fn>>;

function r(id: string, board: number, w: string, b: string | null, extra: Partial<Row> = {}): Row {
  return {
    id,
    boardNumber: board,
    whitePlayerId: w,
    blackPlayerId: b,
    result: b ? "NOT_PLAYED" : "BYE",
    isManual: true,
    koBracketSlot: null,
    koMatchNumber: null,
    ...extra,
  };
}

const PLAYERS = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id, i) => ({
  id,
  active: true,
  name: id.toUpperCase(),
  group: i < 4 ? "A" : "B",
}));

function setTournament(extra: Record<string, unknown>) {
  mockTournament.mockResolvedValue({
    id: "t1",
    type: "KNOCKOUT",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    fideMode: "OFF",
    koGamesPerMatch: 1,
    ...extra,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  rows = [];
  parentRound = null;
  roundRow = {
    id: "round3",
    tournamentId: "t1",
    roundNumber: 3,
    status: "PAIRED",
    koBracketType: "WINNER",
    koRoundIndex: 2,
    koTiebreakStage: null,
    koParentRoundNumber: null,
  };
  mockRoundFindUnique.mockImplementation((async (args: { where: { tournamentId_roundNumber: { roundNumber: number } } }) => {
    const n = args.where.tournamentId_roundNumber.roundNumber;
    if (n === 3) return { ...roundRow, pairings: rows };
    if (parentRound && n === parentRound.roundNumber) return parentRound;
    return null;
  }) as never);
  mockPlayerFindMany.mockImplementation((async (args: { where: { id: { in: string[] } } }) =>
    PLAYERS.filter((p) => args.where.id.in.includes(p.id))) as never);
  setTournament({});
  txPairing = {
    findMany: vi.fn(async () => rows),
    deleteMany: vi.fn(),
    update: vi.fn(),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: `new-${data.boardNumber}`, ...data })),
  };
  mockTransaction.mockImplementation((async (cb: (tx: unknown) => unknown) =>
    cb({ $queryRaw: vi.fn(async () => [{ status: "PAIRED" }]), pairing: txPairing })) as never);
});

async function callPatch(body: unknown) {
  const { PATCH } = await import("../route");
  return PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", roundNumber: "3" }),
  }) as Promise<{ body: unknown; status: number }>;
}

const created = () =>
  txPairing.create.mock.calls.map(([a]) => {
    const d = (a as { data: Record<string, unknown> }).data;
    return [d.whitePlayerId, d.blackPlayerId, d.koBracketSlot, d.koMatchNumber];
  });

describe("knockout round — slots from the editor", () => {
  test("a round made by hand: slots follow the board order, a bye is a slot", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
        { whitePlayerId: "p3", blackPlayerId: "p4", boardNumber: 2 },
        { whitePlayerId: "p5", blackPlayerId: null, boardNumber: 3 },
      ],
    });
    expect(res.status).toBe(200);
    expect(created()).toEqual([
      ["p1", "p2", 1, 1],
      ["p3", "p4", 2, 1],
      ["p5", null, 3, 1],
    ]);
  });

  test("a multi-game match: the same two players on several boards share one slot", async () => {
    setTournament({ koGamesPerMatch: 2 });
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
        { whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 2 },
        { whitePlayerId: "p3", blackPlayerId: "p4", boardNumber: 3 },
      ],
    });
    expect(res.status).toBe(200);
    expect(created()).toEqual([
      ["p1", "p2", 1, 1],
      ["p2", "p1", 1, 2],
      ["p3", "p4", 2, 1],
    ]);
  });

  test("a player in two matches is refused before anything is written", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
        { whitePlayerId: "p1", blackPlayerId: "p3", boardNumber: 2 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "koPlayerInTwoMatches" });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(txPairing.create).not.toHaveBeenCalled();
  });

  test("more games in a match than the tournament plays is refused", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
        { whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 2 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "koTooManyGames" });
    expect(txPairing.create).not.toHaveBeenCalled();
  });

  test("reordering a round made by hand renumbers its slots", async () => {
    rows = [
      r("a", 1, "p1", "p2", { koBracketSlot: 1, koMatchNumber: 1 }),
      r("b", 2, "p3", "p4", { koBracketSlot: 2, koMatchNumber: 1 }),
    ];
    const res = await callPatch({
      updates: [
        { pairingId: "a", whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 2 },
        { pairingId: "b", whitePlayerId: "p3", blackPlayerId: "p4", boardNumber: 1 },
      ],
      deletions: [],
      additions: [],
    });
    expect(res.status).toBe(200);
    const updates = txPairing.update.mock.calls.map(([a]) => a as { where: { id: string }; data: Record<string, unknown> });
    expect(updates.find((u) => u.where.id === "a")!.data).toMatchObject({ koBracketSlot: 2, koMatchNumber: 1 });
    expect(updates.find((u) => u.where.id === "b")!.data).toMatchObject({ koBracketSlot: 1, koMatchNumber: 1 });
  });

  test("an automatic round edited by hand keeps the bracket slots of untouched rows", async () => {
    rows = [
      r("m1", 1, "p2", "p3", { koBracketSlot: 2, koMatchNumber: 1, isManual: false }),
      r("m2", 2, "p6", "p7", { koBracketSlot: 3, koMatchNumber: 1, isManual: false }),
      r("bye1", 3, "p1", null, { koBracketSlot: 1, koMatchNumber: 1, isManual: false }),
      r("bye4", 4, "p8", null, { koBracketSlot: 4, koMatchNumber: 1, isManual: false }),
    ];
    const res = await callPatch({
      updates: [{ pairingId: "m2", whitePlayerId: "p7", blackPlayerId: "p6", boardNumber: 2 }],
      deletions: [],
      additions: [],
    });
    expect(res.status).toBe(200);
    // Only the edited row is written, keeping its slot; the byes stay put.
    expect(txPairing.update).toHaveBeenCalledTimes(1);
    expect(txPairing.update.mock.calls[0][0]).toMatchObject({
      where: { id: "m2" },
      data: { whitePlayerId: "p7", blackPlayerId: "p6", koBracketSlot: 3, koMatchNumber: 1, isManual: true },
    });
  });
});

describe("knockout tiebreak sub-round — games stay in their parent match", () => {
  beforeEach(() => {
    roundRow = { ...roundRow, koTiebreakStage: "RAPID", koParentRoundNumber: 2 };
    parentRound = {
      id: "round2",
      roundNumber: 2,
      koParentRoundNumber: null,
      pairings: [
        r("x", 1, "p1", "p2", { koBracketSlot: 1, koMatchNumber: 1, isManual: false }),
        r("y", 2, "p3", "p4", { koBracketSlot: 2, koMatchNumber: 1, isManual: false }),
      ],
    };
  });

  test("a game between the two players of a parent match takes that match's slot", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p4", blackPlayerId: "p3", boardNumber: 1 }],
    });
    expect(res.status).toBe(200);
    expect(created()).toEqual([["p4", "p3", 2, 1]]);
  });

  test("a pair that did not meet in the parent round is refused", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p1", blackPlayerId: "p3", boardNumber: 1 }],
    });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "koTiebreakPairNotInMatch" });
    expect(txPairing.create).not.toHaveBeenCalled();
  });
});

describe("non-knockout rounds are unchanged", () => {
  test("a Swiss round still refuses a player twice", async () => {
    setTournament({ type: "SWISS" });
    roundRow = { ...roundRow, koBracketType: null, koRoundIndex: null };
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 },
        { whitePlayerId: "p2", blackPlayerId: "p1", boardNumber: 2 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "duplicatePlayerInRound" });
  });

  test("a Swiss round's additions carry no slot", async () => {
    setTournament({ type: "SWISS" });
    roundRow = { ...roundRow, koBracketType: null, koRoundIndex: null };
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
    });
    expect(res.status).toBe(200);
    const data = (txPairing.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.koBracketSlot).toBeUndefined();
  });
});

describe("WAM — a game across groups is explained and acknowledgeable", () => {
  beforeEach(() => {
    setTournament({ type: "WAM" });
    roundRow = { ...roundRow, koBracketType: null, koRoundIndex: null, wamPhase: "GROUP" };
  });
  const crossGroup = {
    updates: [],
    deletions: [],
    additions: [
      { whitePlayerId: "p1", blackPlayerId: "p5", boardNumber: 1 },
      { whitePlayerId: "p2", blackPlayerId: "p3", boardNumber: 2 },
    ],
  };

  test("refused without the acknowledgement: 409 WAM_CROSS_GROUP_GAME, nothing written", async () => {
    const res = await callPatch(crossGroup);
    expect(res.status).toBe(409);
    const body = res.body as { code: string; block: { overridable: boolean; ack: string; reason: string } };
    expect(body.code).toBe("WAM_CROSS_GROUP_GAME");
    expect(body.block.overridable).toBe(true);
    expect(body.block.ack).toBe("WAM_CROSS_GROUP_GAME");
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(txPairing.create).not.toHaveBeenCalled();
  });

  test("accepted: saved, backed up, BLOCK_OVERRIDDEN audited", async () => {
    const res = await callPatch({ ...crossGroup, acknowledge: ["WAM_CROSS_GROUP_GAME"] });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledTimes(1);
    expect(txPairing.create).toHaveBeenCalledTimes(2);
    const audits = vi.mocked(logAudit).mock.calls.map(([e]) => e as { type: string; meta?: Record<string, unknown> });
    expect(audits.filter((a) => a.type === "BLOCK_OVERRIDDEN")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ block: "WAM_CROSS_GROUP_GAME", count: 1 }) }),
    ]);
  });

  test("games within a group need no acknowledgement", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }],
    });
    expect(res.status).toBe(200);
  });
});

// A9 (WAM knockout on stages): a WAM tournament keeps `type: "WAM"` when a
// knockout stage follows its groups. The knockout round's games are no group
// games — pairing two group winners is the point of the bracket.
describe("WAM → knockout pipeline — a knockout round's games cross the groups freely", () => {
  beforeEach(() => {
    setTournament({ type: "WAM" });
    roundRow = { ...roundRow, pairingSystem: "KNOCKOUT", stageId: "s1", wamPhase: null };
  });

  test("no WAM_CROSS_GROUP_GAME for a bracket round of the appended stage", async () => {
    const res = await callPatch({
      updates: [],
      deletions: [],
      additions: [
        { whitePlayerId: "p1", blackPlayerId: "p5", boardNumber: 1 },
        { whitePlayerId: "p6", blackPlayerId: "p2", boardNumber: 2 },
      ],
    });
    expect(res.status).toBe(200);
    expect(txPairing.create).toHaveBeenCalledTimes(2);
  });
});

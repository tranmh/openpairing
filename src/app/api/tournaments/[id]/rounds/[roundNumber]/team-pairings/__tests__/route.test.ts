/// <reference types="vitest/globals" />
/**
 * PATCH /api/tournaments/[id]/rounds/[roundNumber]/team-pairings — the team
 * pairing editor (docs/plans/arbiter-flexibility.md, Phase 2).
 *
 * `{ additions: [{ homeTeamId, awayTeamId | null, position? }], deletions: [id],
 *    updates: [{ teamPairingId, homeTeamId, awayTeamId | null, position? }] }`
 * (null away = a team bye). Only while the round is PAIRED (explained block
 * otherwise), round lock first. The server builds the boards from the active
 * rosters; withdrawn teams are an acknowledgeable block that reinstates them.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/chess960", () => ({ stampChess960Positions: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));
// Push: snapshot before the edit, the difference sent after the commit.
const PUSH_BEFORE = { tournamentId: "t1", roundNumber: 3, view: null, messages: [] };
vi.mock("@/lib/push/change", () => ({
  snapshotRoundPush: vi.fn(async () => PUSH_BEFORE),
  fireRoundChanged: vi.fn(),
}));

const roundFindUnique = vi.fn();
const tournamentFindUniqueOrThrow = vi.fn();
const teamFindMany = vi.fn();
const boardPairingFindMany = vi.fn();
const postponementFindMany = vi.fn();
const transaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    tournament: { findUniqueOrThrow: (...a: unknown[]) => tournamentFindUniqueOrThrow(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    boardPairing: { findMany: (...a: unknown[]) => boardPairingFindMany(...a) },
    postponementRequest: { findMany: (...a: unknown[]) => postponementFindMany(...a) },
    stage: { findUnique: vi.fn(async () => null) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { stampChess960Positions } from "@/lib/chess960";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";

interface Row {
  id: string;
  homeTeamId: string;
  awayTeamId: string | null;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  isManual: boolean;
  matchNumber?: number;
}

let rows: Row[];
let roundStatus: string;
let lockedStatus: string | null;
let roundExtra: Record<string, unknown>;
let created: { data: Record<string, unknown> }[];
let boards: { data: Record<string, unknown> }[];
let txQueryRaw: ReturnType<typeof vi.fn>;
let txTeamPairing: Record<string, ReturnType<typeof vi.fn>>;
let txBoardPairing: Record<string, ReturnType<typeof vi.fn>>;
/** The round's boards (with their match row) as the edit reads them; results lock a match. */
let boardRows: { teamPairingId: string; result: string; blackPlayerId: string | null }[];
let txRoundUpdate: ReturnType<typeof vi.fn>;
let txTeamUpdate: ReturnType<typeof vi.fn>;
/** Team leagues: the round's postponement requests, and the facts of its match rows (by id). */
let requests: { id: string; teamPairingId: string; status: string }[];
let facts: Record<string, Record<string, unknown>>;
let txRequestCreateMany: ReturnType<typeof vi.fn>;

const member = (team: string, n: number, active = true) => ({
  playerId: `${team}${n}`,
  boardNumber: n,
  player: { id: `${team}${n}`, active },
});
const TEAMS = [
  { id: "A", name: "Alpha", active: true, members: [member("A", 1), member("A", 2)] },
  { id: "B", name: "Beta", active: true, members: [member("B", 1), member("B", 2)] },
  { id: "C", name: "Gamma", active: true, members: [member("C", 1), member("C", 2, false), member("C", 3)] },
  { id: "D", name: "Delta", active: true, members: [member("D", 1)] },
  { id: "W", name: "Withdrawn", active: false, members: [member("W", 1), member("W", 2)] },
];

function tournament(extra: Record<string, unknown> = {}) {
  tournamentFindUniqueOrThrow.mockResolvedValue({
    id: "t1",
    type: "SWISS_TEAM",
    boardCount: 2,
    colorForHome: "WHITE",
    allBoardsSameColor: false,
    pointsForBye: 1,
    matchPointsForBye: 2,
    koGamesPerMatch: 1,
    fideMode: "OFF",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    ...extra,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  rows = [{ id: "m1", homeTeamId: "A", awayTeamId: "B", koBracketSlot: null, koMatchNumber: null, isManual: false, matchNumber: 1 }];
  roundStatus = "PAIRED";
  lockedStatus = "PAIRED";
  roundExtra = { koBracketType: null };
  created = [];
  boards = [];
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  roundFindUnique.mockImplementation(async (args: { include?: Record<string, unknown> }) => {
    if (args.include && "teamPairings" in args.include && !(args.include.teamPairings as { include?: unknown }).include) {
      return { id: "r3", roundNumber: 3, status: roundStatus, teamPairings: rows, ...roundExtra };
    }
    return { id: "r3", roundNumber: 3, status: "PAIRED", teamPairings: [] };
  });
  tournament();
  teamFindMany.mockResolvedValue(TEAMS);
  txQueryRaw = vi.fn(async () => (lockedStatus === null ? [] : [{ status: lockedStatus }]));
  requests = [];
  facts = {};
  const openRequests = async (args: { where: { teamPairingId?: { in: string[] }; status?: { in: string[] } } }) =>
    requests.filter(
      (r) =>
        (!args.where.teamPairingId || args.where.teamPairingId.in.includes(r.teamPairingId)) &&
        (!args.where.status || args.where.status.in.includes(r.status)),
    );
  postponementFindMany.mockImplementation(openRequests);
  txRequestCreateMany = vi.fn();
  txTeamPairing = {
    // The locked rows, or (by id) an edited match's facts.
    findMany: vi.fn(async (args: { where: { id?: { in: string[] } } }) =>
      args.where.id
        ? rows.filter((r) => args.where.id!.in.includes(r.id)).map((r) => ({ id: r.id, homeTeamId: r.homeTeamId, ...(facts[r.id] ?? {}) }))
        : rows,
    ),
    create: vi.fn(async (args: { data: Record<string, unknown> }) => {
      created.push(args);
      return { id: `tp${created.length}`, ...args.data };
    }),
    deleteMany: vi.fn(),
    update: vi.fn(),
  };
  boardRows = [];
  // Boards of matches still in the round (a deleted match's boards cascade).
  const liveBoards = () => boardRows.filter((b) => rows.some((r) => r.id === b.teamPairingId));
  boardPairingFindMany.mockImplementation(async () => liveBoards());
  txBoardPairing = {
    create: vi.fn(async (args: { data: Record<string, unknown> }) => boards.push(args)),
    findMany: vi.fn(async () => liveBoards()),
  };
  txRoundUpdate = vi.fn();
  txTeamUpdate = vi.fn();
  transaction.mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({
      $queryRaw: txQueryRaw,
      teamPairing: txTeamPairing,
      boardPairing: txBoardPairing,
      team: { update: txTeamUpdate },
      round: { update: txRoundUpdate },
      broadcastGame: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      postponementRequest: { findMany: vi.fn(openRequests), createMany: txRequestCreateMany },
    }),
  );
});

async function callPatch(body: unknown) {
  const { PATCH } = await import("../route");
  return PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", roundNumber: "3" }),
  }) as Promise<{ body: unknown; status: number }>;
}

const audits = (type: string) =>
  vi.mocked(logAudit).mock.calls.map(([e]) => e as { type: string; meta?: Record<string, unknown> }).filter((e) => e.type === type);

describe("PATCH team-pairings — guards", () => {
  test("404 when the round does not exist", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = await callPatch({ additions: [] });
    expect(res.status).toBe(404);
  });

  test("400 for an individual tournament", async () => {
    tournament({ type: "SWISS" });
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "teamPairingsTeamTournamentOnly" });
  });

  test("a completed round: the explained ROUND_NOT_PAIRED block, nothing written", async () => {
    roundStatus = "COMPLETED";
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(409);
    const body = res.body as { code: string; block: { overridable: boolean; workarounds: { id: string; params?: unknown }[] } };
    expect(body.code).toBe("ROUND_NOT_PAIRED");
    expect(body.block.overridable).toBe(false);
    expect(body.block.workarounds).toEqual([expect.objectContaining({ id: "enterResults", params: { roundNumber: 3 } })]);
    expect(transaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("a round completed while the edit waited for the lock: same block, rolled back", async () => {
    lockedStatus = "COMPLETED";
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("ROUND_NOT_PAIRED");
    expect(txTeamPairing.create).not.toHaveBeenCalled();
  });

  test("a round deleted while the edit waited: 404", async () => {
    lockedStatus = null;
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(404);
    expect(txTeamPairing.create).not.toHaveBeenCalled();
  });

  test("a malformed body is a validation error", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: 7 }] });
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  test.each([
    [{ additions: [{ homeTeamId: "A", awayTeamId: "C" }] }, "duplicateTeamInRound"],
    [{ additions: [{ homeTeamId: "C", awayTeamId: "C" }] }, "teamCannotPlayItself"],
    [{ additions: [{ homeTeamId: "C", awayTeamId: "X" }] }, "teamsNotInTournament"],
    [{ deletions: ["nope"] }, "teamPairingNotInRound"],
  ])("refuses %j with %s before anything is written", async (body, key) => {
    const res = await callPatch(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: key });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("PATCH team-pairings — writes", () => {
  test("a match by hand: round lock first, boards from the active rosters, manual, backed up and audited", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "PAIRING_EDITED", 3);
    expect(txQueryRaw.mock.invocationCallOrder[0]).toBeLessThan(txTeamPairing.create.mock.invocationCallOrder[0]);
    expect(created.map((c) => c.data)).toEqual([
      expect.objectContaining({ roundId: "r3", homeTeamId: "C", awayTeamId: "D", isManual: true }),
    ]);
    // C's board-2 player is withdrawn: C3 moves up; D has one player only, so
    // board 2 is lost by forfeit and counts in the match score (final review,
    // finding 12).
    expect(boards.map((b) => [b.data.boardNumber, b.data.whitePlayerId, b.data.blackPlayerId, b.data.result])).toEqual([
      [1, "C1", "D1", "NOT_PLAYED"],
      [2, "C3", null, "WHITE_WIN_FORFEIT"],
    ]);
    expect(txTeamPairing.update).toHaveBeenCalledWith({ where: { id: "tp1" }, data: { homeScore: 1, awayScore: 0 } });
    expect((res.body as { warnings: unknown[] }).warnings).toEqual([{ teamId: "D", name: "Delta", missingBoards: 1 }]);
    expect(stampChess960Positions).toHaveBeenCalled();
    expect(audits("PAIRING_EDITED_MANUALLY")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ roundNumber: 3, teamPlay: true, addedCount: 1 }) }),
    ]);
  });

  test("push: snapshot before the transaction, the changed push after the commit", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(200);
    expect(snapshotRoundPush).toHaveBeenCalledWith("r3");
    expect(vi.mocked(snapshotRoundPush).mock.invocationCallOrder[0]).toBeLessThan(transaction.mock.invocationCallOrder[0]);
    expect(fireRoundChanged).toHaveBeenCalledWith(PUSH_BEFORE, "r3");
    expect(vi.mocked(fireRoundChanged).mock.invocationCallOrder[0]).toBeGreaterThan(transaction.mock.invocationCallOrder[0]);
  });

  test("push: a refused edit (rolled back) sends nothing", async () => {
    lockedStatus = "COMPLETED";
    await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(fireRoundChanged).not.toHaveBeenCalled();
  });

  test("a team bye: the bye score and bye boards for the active members", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: null }] });
    expect(res.status).toBe(200);
    expect(created[0].data).toMatchObject({ homeTeamId: "C", awayTeamId: null, homeScore: 2, awayScore: 0, isManual: true });
    expect(boards.map((b) => [b.data.boardNumber, b.data.whitePlayerId, b.data.blackPlayerId, b.data.result])).toEqual([
      [1, "C1", null, "BYE"],
      [2, "C3", null, "BYE"],
    ]);
  });

  test("an update replaces the match (boards rebuilt)", async () => {
    const res = await callPatch({ updates: [{ teamPairingId: "m1", homeTeamId: "B", awayTeamId: "A" }] });
    expect(res.status).toBe(200);
    expect(txTeamPairing.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["m1"] } } });
    expect(created[0].data).toMatchObject({ homeTeamId: "B", awayTeamId: "A" });
  });

  test("a deletion removes the match", async () => {
    const res = await callPatch({ deletions: ["m1"] });
    expect(res.status).toBe(200);
    expect(txTeamPairing.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["m1"] } } });
    expect(txTeamPairing.create).not.toHaveBeenCalled();
  });

  test("a withdrawn team: refused without the acknowledgement", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "W" }] });
    expect(res.status).toBe(409);
    const body = res.body as { code: string; block: { overridable: boolean; reason: string } };
    expect(body.code).toBe("TEAM_WITHDRAWN");
    expect(body.block.overridable).toBe(true);
    expect(body.block.reason).toBe("reason.TEAM_WITHDRAWN");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("a withdrawn team, acknowledged: reinstated, audited, paired", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "W" }], acknowledge: ["TEAM_WITHDRAWN"] });
    expect(res.status).toBe(200);
    expect(txTeamUpdate).toHaveBeenCalledWith({ where: { id: "W", tournamentId: "t1" }, data: { active: true } });
    expect(audits("BLOCK_OVERRIDDEN")).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ block: "TEAM_WITHDRAWN", teamIds: ["W"] }) }),
    ]);
    expect(audits("TEAM_UPDATED")).toEqual([expect.objectContaining({ meta: { reinstated: true } })]);
    expect(created).toHaveLength(1);
    // The Tournament row last, after the match and board writes: a team round
    // generation in flight sees the reinstatement under that lock or is
    // waited for (FINDING-13, the team twin).
    expect(tournamentLockOrder(txQueryRaw)).toBeGreaterThan(txTeamPairing.create.mock.invocationCallOrder[0]);
  });
});

// Final review, finding 4: TeamPairing.matchNumber is the order the matches
// are listed in; the editor keeps it dense (1..n) and in the arbiter's order.
describe("PATCH team-pairings — match numbers", () => {
  const row = (id: string, home: string, away: string | null, matchNumber: number): Row => ({
    id, homeTeamId: home, awayTeamId: away, koBracketSlot: null, koMatchNumber: null, isManual: false, matchNumber,
  });

  test("an addition is numbered after the existing matches", async () => {
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(200);
    expect(created[0].data).toMatchObject({ homeTeamId: "C", matchNumber: 2 });
    const renumbered = txTeamPairing.update.mock.calls.filter(
      (c) => "matchNumber" in (c[0] as { data: Record<string, unknown> }).data,
    );
    expect(renumbered).toEqual([]);
  });

  test("an update keeps the replaced match's place; additions follow", async () => {
    rows = [row("m1", "A", "B", 1), row("m2", "C", "D", 2)];
    const res = await callPatch({
      deletions: ["m1"],
      updates: [{ teamPairingId: "m2", homeTeamId: "D", awayTeamId: "C" }],
      additions: [{ homeTeamId: "A", awayTeamId: "B" }],
    });
    expect(res.status).toBe(200);
    expect(created.map((c) => [c.data.homeTeamId, c.data.matchNumber])).toEqual([
      ["D", 1],
      ["A", 2],
    ]);
  });

  test("a deletion closes the gap: the later matches move up", async () => {
    rows = [row("m1", "A", "B", 1), row("m2", "C", "D", 2)];
    const res = await callPatch({ deletions: ["m1"] });
    expect(res.status).toBe(200);
    expect(txTeamPairing.update).toHaveBeenCalledWith({ where: { id: "m2" }, data: { matchNumber: 1 } });
  });

  test("knockout: the game rows are numbered in bracket-slot order", async () => {
    tournament({ type: "KNOCKOUT_TEAM", koGamesPerMatch: 2 });
    roundExtra = { koBracketType: "WINNER", koTiebreakStage: null };
    rows = [];
    const res = await callPatch({
      additions: [
        { homeTeamId: "A", awayTeamId: "B", position: 2 },
        { homeTeamId: "C", awayTeamId: null, position: 1 },
      ],
    });
    expect(res.status).toBe(200);
    expect(created.map((c) => [c.data.homeTeamId, c.data.koBracketSlot, c.data.matchNumber])).toEqual([
      ["A", 2, 2],
      ["B", 2, 3],
      ["C", 1, 1],
    ]);
  });
});

describe("PATCH team-pairings — knockout rounds", () => {
  beforeEach(() => {
    tournament({ type: "KNOCKOUT_TEAM", koGamesPerMatch: 2 });
    roundExtra = { koBracketType: "WINNER", koTiebreakStage: null };
    rows = [];
  });

  test("a match is koGamesPerMatch game rows sharing a slot, slots in the editor's order", async () => {
    const res = await callPatch({
      additions: [
        { homeTeamId: "A", awayTeamId: "B", position: 1 },
        { homeTeamId: "C", awayTeamId: null, position: 2 },
      ],
    });
    expect(res.status).toBe(200);
    expect(created.map((c) => [c.data.homeTeamId, c.data.awayTeamId, c.data.koBracketSlot, c.data.koMatchNumber])).toEqual([
      ["A", "B", 1, 1],
      ["B", "A", 1, 2],
      ["C", null, 2, 1],
    ]);
    // A knockout team bye advances with the match points of a bye, no boards.
    expect(created[2].data).toMatchObject({ homeScore: 2 });
  });

  test("deleting a knockout match removes all of its games", async () => {
    rows = [
      { id: "g1", homeTeamId: "A", awayTeamId: "B", koBracketSlot: 1, koMatchNumber: 1, isManual: true },
      { id: "g2", homeTeamId: "B", awayTeamId: "A", koBracketSlot: 1, koMatchNumber: 2, isManual: true },
    ];
    const res = await callPatch({ deletions: ["g1"] });
    expect(res.status).toBe(200);
    expect(txTeamPairing.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["g1", "g2"] } } });
  });
});

/**
 * Final review, finding 5: a round with results stays extendable. Matches
 * whose boards hold an entered result are locked (PAIRING_HAS_RESULT, class
 * ii); everything else can be added, replaced or removed. Decided again on
 * the boards as they are under the round lock.
 */
describe("PATCH team-pairings — an IN_PROGRESS round", () => {
  beforeEach(() => {
    roundStatus = "IN_PROGRESS";
    lockedStatus = "IN_PROGRESS";
    rows = [
      { id: "m1", homeTeamId: "A", awayTeamId: "B", koBracketSlot: null, koMatchNumber: null, isManual: true },
      { id: "m2", homeTeamId: "C", awayTeamId: "D", koBracketSlot: null, koMatchNumber: null, isManual: true },
    ];
    boardRows = [
      { teamPairingId: "m1", result: "WHITE_WIN", blackPlayerId: "B1" },
      { teamPairingId: "m1", result: "NOT_PLAYED", blackPlayerId: "B2" },
      { teamPairingId: "m2", result: "NOT_PLAYED", blackPlayerId: "D1" },
    ];
  });

  test("a match without results can be replaced; the match with a result stays", async () => {
    const res = await callPatch({ updates: [{ teamPairingId: "m2", homeTeamId: "D", awayTeamId: "C" }] });
    expect(res.status).toBe(200);
    expect(txTeamPairing.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["m2"] } } });
    expect(created.map((c) => [c.data.homeTeamId, c.data.awayTeamId])).toEqual([["D", "C"]]);
  });

  test("a match added to the round", async () => {
    rows = [rows[0]];
    const res = await callPatch({ additions: [{ homeTeamId: "C", awayTeamId: "D" }] });
    expect(res.status).toBe(200);
    expect(created).toHaveLength(1);
  });

  test("deleting or replacing the match with a result: PAIRING_HAS_RESULT, nothing written", async () => {
    for (const body of [{ deletions: ["m1"] }, { updates: [{ teamPairingId: "m1", homeTeamId: "B", awayTeamId: "A" }] }]) {
      const res = await callPatch(body);
      expect(res.status).toBe(409);
      const answer = res.body as { code: string; block: { overridable: boolean; workarounds: { id: string }[] } };
      expect(answer.code).toBe("PAIRING_HAS_RESULT");
      expect(answer.block.overridable).toBe(false);
      expect(answer.block.workarounds.map((w) => w.id)).toEqual(["enterResults"]);
    }
    expect(transaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("a result entered on the replaced match while the edit waited: the block, rolled back", async () => {
    let calls = 0;
    txBoardPairing.findMany.mockImplementation(async () => {
      calls += 1;
      return boardRows.map((b) => (b.teamPairingId === "m2" ? { ...b, result: "DRAW" } : b));
    });
    const res = await callPatch({ updates: [{ teamPairingId: "m2", homeTeamId: "D", awayTeamId: "C" }] });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("PAIRING_HAS_RESULT");
    expect(calls).toBeGreaterThan(0);
    expect(txTeamPairing.deleteMany).not.toHaveBeenCalled();
    expect(txTeamPairing.create).not.toHaveBeenCalled();
  });

  test("removing the last match without results completes the round", async () => {
    boardRows = [
      { teamPairingId: "m1", result: "WHITE_WIN", blackPlayerId: "B1" },
      { teamPairingId: "m1", result: "DRAW", blackPlayerId: "B2" },
      { teamPairingId: "m2", result: "NOT_PLAYED", blackPlayerId: "D1" },
    ];
    txTeamPairing.deleteMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => {
      rows = rows.filter((r) => !where.id.in.includes(r.id));
    });
    const res = await callPatch({ deletions: ["m2"] });
    expect(res.status).toBe(200);
    expect(txRoundUpdate).toHaveBeenCalledWith({ where: { id: "r3" }, data: { status: "COMPLETED" } });
    const { syncTournamentStatus } = await import("@/lib/tournament-status");
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
    // The next round of a schedule is announced.
    const { fireNextRoundPaired } = await import("@/lib/push/next-round");
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 3);
  });
});

/** The order of the Tournament-row lock among the transaction's raw statements (-1: none). */
function tournamentLockOrder(queryRaw: ReturnType<typeof vi.fn>): number {
  const i = queryRaw.mock.calls.findIndex((c) =>
    (c[0] as readonly string[]).join("?").includes('FROM "Tournament"'),
  );
  return i < 0 ? -1 : queryRaw.mock.invocationCallOrder[i];
}

describe("PATCH team-pairings — a league match's facts (Phase 3 review finding 5)", () => {
  const FACTS = {
    scheduledAt: new Date("2026-03-01T09:00:00Z"),
    venueId: "v1",
    venueNumber: 1,
    venueName: "Hall",
    venueAddress: "Street 1",
    hostClubId: null,
    postponedFrom: new Date("2026-02-01T09:00:00Z"),
    clubRemark: "Bring boards",
    directorRemark: "internal",
    factsChangedAt: new Date("2026-01-15T09:00:00Z"),
  };

  test("an update keeping the two teams (home and away swapped) keeps the match id, its facts and its requests", async () => {
    facts.m1 = FACTS;
    requests = [{ id: "pr1", teamPairingId: "m1", status: "REQUESTED" }];
    const res = await callPatch({ additions: [], deletions: [], updates: [{ teamPairingId: "m1", homeTeamId: "B", awayTeamId: "A" }] });
    expect(res.status).toBe(200);
    expect(created).toHaveLength(1);
    const data = created[0].data;
    expect(data).toMatchObject({ id: "m1", homeTeamId: "B", awayTeamId: "A", venueId: "v1", venueName: "Hall", clubRemark: "Bring boards", directorRemark: "internal" });
    expect(data.postponedFrom).toEqual(FACTS.postponedFrom);
    expect(data.scheduledAt).toEqual(FACTS.scheduledAt);
    // A swap moves the effective venue / host: the change stamp moves (iCal SEQUENCE).
    expect((data.factsChangedAt as Date).getTime()).toBeGreaterThan(FACTS.factsChangedAt.getTime());
    // The requests the delete cascaded away are written back under their ids.
    expect(txRequestCreateMany).toHaveBeenCalledWith({ data: requests });
  });

  test("the same teams on the same sides: the facts are kept, the change stamp too", async () => {
    facts.m1 = FACTS;
    const res = await callPatch({ additions: [], deletions: [], updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "B" }] });
    expect(res.status).toBe(200);
    expect(created[0].data).toMatchObject({ id: "m1", venueName: "Hall", factsChangedAt: FACTS.factsChangedAt });
  });

  test("an update giving the match other teams drops the facts (a new match)", async () => {
    facts.m1 = FACTS;
    const res = await callPatch({ additions: [], deletions: [], updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "C" }] });
    expect(res.status).toBe(200);
    expect(created[0].data.id).toBeUndefined();
    expect(created[0].data.venueName).toBeUndefined();
    expect(txRequestCreateMany).not.toHaveBeenCalled();
  });

  test.each([
    ["an update giving the match other teams", { additions: [], deletions: [], updates: [{ teamPairingId: "m1", homeTeamId: "A", awayTeamId: "C" }] }],
    ["a deletion", { additions: [], deletions: ["m1"], updates: [] }],
  ])("%s while a postponement request is open: 409 TEAM_EDIT_OPEN_POSTPONEMENT, nothing written", async (_label, body) => {
    requests = [{ id: "pr1", teamPairingId: "m1", status: "CONSENTED" }];
    const res = await callPatch(body);
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("TEAM_EDIT_OPEN_POSTPONEMENT");
    const block = (res.body as { block: { overridable: boolean; reason: string } }).block;
    expect(block.overridable).toBe(false);
    expect(block.reason).toBe("reason.TEAM_EDIT_OPEN_POSTPONEMENT");
    expect(transaction).not.toHaveBeenCalled();
  });

  test("a decided request does not block a change of who plays", async () => {
    requests = [{ id: "pr1", teamPairingId: "m1", status: "APPROVED" }];
    const res = await callPatch({ additions: [], deletions: ["m1"], updates: [] });
    expect(res.status).toBe(200);
  });

  test("a request opened while the edit waited: the block under the round lock", async () => {
    postponementFindMany.mockResolvedValueOnce([]);
    requests = [{ id: "pr1", teamPairingId: "m1", status: "REQUESTED" }];
    const res = await callPatch({ additions: [], deletions: ["m1"], updates: [] });
    expect(res.status).toBe(409);
    expect(txTeamPairing.deleteMany).not.toHaveBeenCalled();
  });
});

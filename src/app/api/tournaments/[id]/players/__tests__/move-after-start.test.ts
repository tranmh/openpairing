/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/tournaments/[id]/players/move once a tournament has started
 * (docs/plans/arbiter-flexibility.md, Phase 4): the explained blocks and their
 * acceptance, the backup of both tournaments, the withdrawn source row and
 * the new (or reactivated) target row, the late entry in a started target,
 * an open game in the source, the audit on both sides.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string, params?: Record<string, unknown>) =>
    `${ns}.${key}${params?.name ? `:${params.name}` : ""}${params?.names ? `|${params.names}|${params.round}` : ""}${params?.returning ? `[${params.returning}]` : ""}`),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b") }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  insertLateEntryByes: vi.fn(async (_tx: unknown, a: { missedRounds: { roundNumber: number; result: string }[] }) =>
    a.missedRounds.map((m) => ({ roundNumber: m.roundNumber, before: null, after: m.result })),
  ),
  applyMissedRounds: vi.fn(async (_tx: unknown, a: { changes: { roundNumber: number; result: string }[] }) =>
    a.changes.map((m) => ({ roundNumber: m.roundNumber, before: null, after: m.result })),
  ),
}));
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { count: vi.fn() },
    player: { findMany: vi.fn() },
    tournamentAuditEvent: { findMany: vi.fn() },
    pairing: { findMany: vi.fn() },
    boardPairing: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { applyMissedRounds, insertLateEntryByes } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const MOVER = {
  id: "p1",
  startingRank: 1,
  name: "Mover",
  email: null,
  title: null,
  ratingNational: 1900,
  ratingInternational: 2000,
  fideId: "F1",
  nationalId: null,
  birthDate: null,
  federation: "GER",
  sex: null,
  club: "SC",
  clubNumber: null,
  klassenstufe: null,
  pkz: null,
  dwzIndex: null,
  kFactor: null,
  type: null,
  userId: "u-9",
  preferredLocale: "de",
  profileConsent: "OPT_IN",
  photoConsent: false,
  acceptedRulesVersion: null,
  acceptedPrivacyVersion: null,
  entryFeeStatus: "PAID",
  registeredBy: null,
};

let started = { "src-t": 0, "dst-t": 0 } as Record<string, number>;
let startedUnderLock: Record<string, number> | null = null;
let candidates: unknown[] = [];
let openUnderLock = false;
const calls: string[] = [];

const tx = {
  // The move's locks (src/lib/rounds/lock.ts): the rounds of each tournament,
  // the players of each (`lockTournamentPlayers`: the source holds the mover),
  // and both Tournament rows in one statement (`lockTournamentRows`, id order).
  $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join("?");
    if (sql.includes('"Tournament"')) {
      for (const t of values[0] as string[]) calls.push(`lockTournament ${t}`);
      return [];
    }
    if (sql.includes('"Player"')) {
      calls.push(`lockPlayers ${values[0]}`);
      return values[0] === "src-t" ? [{ id: "p1" }] : [];
    }
    calls.push(`lockRounds ${values[0]}`);
    return [];
  }),
  round: {
    count: vi.fn(async (a: { where: { tournamentId: string } }) => {
      // After the Tournament rows are locked (the re-check after the writes).
      const afterRowLock = startedAfterRowLock && calls.some((c) => c.startsWith("lockTournament"));
      return (afterRowLock ? startedAfterRowLock! : (startedUnderLock ?? started))[a.where.tournamentId];
    }),
  },
  player: {
    aggregate: vi.fn(async () => ({ _max: { startingRank: 6 } })),
    update: vi.fn(async (a: { where: { id: string } }) => calls.push(`player.update ${a.where.id}`)),
    create: vi.fn(async () => {
      calls.push("player.create");
      return { id: "p1-copy" };
    }),
    delete: vi.fn(async (a: { where: { id: string } }) => calls.push(`player.delete ${a.where.id}`)),
    // The repeated-move check under the lock (`loadActiveInTarget`): the
    // source rows already withdrawn, then the target's active rows.
    // The provisional rank of the copied row (settleStartingRanks, F-A1).
    findMany: vi.fn(async (a: { where: { tournamentId?: string; active?: boolean; id?: { in: string[] } } }) =>
      a.where.id
        ? a.where.id.in.map((id) => ({ id, startingRank: 0 }))
        : a.where.tournamentId === "src-t"
          ? withdrawnUnderLock
          : activeInTarget,
    ),
  },
  tournamentAuditEvent: { findMany: vi.fn(async () => auditsUnderLock) },
  boardPairing: {
    findMany: vi.fn(async (a: { where: { teamPairing?: unknown } }) =>
      a.where.teamPairing ? [] : boardGames,
    ),
  },
  pairing: {
    findMany: vi.fn(async () =>
      openUnderLock ? [{ whitePlayerId: "p1", blackPlayerId: "x", round: { roundNumber: 4 } }] : [],
    ),
  },
  teamMember: { deleteMany: vi.fn(async () => calls.push("teamMember.deleteMany")) },
  // The re-point path clears the source's baggage of the row.
  forbiddenPair: { deleteMany: vi.fn() },
  excludedRound: { deleteMany: vi.fn() },
  checkIn: { deleteMany: vi.fn() },
  stageSlot: { deleteMany: vi.fn() },
  registration: { updateMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn(async () => targetRegistrations) },
  tournament: {
    update: vi.fn(),
    // The target's status, read again under its Tournament row (FINDING-21).
    findUnique: vi.fn(async () => ({ status: targetStatusUnderLock })),
  },
};
let withdrawnUnderLock: unknown[] = [];
let withdrawnBeforeLock: unknown[] = [];
let activeInTarget: unknown[] = [];
let auditsUnderLock: unknown[] = [];
let targetStatusUnderLock = "IN_PROGRESS";
let startedAfterRowLock: Record<string, number> | null = null;
let targetRegistrations = 0;
let boardGames: { whitePlayerId: string; blackPlayerId: string | null }[] = [];

type Res = { status: number; body: Record<string, unknown> & { block?: Record<string, unknown> } };
async function move(body: Record<string, unknown> = {}): Promise<Res> {
  const { POST } = await import("../move/route");
  return (await POST(
    { json: () => Promise.resolve({ destinationTournamentId: "dst-t", playerIds: ["p1"], ...body }) } as Request,
    { params: Promise.resolve({ id: "src-t" }) },
  )) as unknown as Res;
}

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "COMPLETED" as const },
];

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  started = { "src-t": 0, "dst-t": 0 };
  startedUnderLock = null;
  startedAfterRowLock = null;
  targetRegistrations = 0;
  candidates = [];
  openUnderLock = false;
  boardGames = [];
  withdrawnUnderLock = [];
  withdrawnBeforeLock = [];
  activeInTarget = [];
  auditsUnderLock = [];
  targetStatusUnderLock = "IN_PROGRESS";
  vi.mocked(db.tournament.findUnique).mockImplementation((async (a: { where: { id: string } }) =>
    a.where.id === "src-t"
      ? { id: "src-t", eventId: "e1", name: "Open A", rrHostPlayerId: null }
      : { id: "dst-t", eventId: "e1", name: "Open B" }) as never);
  vi.mocked(db.round.count).mockImplementation((async (a: { where: { tournamentId: string } }) => started[a.where.tournamentId]) as never);
  vi.mocked(db.player.findMany).mockImplementation((async (a: { where: { tournamentId: string; active?: boolean } }) =>
    // The source's withdrawn movers (`loadActiveInTarget`): none unless a test says so.
    a.where.tournamentId === "src-t" && a.where.active === false
      ? withdrawnBeforeLock
      : a.where.active === false
        ? candidates
        : a.where.active === true
          ? activeInTarget
          : [MOVER]) as never);
  vi.mocked(db.tournamentAuditEvent.findMany).mockResolvedValue([] as never);
  vi.mocked(db.pairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.boardPairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadLateEntryContext).mockResolvedValue({
    system: "SWISS",
    situation: lateEntrySituation({ entity: "player", system: "SWISS", rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 1,
  });
});

const auditTypes = () => vi.mocked(logAudit).mock.calls.map((c) => (c[0] as { type: string; tournamentId: string }).type);

describe("the source started", () => {
  beforeEach(() => {
    started = { "src-t": 2, "dst-t": 0 };
  });

  test("not yet accepted: the explained block, nothing backed up or written", async () => {
    const res = await move();
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_SOURCE_STARTED", overridable: true });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("the block's error is its reason, not a refusal (FINDING-23)", async () => {
    const res = await move();
    expect(res.body.error).toMatch(/^blocks\.reason\.MOVE_SOURCE_STARTED/);
    expect(res.body.error).not.toMatch(/moveSourceStarted/);
  });

  // The first move withdrew p1 ("moved to Open B") and entered the copy p1-copy there.
  const MOVED_OUT = { ...MOVER, active: false };
  const COPY = { ...MOVER, id: "p1-copy", tournamentId: "dst-t", tournament: { name: "Open B" } };
  const LINK = [{ payload: { meta: { fromTournamentId: "src-t", toTournamentId: "dst-t", moves: [{ sourcePlayerId: "p1", targetPlayerId: "p1-copy", mode: "copied" }] } } }];

  test("the same move again (FINDING-20): class ii MOVE_ALREADY_IN_TARGET, the target's player list; nothing backed up or written", async () => {
    withdrawnBeforeLock = [MOVED_OUT];
    activeInTarget = [COPY];
    vi.mocked(db.tournamentAuditEvent.findMany).mockResolvedValue(LINK as never);
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({
      code: "MOVE_ALREADY_IN_TARGET",
      overridable: false,
      workarounds: [{ id: "openPlayers", kind: "link", href: "/tournaments/dst-t/players" }],
    });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("the same move twice at once (FINDING-20): the second finds the person in the target under the lock, rolled back", async () => {
    withdrawnUnderLock = [MOVED_OUT];
    activeInTarget = [COPY];
    auditsUnderLock = LINK;
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_ALREADY_IN_TARGET" });
    expect(tx.player.create).not.toHaveBeenCalled();
    expect(tx.player.update).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("a withdrawn row whose person is not in the target moves as before (the copy is entered)", async () => {
    withdrawnBeforeLock = [MOVED_OUT];
    withdrawnUnderLock = [MOVED_OUT];
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(200);
    expect(tx.player.create).toHaveBeenCalled();
  });

  test("a finished target (FINDING-21): class ii MOVE_DEST_COMPLETED, even acknowledged; reopen it first", async () => {
    vi.mocked(db.tournament.findUnique).mockImplementation((async (a: { where: { id: string } }) =>
      a.where.id === "src-t"
        ? { id: "src-t", eventId: "e1", name: "Open A", rrHostPlayerId: null }
        : { id: "dst-t", eventId: "e1", name: "Open B", status: "COMPLETED" }) as never);
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({
      code: "MOVE_DEST_COMPLETED",
      overridable: false,
      workarounds: [{ id: "reopenTournament", kind: "link", href: "/tournaments/dst-t" }],
    });
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("the target finished while the move waited (FINDING-21): re-read under its Tournament row, rolled back", async () => {
    targetStatusUnderLock = "COMPLETED";
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_DEST_COMPLETED" });
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("accepted: both backed up; the source row withdrawn with the reason; a new row in the target; audited both sides", async () => {
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(200);
    expect(vi.mocked(createAutoBackup).mock.calls).toEqual([
      ["src-t", "PLAYER_MOVE"],
      ["dst-t", "PLAYER_MOVE"],
    ]);
    expect(tx.player.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { active: false, withdrawnAt: expect.any(Date), withdrawnReason: "tournamentApi.playerMovedReason:Open B" },
    });
    const created = (tx.player.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    // A provisional rank, settled under the target's Tournament row (F-A1).
    expect(tx.player.update).toHaveBeenCalledWith({ where: { id: "p1-copy" }, data: { startingRank: 7 } });
    expect(created).toMatchObject({
      tournamentId: "dst-t",
      startingRank: 0,
      name: "Mover",
      fideId: "F1",
      userId: "u-9",
      profileConsent: "OPT_IN",
      active: true,
      ratingNationalAtStart: null,
    });
    expect(created).not.toHaveProperty("claimCode");
    // No board games: the source roster place goes.
    expect(tx.teamMember.deleteMany).toHaveBeenCalledWith({ where: { playerId: "p1" } });
    expect(insertLateEntryByes).not.toHaveBeenCalled();
    expect(res.body).toMatchObject({
      count: 1,
      phase: "source-started",
      moves: [{ sourcePlayerId: "p1", targetPlayerId: "p1-copy", mode: "copied" }],
    });
    expect(auditTypes()).toEqual(["PLAYER_MOVED", "PLAYER_MOVED", "BLOCK_OVERRIDDEN"]);
    const meta = (vi.mocked(logAudit).mock.calls[0]![0] as { meta: Record<string, unknown> }).meta;
    expect(meta).toMatchObject({ phase: "source-started", moves: [{ sourcePlayerId: "p1", targetPlayerId: "p1-copy" }] });
  });

  test("F-A5: into a WAM with a group: the copy joins the group", async () => {
    vi.mocked(db.tournament.findUnique).mockImplementation((async (a: { where: { id: string } }) =>
      a.where.id === "src-t"
        ? { id: "src-t", eventId: "e1", name: "Open A", rrHostPlayerId: null }
        : { id: "dst-t", eventId: "e1", name: "WAM B", type: "WAM" }) as never);
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"], group: "A" });
    expect(res.status).toBe(200);
    const created = (tx.player.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(created).toMatchObject({ tournamentId: "dst-t", group: "A" });
  });

  test("lock order: the rounds of both (id order), the players of both (id order), the writes, then both Tournament rows", async () => {
    await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(calls[0]).toBe("lockRounds dst-t");
    expect(calls[1]).toBe("lockRounds src-t");
    expect(calls.slice(2, 4)).toEqual(["lockPlayers dst-t", "lockPlayers src-t"]);
    expect(calls.indexOf("player.create")).toBeGreaterThan(3);
    expect(calls.indexOf("lockTournament dst-t")).toBeGreaterThan(calls.indexOf("player.create"));
    expect(calls.indexOf("lockTournament src-t")).toBeGreaterThan(calls.indexOf("lockTournament dst-t"));
  });

  test("a team member with board games keeps the source roster place (history)", async () => {
    boardGames = [{ whitePlayerId: "p1", blackPlayerId: "x" }];
    await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(tx.teamMember.deleteMany).not.toHaveBeenCalled();
  });

  test("a game without a result in the source's open round: class ii, even when the start was accepted", async () => {
    vi.mocked(db.pairing.findMany).mockResolvedValue([
      { whitePlayerId: "p1", blackPlayerId: "x", round: { roundNumber: 3 } },
    ] as never);
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({
      code: "MOVE_OPEN_GAME",
      overridable: false,
      workarounds: [{ id: "openPairings" }],
    });
    // The legacy `error` is the reason with its parameters too (no ICU formatting error).
    expect(res.body.error).toBe("blocks.reason.MOVE_OPEN_GAME|Mover|3");
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("a round generated while the move waited for the Tournament row: the re-check refuses (rolled back)", async () => {
    openUnderLock = true;
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_OPEN_GAME" });
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("moving back: the withdrawn row the target holds for this person is reactivated, no third row", async () => {
    candidates = [{ id: "a-old", active: false, userId: "u-9", fideId: null, nationalId: null }];
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(tx.player.create).not.toHaveBeenCalled();
    expect(tx.player.update).toHaveBeenCalledWith({
      where: { id: "a-old" },
      data: { active: true, withdrawnAt: null, withdrawnReason: null },
    });
    expect(res.body).toMatchObject({ moves: [{ targetPlayerId: "a-old", mode: "reactivated" }] });
  });

  test("moving back: the recorded move link wins over a userId match", async () => {
    candidates = [
      { id: "a-old", active: false, userId: "u-9", fideId: null, nationalId: null },
      { id: "a-linked", active: false, userId: null, fideId: null, nationalId: null },
    ];
    vi.mocked(db.tournamentAuditEvent.findMany).mockResolvedValue([
      { payload: { meta: { fromTournamentId: "dst-t", moves: [{ sourcePlayerId: "a-linked", targetPlayerId: "p1" }] } } },
    ] as never);
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"] });
    expect(res.body).toMatchObject({ moves: [{ targetPlayerId: "a-linked", mode: "reactivated" }] });
  });

  test("missed rounds for a target that has not started: 400", async () => {
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("missedRoundsNotApplicable");
  });
});

describe("the target started", () => {
  test("only the target: MOVE_DEST_STARTED; accepted → re-pointed as a late entrant (snapshot now, byes)", async () => {
    started = { "src-t": 0, "dst-t": 2 };
    const refused = await move();
    expect(refused.body.block).toMatchObject({ code: "MOVE_DEST_STARTED" });

    const res = await move({
      acknowledge: ["MOVE_DEST_STARTED"],
      missedRounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "HALF_POINT_BYE" },
      ],
    });
    expect(res.status).toBe(200);
    expect(tx.player.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: expect.objectContaining({ tournamentId: "dst-t", ratingNationalAtStart: 1900, ratingInternationalAtStart: 2000 }),
    });
    expect(insertLateEntryByes).toHaveBeenCalledWith(tx, {
      tournamentId: "dst-t",
      playerId: "p1",
      missedRounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "HALF_POINT_BYE" },
      ],
    });
    expect(createAutoBackup).toHaveBeenCalledTimes(2);
    expect(res.body).toMatchObject({ phase: "target-started", moves: [{ mode: "repointed", targetPlayerId: "p1" }] });
  });

  test("both started: one acceptance; a new row in the target with the byes", async () => {
    started = { "src-t": 3, "dst-t": 2 };
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: [{ roundNumber: 2, result: "BYE" }] });
    expect(res.status).toBe(200);
    expect(insertLateEntryByes).toHaveBeenCalledWith(tx, {
      tournamentId: "dst-t",
      playerId: "p1-copy",
      missedRounds: [{ roundNumber: 2, result: "BYE" }],
    });
    const created = (tx.player.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(created).toMatchObject({ ratingNationalAtStart: 1900 });
    expect(res.body).toMatchObject({ phase: "both-started" });
  });

  test("both started, moving back with missed rounds: applied to the reactivated row, only where it has nothing", async () => {
    started = { "src-t": 3, "dst-t": 2 };
    candidates = [{ id: "a-old", active: false, userId: null, fideId: "F1", nationalId: null }];
    await move({ acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: [{ roundNumber: 2, result: "HALF_POINT_BYE" }] });
    expect(applyMissedRounds).toHaveBeenCalledWith(tx, {
      tournamentId: "dst-t",
      playerId: "a-old",
      changes: [{ roundNumber: 2, result: "HALF_POINT_BYE" }],
      onlyEmptyRounds: true,
    });
  });

  test("both started, moving back with what the dialog sends (every completed round): the rounds with games are no refusal", async () => {
    started = { "src-t": 3, "dst-t": 2 };
    candidates = [{ id: "a-old", active: false, userId: null, fideId: "F1", nationalId: null }];
    // The reactivated row played rounds 1 and 2 of the target before it moved out.
    vi.mocked(db.pairing.findMany).mockImplementation((async (a: { where: { round?: { tournamentId?: string; status?: unknown } } }) =>
      a.where.round?.tournamentId === "dst-t" && !a.where.round.status
        ? [{ round: { roundNumber: 1 } }, { round: { roundNumber: 2 } }]
        : []) as never);
    const missedRounds = [
      { roundNumber: 1, result: "ZERO_POINT_BYE" },
      { roundNumber: 2, result: "ZERO_POINT_BYE" },
    ];
    const res = await move({ acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds });
    expect(res.status).toBe(200);
    expect(applyMissedRounds).toHaveBeenCalledWith(tx, {
      tournamentId: "dst-t",
      playerId: "a-old",
      changes: missedRounds,
      onlyEmptyRounds: true,
    });
    expect(res.body).toMatchObject({ moves: [{ targetPlayerId: "a-old", mode: "reactivated" }] });
  });

  test("moving back, not yet accepted: the block says the player returns with their earlier games", async () => {
    started = { "src-t": 3, "dst-t": 2 };
    candidates = [{ id: "a-old", active: false, userId: null, fideId: "F1", nationalId: null }];
    const res = await move({ missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_SOURCE_STARTED" });
    expect(res.body.block!.consequence).toMatch(/^blocks\.consequence\.MOVE_SOURCE_STARTED\[tournamentApi\.playerMovedBack\|Mover\|/);
    expect(res.body.reactivations).toEqual([{ sourcePlayerId: "p1", targetPlayerId: "a-old", name: "Mover" }]);
  });

  test("a move that reactivates nobody: no return text in the consequence", async () => {
    started = { "src-t": 3, "dst-t": 2 };
    const res = await move();
    expect(res.status).toBe(409);
    expect(res.body.block!.consequence).toBe("blocks.consequence.MOVE_SOURCE_STARTED");
    expect(res.body.reactivations).toEqual([]);
  });

  test("a round robin target: moved, the not-paired notice in the answer", async () => {
    started = { "src-t": 0, "dst-t": 1 };
    vi.mocked(loadLateEntryContext).mockResolvedValue({
      system: "ROUND_ROBIN",
      situation: lateEntrySituation({ entity: "player", system: "ROUND_ROBIN", rounds: ROUNDS }),
      rounds: ROUNDS,
      koFirstRoundPaired: false,
      fideMode: "NONE",
      pointsForBye: 1,
      pointsForRequestedBye: 0.5,
      boardCount: 1,
    });
    const res = await move({ acknowledge: ["MOVE_DEST_STARTED"] });
    expect(res.status).toBe(200);
    expect(res.body.notice).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED" });
  });

  test("only the target started, moving back: the target's withdrawn row is reactivated, the source row deleted — one row of the person", async () => {
    started = { "src-t": 0, "dst-t": 2 };
    candidates = [{ id: "b-old", active: false, userId: "u-9", fideId: null, nationalId: null }];
    const refused = await move({ missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] });
    expect(refused.body.block).toMatchObject({ code: "MOVE_DEST_STARTED" });
    expect(refused.body.reactivations).toEqual([{ sourcePlayerId: "p1", targetPlayerId: "b-old", name: "Mover" }]);
    expect(refused.body.block!.consequence).toMatch(/\[tournamentApi\.playerMovedBack\|Mover\|/);

    const missedRounds = [
      { roundNumber: 1, result: "ZERO_POINT_BYE" },
      { roundNumber: 2, result: "ZERO_POINT_BYE" },
    ];
    const res = await move({ acknowledge: ["MOVE_DEST_STARTED"], missedRounds });
    expect(res.status).toBe(200);
    // The target's row comes back; the source row is not re-pointed but deleted.
    expect(tx.player.update).toHaveBeenCalledWith({
      where: { id: "b-old" },
      data: { active: true, withdrawnAt: null, withdrawnReason: null },
    });
    expect(tx.player.update).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p1" } }));
    expect(tx.player.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
    // Its registration follows the person to the reactivated row (that has none).
    expect(tx.registration.updateMany).toHaveBeenCalledWith({
      where: { playerId: "p1" },
      data: { tournamentId: "dst-t", playerId: "b-old" },
    });
    expect(insertLateEntryByes).not.toHaveBeenCalled();
    expect(applyMissedRounds).toHaveBeenCalledWith(tx, {
      tournamentId: "dst-t",
      playerId: "b-old",
      changes: missedRounds,
      onlyEmptyRounds: true,
    });
    expect(res.body).toMatchObject({
      phase: "target-started",
      moves: [{ sourcePlayerId: "p1", targetPlayerId: "b-old", mode: "reactivated" }],
    });
    expect(auditTypes()).toEqual(["PLAYER_MOVED", "PLAYER_MOVED", "BLOCK_OVERRIDDEN"]);
    const meta = (vi.mocked(logAudit).mock.calls[0]![0] as { meta: Record<string, unknown> }).meta;
    expect(meta).toMatchObject({ moves: [{ sourcePlayerId: "p1", targetPlayerId: "b-old", mode: "reactivated", sourceRowDeleted: true }] });
    // Lock order: rounds of both, the writes, then both Tournament rows.
    expect(calls.indexOf("lockTournament dst-t")).toBeGreaterThan(calls.indexOf("player.delete p1"));
  });

  test("moving back by re-point: the reactivated row's registration stays when it has one", async () => {
    started = { "src-t": 0, "dst-t": 2 };
    candidates = [{ id: "b-old", active: false, userId: "u-9", fideId: null, nationalId: null }];
    targetRegistrations = 1;
    await move({ acknowledge: ["MOVE_DEST_STARTED"] });
    expect(tx.registration.updateMany).not.toHaveBeenCalled();
    // The deleted source row's own registration goes with it: left behind it
    // would stay in the source's list without a player (the relation sets
    // playerId to null), an approved entry for someone who plays elsewhere.
    expect(tx.registration.deleteMany).toHaveBeenCalledWith({ where: { playerId: "p1" } });
    expect(vi.mocked(tx.registration.deleteMany).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(tx.player.delete).mock.invocationCallOrder[0],
    );
    expect(tx.player.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
  });

  test("a round of the source paired while the re-point waited for the Tournament rows: re-checked, refused (rolled back)", async () => {
    started = { "src-t": 0, "dst-t": 2 };
    startedAfterRowLock = { "src-t": 1, "dst-t": 2 };
    const res = await move({ acknowledge: ["MOVE_DEST_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_SOURCE_STARTED" });
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the source started while the move waited for the lock: asks for that acceptance (rolled back)", async () => {
    started = { "src-t": 0, "dst-t": 2 };
    startedUnderLock = { "src-t": 1, "dst-t": 2 };
    const res = await move({ acknowledge: ["MOVE_DEST_STARTED"] });
    expect(res.status).toBe(409);
    expect(res.body.block).toMatchObject({ code: "MOVE_SOURCE_STARTED" });
    expect(logAudit).not.toHaveBeenCalled();
  });
});

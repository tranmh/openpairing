/// <reference types="vitest/globals" />
/**
 * The configuration routes an arbiter's settings pages call — prizes,
 * tiebreaks, schedule, forbidden pairs — and the tournament's own status /
 * delete actions, through the REAL guards (`requireTournamentAccess`,
 * `requireConfigPermission`, `requireOwnerPermission`). Database, session
 * and lock helpers are mocked.
 *
 * Expected values come from the rules: docs/plans/multi-arbiter-permissions.md
 * (config = OWNER / FULL; delete = OWNER only), the unique keys of the
 * replaced rows (prisma/schema.prisma), FIDE mode (forbidden pairs are a
 * pairing constraint outside C.04: adding one is blocked while ACTIVE,
 * removing one never is) and the explained error shapes of src/app/api/CLAUDE.md.
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => { throw new Error("no request scope"); }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ type: "user", id: "x" })) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "b1") }));
vi.mock("@/lib/images/service", () => ({ deleteAllTournamentImages: vi.fn(async () => undefined) }));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));
vi.mock("@/lib/fide-mode", async (orig) => ({
  ...(await orig<typeof import("@/lib/fide-mode")>()),
  revokeFideMode: vi.fn(async () => ({})),
}));
vi.mock("@/lib/rounds/tournament-wide", async (orig) => ({
  ...(await orig<typeof import("@/lib/rounds/tournament-wide")>()),
  lockTournamentWide: vi.fn(async () => ({ roundsChanged: false })),
}));

const USERS: Record<string, string> = { owner: "ARBITER", full: "ARBITER", ops: "ARBITER", foreign: "ARBITER", admin: "ADMIN" };
const COLLABORATORS: Record<string, "FULL" | "OPERATIONS"> = { full: "FULL", ops: "OPERATIONS" };

const tx = {
  $queryRaw: vi.fn(),
  prizeConfig: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  tiebreakConfig: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  roundSchedule: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn(), upsert: vi.fn() },
  forbiddenPair: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  round: { deleteMany: vi.fn() },
  tournament: { deleteMany: vi.fn() },
};

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn(), update: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    prizeConfig: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    roundSchedule: { findMany: vi.fn() },
    forbiddenPair: { findMany: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { revokeFideMode } from "@/lib/fide-mode";
import { deleteAllTournamentImages } from "@/lib/images/service";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";

type Res = { status: number; body: Record<string, unknown> };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

let tournament: Record<string, unknown>;
let tournamentPlayers: string[];

function as(who: string | null) {
  vi.mocked(auth).mockResolvedValue((who ? { user: { id: who } } : null) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  as("owner");
  tournament = { id: "t1", createdById: "owner", rounds: 7, fideMode: "NONE", publicSlug: "open-2026", status: "IN_PROGRESS" };
  tournamentPlayers = ["p1", "p2", "p3", "p4"];
  vi.mocked(db.user.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    USERS[where.id] ? { id: where.id, role: USERS[where.id], email: "x@x", name: where.id } : null) as never);
  vi.mocked(db.tournament.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    where.id === "t1" ? { ...tournament } : null) as never);
  vi.mocked(db.tournamentCollaborator.findUnique).mockImplementation((async ({
    where,
  }: {
    where: { tournamentId_userId: { userId: string } };
  }) => (COLLABORATORS[where.tournamentId_userId.userId] ? { permission: COLLABORATORS[where.tournamentId_userId.userId] } : null)) as never);
  for (const m of [db.prizeConfig, db.tiebreakConfig, db.roundSchedule, db.forbiddenPair]) vi.mocked(m.findMany).mockResolvedValue([] as never);
  for (const m of [tx.prizeConfig, tx.tiebreakConfig, tx.roundSchedule, tx.forbiddenPair]) m.findMany.mockResolvedValue([]);
  tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) =>
    strings.join("?").includes('FROM "Player"') ? tournamentPlayers.map((id) => ({ id })) : []);
  tx.tournament.deleteMany.mockResolvedValue({ count: 1 });
  vi.mocked(db.round.count).mockResolvedValue(0 as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: unknown) =>
    typeof cb === "function" ? (cb as (t: unknown) => unknown)(tx) : cb) as never);
});

const load = {
  prizes: async () => (await import("../prizes/route")).PUT as Handler,
  tiebreaks: async () => (await import("../tiebreaks/route")).PUT as Handler,
  schedule: async () => (await import("../schedule/route")).PUT as Handler,
  forbidden: async () => (await import("../forbidden-pairs/route")).PUT as Handler,
  tournament: async () => (await import("../route")) as unknown as { PUT: Handler; DELETE: Handler },
};

beforeAll(async () => {
  await Promise.all(Object.values(load).map((l) => l()));
}, 120_000);

function req(json: unknown, url = "http://localhost/api/tournaments/t1"): Request {
  return { url, json: () => Promise.resolve(json) } as unknown as Request;
}
const params = { params: Promise.resolve({ id: "t1" }) };
async function put(which: "prizes" | "tiebreaks" | "schedule" | "forbidden", json: unknown): Promise<Res> {
  return (await (await load[which]())(req(json), params)) as Res;
}

describe("the config tier: OPERATIONS collaborators may not change settings", () => {
  test.each(["prizes", "tiebreaks", "schedule", "forbidden"] as const)("PUT %s as OPERATIONS → 403 requiresFullAccess, nothing replaced", async (which) => {
    as("ops");
    const res = await put(which, { prizes: [], tiebreaks: [], schedules: [], pairs: [] });
    expect(res).toEqual({ status: 403, body: { error: "apiError.requiresFullAccess" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test.each(["prizes", "tiebreaks", "schedule", "forbidden"] as const)("PUT %s as FULL collaborator → 200", async (which) => {
    as("full");
    const res = await put(which, { prizes: [], tiebreaks: [], schedules: [], pairs: [] });
    expect(res.status).toBe(200);
  });

  test.each(["prizes", "tiebreaks", "schedule", "forbidden"] as const)("PUT %s with a malformed body → 400 invalidJson", async (which) => {
    const handler = await load[which]();
    const res = (await handler({ url: "http://x", json: () => Promise.reject(new SyntaxError("x")) } as unknown as Request, params)) as Res;
    expect(res).toEqual({ status: 400, body: { error: "apiError.invalidJson" } });
  });
});

describe("PUT /prizes — one amount per place, places 1..100", () => {
  test.each([
    ["place 1", [{ place: 1, amount: 500 }]],
    ["place 100", [{ place: 100, amount: 1 }]],
    ["an amount of 0 (a trophy, no money)", [{ place: 3, amount: 0 }]],
    ["cents", [{ place: 2, amount: 12.5 }]],
    ["places out of order", [{ place: 3, amount: 50 }, { place: 1, amount: 200 }, { place: 2, amount: 100 }]],
  ])("%s is accepted and written as given", async (_l, prizes) => {
    const res = await put("prizes", { prizes });
    expect(res.status).toBe(200);
    expect(tx.prizeConfig.createMany).toHaveBeenCalledWith({
      data: prizes.map((p) => ({ tournamentId: "t1", place: p.place, amount: p.amount })),
    });
  });

  test.each([
    ["place 0", [{ place: 0, amount: 10 }]],
    ["place 101", [{ place: 101, amount: 10 }]],
    ["a fractional place", [{ place: 1.5, amount: 10 }]],
    ["a negative amount", [{ place: 1, amount: -0.01 }]],
    ["an amount as a string", [{ place: 1, amount: "100" }]],
    ["the same place twice", [{ place: 1, amount: 100 }, { place: 1, amount: 50 }]],
  ])("%s → 400 invalidInput with details, the old prizes kept", async (_l, prizes) => {
    const res = await put("prizes", { prizes });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.invalidInput");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("an empty list deletes every prize and creates none", async () => {
    const res = await put("prizes", { prizes: [] });
    expect(res.status).toBe(200);
    expect(tx.prizeConfig.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(tx.prizeConfig.createMany).not.toHaveBeenCalled();
  });

  test("a body without the prizes key → 400", async () => {
    expect((await put("prizes", {})).status).toBe(400);
  });

  test("the audit carries the old and the new prize table", async () => {
    tx.prizeConfig.findMany.mockResolvedValue([{ place: 1, amount: 100 }]);
    await put("prizes", { prizes: [{ place: 1, amount: 150 }] });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      type: "PRIZE_CONFIG_UPDATED",
      before: { prizes: [{ place: 1, amount: 100 }] },
      after: { prizes: [{ place: 1, amount: 150 }] },
    });
  });
});

describe("PUT /tiebreaks — the tiebreak order", () => {
  test("a valid order is stored by priority and the pages that show it are revalidated", async () => {
    const res = await put("tiebreaks", {
      tiebreaks: [
        { type: "BUCHHOLZ_CUT1", priority: 1 },
        { type: "BUCHHOLZ", priority: 2 },
        { type: "SONNEBORN_BERGER", priority: 3, parameters: null },
      ],
    });
    expect(res.status).toBe(200);
    expect(tx.tiebreakConfig.createMany.mock.calls[0][0].data.map((d: { tiebreakType: string }) => d.tiebreakType)).toEqual([
      "BUCHHOLZ_CUT1",
      "BUCHHOLZ",
      "SONNEBORN_BERGER",
    ]);
    expect(vi.mocked(revalidatePath).mock.calls.map(([p]) => p)).toEqual([
      "/tournaments/t1/edit",
      "/tournaments/t1/standings",
      "/public/tournaments/t1",
    ]);
  });

  test.each([
    ["an unknown tiebreak", [{ type: "COIN_TOSS", priority: 1 }]],
    ["priority 0", [{ type: "BUCHHOLZ", priority: 0 }]],
    ["a negative priority", [{ type: "BUCHHOLZ", priority: -1 }]],
    ["a fractional priority", [{ type: "BUCHHOLZ", priority: 1.5 }]],
    ["the same priority twice", [{ type: "BUCHHOLZ", priority: 1 }, { type: "SONNEBORN_BERGER", priority: 1 }]],
    ["a lower-case type", [{ type: "buchholz", priority: 1 }]],
  ])("%s → 400 validationFailed with details, nothing replaced", async (_l, tiebreaks) => {
    const res = await put("tiebreaks", { tiebreaks });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(res.body.details).toBeDefined();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("no tiebreaks at all is allowed (ranking by score only)", async () => {
    expect((await put("tiebreaks", { tiebreaks: [] })).status).toBe(200);
    expect(tx.tiebreakConfig.createMany).not.toHaveBeenCalled();
  });
});

describe("PUT /schedule — one date per round, never past the last round", () => {
  const at = "2026-05-01T09:30:00.000Z";
  test("rounds 1 and 7 of a 7-round tournament are accepted", async () => {
    const res = await put("schedule", { schedules: [{ roundNumber: 1, dateTime: at }, { roundNumber: 7, dateTime: at }] });
    expect(res.status).toBe(200);
    expect(tx.roundSchedule.upsert.mock.calls[1][0].create).toEqual({ tournamentId: "t1", roundNumber: 7, dateTime: new Date(at) });
  });

  test("round 8 of a 7-round tournament → 400 roundExceedsTournamentRounds, nothing replaced", async () => {
    const res = await put("schedule", { schedules: [{ roundNumber: 8, dateTime: at }] });
    expect(res).toEqual({ status: 400, body: { error: "tournamentApi.roundExceedsTournamentRounds" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("a single-round tournament accepts round 1 only", async () => {
    tournament.rounds = 1;
    expect((await put("schedule", { schedules: [{ roundNumber: 1, dateTime: at }] })).status).toBe(200);
    expect((await put("schedule", { schedules: [{ roundNumber: 2, dateTime: at }] })).status).toBe(400);
  });

  test.each([
    ["round 0", [{ roundNumber: 0, dateTime: at }]],
    ["the same round twice", [{ roundNumber: 2, dateTime: at }, { roundNumber: 2, dateTime: "2026-05-02T09:30:00.000Z" }]],
    ["a date without a time", [{ roundNumber: 1, dateTime: "2026-05-01" }]],
    ["a German date", [{ roundNumber: 1, dateTime: "01.05.2026 09:30" }]],
    ["an impossible date", [{ roundNumber: 1, dateTime: "2026-02-30T09:30:00.000Z" }]],
    ["a fractional round", [{ roundNumber: 1.5, dateTime: at }]],
  ])("%s → 400 validationFailed with details", async (_l, schedules) => {
    const res = await put("schedule", { schedules });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("clearing the schedule deletes every date", async () => {
    expect((await put("schedule", { schedules: [] })).status).toBe(200);
    expect(tx.roundSchedule.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1", roundNumber: { notIn: [] } } });
    expect(tx.roundSchedule.upsert).not.toHaveBeenCalled();
  });

  // Team leagues, Phase 3: a listed round keeps its row (a central round's
  // flag and venue, the calendar SEQUENCE of an unchanged date live on it).
  test("a listed round keeps its row: unchanged date untouched, a new date upserted, the others deleted", async () => {
    tx.roundSchedule.findMany.mockResolvedValueOnce([
      { roundNumber: 1, dateTime: new Date(at) },
      { roundNumber: 2, dateTime: new Date(at) },
      { roundNumber: 3, dateTime: new Date(at) },
    ]);
    const other = "2026-05-08T09:30:00.000Z";
    const res = await put("schedule", { schedules: [{ roundNumber: 1, dateTime: at }, { roundNumber: 2, dateTime: other }] });
    expect(res.status).toBe(200);
    expect(tx.roundSchedule.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1", roundNumber: { notIn: [1, 2] } } });
    expect(tx.roundSchedule.upsert).toHaveBeenCalledTimes(1);
    expect(tx.roundSchedule.upsert).toHaveBeenCalledWith({
      where: { tournamentId_roundNumber: { tournamentId: "t1", roundNumber: 2 } },
      create: { tournamentId: "t1", roundNumber: 2, dateTime: new Date(other) },
      update: { dateTime: new Date(other), pausedAt: null },
    });
  });
});

describe("PUT /forbidden-pairs — players who must not meet", () => {
  test("two pairs of this tournament's players are stored", async () => {
    const res = await put("forbidden", { pairs: [{ player1Id: "p1", player2Id: "p2" }, { player1Id: "p3", player2Id: "p4" }] });
    expect(res.status).toBe(200);
    expect(tx.forbiddenPair.createMany).toHaveBeenCalledWith({
      data: [
        { tournamentId: "t1", player1Id: "p1", player2Id: "p2" },
        { tournamentId: "t1", player1Id: "p3", player2Id: "p4" },
      ],
    });
  });

  // Regression: the Player foreign key alone accepted a player of another
  // tournament (a forbidden pair no pairing of this tournament could honour)
  // and answered an unknown id with a foreign-key failure (500, admin alert).
  test.each([
    ["a player of another tournament", { player1Id: "p1", player2Id: "player-of-t2" }],
    ["a player deleted in another tab", { player1Id: "deleted", player2Id: "p2" }],
    ["two strangers", { player1Id: "x", player2Id: "y" }],
  ])("%s → 400 playersNotInTournament, the old pairs kept", async (_l, pair) => {
    const res = await put("forbidden", { pairs: [{ player1Id: "p3", player2Id: "p4" }, pair] });
    expect(res).toEqual({ status: 400, body: { error: "tournamentApi.playersNotInTournament" } });
    expect(tx.forbiddenPair.deleteMany).not.toHaveBeenCalled();
    expect(tx.forbiddenPair.createMany).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the membership check reads the players it locked (one statement, under the lock)", async () => {
    await put("forbidden", { pairs: [{ player1Id: "p1", player2Id: "p2" }] });
    const lockCall = tx.$queryRaw.mock.invocationCallOrder[0];
    expect(lockCall).toBeLessThan(tx.forbiddenPair.deleteMany.mock.invocationCallOrder[0]);
  });

  test.each([
    ["a player against himself", [{ player1Id: "p1", player2Id: "p1" }]],
    ["the same pair twice", [{ player1Id: "p1", player2Id: "p2" }, { player1Id: "p1", player2Id: "p2" }]],
    ["the same pair reversed", [{ player1Id: "p1", player2Id: "p2" }, { player1Id: "p2", player2Id: "p1" }]],
    ["an empty id", [{ player1Id: "", player2Id: "p2" }]],
  ])("%s → 400 invalidInput with details", async (_l, pairs) => {
    const res = await put("forbidden", { pairs });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.invalidInput");
    expect(Array.isArray(res.body.details)).toBe(true);
  });

  test("removing every pair is audited as a removal", async () => {
    tx.forbiddenPair.findMany.mockResolvedValue([{ player1Id: "p1", player2Id: "p2" }]);
    await put("forbidden", { pairs: [] });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ type: "FORBIDDEN_PAIR_REMOVED" });
  });

  describe("in FIDE mode", () => {
    beforeEach(() => {
      tournament.fideMode = "ACTIVE";
      vi.mocked(db.forbiddenPair.findMany).mockResolvedValue([{ player1Id: "p1", player2Id: "p2" }] as never);
    });

    test("adding a pair → 409 FIDE_MODE_LOCKED, nothing written", async () => {
      const res = await put("forbidden", { pairs: [{ player1Id: "p1", player2Id: "p2" }, { player1Id: "p3", player2Id: "p4" }] });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("FIDE_MODE_LOCKED");
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    test("removing a pair only makes the pairing more conformant: allowed, FIDE mode kept", async () => {
      const res = await put("forbidden", { pairs: [] });
      expect(res.status).toBe(200);
      expect(revokeFideMode).not.toHaveBeenCalled();
    });

    test("re-saving the same pair with the players swapped adds nothing: allowed", async () => {
      const res = await put("forbidden", { pairs: [{ player1Id: "p2", player2Id: "p1" }] });
      expect(res.status).toBe(200);
      expect(revokeFideMode).not.toHaveBeenCalled();
    });

    test("breakGlass: true adds the pair and revokes FIDE mode in the same transaction, after the writes", async () => {
      const res = await put("forbidden", { pairs: [{ player1Id: "p3", player2Id: "p4" }], breakGlass: true });
      expect(res.status).toBe(200);
      expect(revokeFideMode).toHaveBeenCalledWith(tx, "t1", expect.anything(), "FORBIDDEN_PAIRS");
      expect(tx.forbiddenPair.createMany.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(revokeFideMode).mock.invocationCallOrder[0]);
    });

    test("breakGlass: 'true' (a string) is no confirmation → 409", async () => {
      expect((await put("forbidden", { pairs: [{ player1Id: "p3", player2Id: "p4" }], breakGlass: "true" })).status).toBe(409);
    });

    test("a break-glass with a stranger in the pair → 400 and FIDE mode NOT revoked", async () => {
      const res = await put("forbidden", { pairs: [{ player1Id: "p3", player2Id: "stranger" }], breakGlass: true });
      expect(res.status).toBe(400);
      expect(revokeFideMode).not.toHaveBeenCalled();
    });
  });
});

describe("PUT /tournaments/[id] { action: setStatus }", () => {
  async function setStatus(status: unknown): Promise<Res> {
    const { PUT } = await load.tournament();
    return (await PUT(req({ action: "setStatus", status }), params)) as Res;
  }

  test.each(["SETUP", "REGISTRATION", "completed", "", null, 1])("status %j is not a manual status → 400 validationFailed", async (status) => {
    expect(await setStatus(status)).toEqual({ status: 400, body: { error: "common.validationFailed" } });
    expect(db.tournament.update).not.toHaveBeenCalled();
  });

  test("finishing a tournament without a played round → 400 completeNeedsPlayedRound", async () => {
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    const res = await setStatus("COMPLETED");
    expect(res).toEqual({ status: 400, body: { error: "tournamentApi.completeNeedsPlayedRound", code: "completeNeedsPlayedRound" } });
    expect(db.tournament.update).not.toHaveBeenCalled();
  });

  test("finishing after a played round stamps completedAt and fires the completion hook", async () => {
    vi.mocked(db.round.count).mockResolvedValue(1 as never);
    const res = await setStatus("COMPLETED");
    expect(res).toEqual({ status: 200, body: { success: true, status: "COMPLETED" } });
    const data = vi.mocked(db.tournament.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(data.status).toBe("COMPLETED");
    expect(data.completedAt).toBeInstanceOf(Date);
    expect(fireTournamentCompleted).toHaveBeenCalledWith("t1");
  });

  test("reopening a finished tournament clears completedAt and fires nothing", async () => {
    tournament.status = "COMPLETED";
    const res = await setStatus("IN_PROGRESS");
    expect(res.status).toBe(200);
    expect(vi.mocked(db.tournament.update).mock.calls[0][0].data).toEqual({ status: "IN_PROGRESS", completedAt: null });
    expect(fireTournamentCompleted).not.toHaveBeenCalled();
  });

  test("setting the status it already has writes nothing and audits nothing", async () => {
    const res = await setStatus("IN_PROGRESS");
    expect(res).toEqual({ status: 200, body: { success: true, status: "IN_PROGRESS" } });
    expect(db.tournament.update).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("an OPERATIONS collaborator may not finish the tournament (a setting) → 403", async () => {
    as("ops");
    expect((await setStatus("COMPLETED")).status).toBe(403);
  });
});

describe("DELETE /tournaments/[id] — owner only, slug confirmed", () => {
  async function del(query: string): Promise<Res> {
    const { DELETE } = await load.tournament();
    return (await DELETE({ url: `http://localhost/api/tournaments/t1${query}`, json: () => Promise.reject(new Error("no body")) } as unknown as Request, params)) as Res;
  }

  test("the owner with the right slug deletes the tournament and sweeps its images", async () => {
    expect(await del("?confirmSlug=open-2026")).toEqual({ status: 200, body: { success: true } });
    expect(tx.round.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(tx.round.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(tx.tournament.deleteMany.mock.invocationCallOrder[0]);
    expect(deleteAllTournamentImages).toHaveBeenCalledWith("t1");
  });

  test("an ADMIN may delete a tournament it did not create", async () => {
    as("admin");
    expect((await del("?confirmSlug=open-2026")).status).toBe(200);
  });

  test.each([
    ["no confirmation", "", "tournamentApi.slugConfirmationRequired"],
    ["an empty confirmation", "?confirmSlug=", "tournamentApi.slugConfirmationRequired"],
    ["another slug", "?confirmSlug=open-2025", "tournamentApi.slugDoesNotMatch"],
    ["the slug in upper case", "?confirmSlug=OPEN-2026", "tournamentApi.slugDoesNotMatch"],
    ["the slug with a trailing space", "?confirmSlug=open-2026%20", "tournamentApi.slugDoesNotMatch"],
  ])("%s → 400, nothing deleted", async (_l, query, error) => {
    expect(await del(query)).toEqual({ status: 400, body: { error } });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(deleteAllTournamentImages).not.toHaveBeenCalled();
  });

  test.each(["full", "ops"])("a %s collaborator may never delete → 403 requiresOwner", async (who) => {
    as(who);
    expect(await del("?confirmSlug=open-2026")).toEqual({ status: 403, body: { error: "apiError.requiresOwner" } });
  });

  test("a foreign arbiter → 403 forbidden", async () => {
    as("foreign");
    expect(await del("?confirmSlug=open-2026")).toEqual({ status: 403, body: { error: "apiError.forbidden" } });
  });

  test("a concurrent delete that won → 404, the images left to the winner", async () => {
    tx.tournament.deleteMany.mockResolvedValue({ count: 0 });
    expect(await del("?confirmSlug=open-2026")).toEqual({ status: 404, body: { error: "common.notFound" } });
    expect(deleteAllTournamentImages).not.toHaveBeenCalled();
  });
});

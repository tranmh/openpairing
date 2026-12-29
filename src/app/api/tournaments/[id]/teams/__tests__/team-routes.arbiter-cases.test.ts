/// <reference types="vitest/globals" />
/**
 * The team routes from the arbiter's chair, through the REAL guards
 * (`requireTournamentAccess`, `requireConfigPermission`, the real
 * `resolveApiSession`); the session source, the token verifier, the
 * database and the lock / late-entry writers are mocked.
 *
 * Permission classes (docs/plans/multi-arbiter-permissions.md): teams —
 * add, edit, remove, sort, members — are OPERATIONS work: an OPERATIONS
 * collaborator passes. Changing the sort criterion is a setting (FULL).
 * A foreign arbiter reads (read tier) but never writes: 403.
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
let currentHeaders: Headers | null = null;
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => {
    if (!currentHeaders) throw new Error("outside a request scope");
    return currentHeaders;
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/api-token/verify", () => ({ verifyApiToken: vi.fn(), touchApiToken: vi.fn() }));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ type: "user", id: "x" })) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "b1") }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn(async () => null) }));
vi.mock("@/lib/late-entry/reinstated", () => ({ loadReinstatedTeamNotice: vi.fn(async () => null), loadReinstatedNotice: vi.fn(async () => null) }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  lockMissedRounds: vi.fn(async () => undefined),
  applyTeamMissedRounds: vi.fn(async () => []),
  applyMissedRounds: vi.fn(async () => []),
}));
vi.mock("@/lib/starting-rank", () => ({
  nextTeamStartingRank: vi.fn(async () => 5),
  nextStartingRank: vi.fn(async () => 5),
}));
vi.mock("@/lib/rounds/team-deletion", () => ({ lockForTeamDeletion: vi.fn() }));
vi.mock("@/lib/rounds/lock", async (orig) => ({
  ...(await orig<typeof import("@/lib/rounds/lock")>()),
  lockTournamentTeams: vi.fn(async () => ["ta", "tb", "tc"]),
}));

const USERS: Record<string, string> = {
  owner: "ARBITER",
  full: "ARBITER",
  ops: "ARBITER",
  foreign: "ARBITER",
  admin: "ADMIN",
  superadmin: "SUPER_ADMIN",
  player: "PLAYER",
  viewer: "VIEWER",
};
const COLLABORATORS: Record<string, "FULL" | "OPERATIONS"> = { full: "FULL", ops: "OPERATIONS" };

const tx = {
  team: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
  teamPairing: { findMany: vi.fn(), deleteMany: vi.fn() },
  teamMember: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  round: { findFirst: vi.fn() },
  // findUnique: the league WTO port's § 8 (2) gate (type, strike threshold) of an active change.
  tournament: { update: vi.fn(), findUnique: vi.fn() },
  // The Tournament-row lock a reinstatement takes last (FINDING-13, team twin).
  $queryRaw: vi.fn(async () => [{ type: "SWISS_TEAM" }]),
};

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    team: { findUnique: vi.fn(), findMany: vi.fn() },
    teamMember: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    player: { findUnique: vi.fn(), findMany: vi.fn() },
    pairing: { findMany: vi.fn() },
    round: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { verifyApiToken } from "@/lib/api-token/verify";
import { lockForTeamDeletion } from "@/lib/rounds/team-deletion";

type Res = { status: number; body: Record<string, unknown> };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

let sessionUser: string | null = null;
let tournamentType = "SWISS_TEAM";
let sortingDisplay = "NATIONAL_RATING";

function as(who: string | null) {
  sessionUser = who;
  currentHeaders = null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  as(null);
  tournamentType = "SWISS_TEAM";
  sortingDisplay = "NATIONAL_RATING";
  vi.mocked(auth).mockImplementation((async () => (sessionUser ? { user: { id: sessionUser } } : null)) as never);
  vi.mocked(db.user.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    USERS[where.id] ? { id: where.id, role: USERS[where.id], email: "x@x", name: where.id } : null) as never);
  vi.mocked(db.tournament.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    where.id === "t1"
      ? { id: "t1", createdById: "owner", type: tournamentType, boardCount: 4, pointsForBye: 1, sortingDisplay }
      : null) as never);
  vi.mocked(db.tournamentCollaborator.findUnique).mockImplementation((async ({
    where,
  }: {
    where: { tournamentId_userId: { tournamentId: string; userId: string } };
  }) => {
    const { tournamentId, userId } = where.tournamentId_userId;
    return tournamentId === "t1" && COLLABORATORS[userId] ? { permission: COLLABORATORS[userId] } : null;
  }) as never);
  vi.mocked(db.team.findUnique).mockImplementation((async ({ where }: { where: { id: string; tournamentId?: string } }) =>
    where.id === "tm1" && (where.tournamentId ?? "t1") === "t1"
      ? { id: "tm1", name: "SK Ost", members: [] }
      : null) as never);
  vi.mocked(db.team.findMany).mockResolvedValue([] as never);
  vi.mocked(db.teamMember.findMany).mockResolvedValue([] as never);
  vi.mocked(db.round.findFirst).mockResolvedValue(null as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: unknown) =>
    typeof cb === "function" ? (cb as (t: unknown) => unknown)(tx) : cb) as never);
  tx.team.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "new", ...data }));
  tx.team.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "tm1", name: "SK Ost", active: true, ...data }));
  tx.team.findUnique.mockResolvedValue({ name: "SK Ost", shortName: null, startingRank: 1, active: true });
  tx.teamPairing.findMany.mockResolvedValue([]);
  tx.teamMember.findMany.mockResolvedValue([]);
  tx.round.findFirst.mockResolvedValue(null);
  vi.mocked(lockForTeamDeletion).mockResolvedValue({ teamId: "tm1", roundsChanged: false } as never);
});

function rejectingBody(): Request {
  return {
    url: "http://localhost/api/tournaments/t1/teams",
    json: () => Promise.reject(new Error("the body is never read before the guard")),
  } as unknown as Request;
}
function body(json: unknown, url = "http://localhost/api/tournaments/t1/teams"): Request {
  return { url, json: () => Promise.resolve(json) } as unknown as Request;
}
function malformed(): Request {
  return { url: "http://localhost/x", json: () => Promise.reject(new SyntaxError("Unexpected token")) } as unknown as Request;
}

const MUTATIONS: Array<{ name: string; load: () => Promise<Handler>; params: Record<string, string>; method: string; path: string }> = [
  { name: "POST /teams", load: async () => (await import("../route")).POST as Handler, params: {}, method: "POST", path: "/teams" },
  { name: "PATCH /teams/[teamId]", load: async () => (await import("../[teamId]/route")).PATCH as Handler, params: { teamId: "tm1" }, method: "PATCH", path: "/teams/tm1" },
  { name: "DELETE /teams/[teamId]", load: async () => (await import("../[teamId]/route")).DELETE as Handler, params: { teamId: "tm1" }, method: "DELETE", path: "/teams/tm1" },
  { name: "PUT /teams/[teamId]/members", load: async () => (await import("../[teamId]/members/route")).PUT as Handler, params: { teamId: "tm1" }, method: "PUT", path: "/teams/tm1/members" },
  { name: "POST /teams/sort", load: async () => (await import("../sort/route")).POST as Handler, params: {}, method: "POST", path: "/teams/sort" },
  { name: "PUT /teams/[teamId]/missed-rounds", load: async () => (await import("../[teamId]/missed-rounds/route")).PUT as Handler, params: { teamId: "tm1" }, method: "PUT", path: "/teams/tm1/missed-rounds" },
  { name: "PUT /players/[playerId]/missed-rounds", load: async () => (await import("../../players/[playerId]/missed-rounds/route")).PUT as Handler, params: { playerId: "p1" }, method: "PUT", path: "/players/p1/missed-rounds" },
];

beforeAll(async () => {
  await Promise.all(MUTATIONS.map((m) => m.load()));
}, 120_000);

async function call(m: (typeof MUTATIONS)[number], req: Request = rejectingBody(), id = "t1"): Promise<Res> {
  return (await (await m.load())(req, { params: Promise.resolve({ id, ...m.params }) })) as Res;
}

describe.each(MUTATIONS)("$name — who may write", (m) => {
  test("no session → 401, nothing written", async () => {
    const res = await call(m);
    expect(res).toEqual({ status: 401, body: { error: "apiError.unauthorized" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("a deleted user's session → 401 sessionInvalid", async () => {
    as("gone");
    expect((await call(m)).status).toBe(401);
  });

  test.each(["player", "viewer"])("%s → 403 forbidden", async (who) => {
    as(who);
    expect(await call(m)).toEqual({ status: 403, body: { error: "apiError.forbidden" } });
  });

  test("a foreign arbiter (read tier only) → 403 forbidden, never a write", async () => {
    as("foreign");
    expect(await call(m)).toEqual({ status: 403, body: { error: "apiError.forbidden" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("a foreign arbiter whose stale session claims ADMIN → still 403 (the DB role decides)", async () => {
    as("foreign");
    vi.mocked(auth).mockResolvedValue({ user: { id: "foreign", role: "ADMIN" } } as never);
    expect((await call(m)).status).toBe(403);
  });

  test("an unknown tournament → 404 notFound", async () => {
    as("owner");
    expect(await call(m, rejectingBody(), "nope")).toEqual({ status: 404, body: { error: "apiError.notFound" } });
  });

  test("a READ-scope token of the owner may not write (403 apiTokenReadOnly)", async () => {
    currentHeaders = new Headers({
      authorization: "Bearer opk_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "x-openpairing-method": m.method,
      "x-openpairing-path": `/api/tournaments/t1${m.path}`,
    });
    vi.mocked(verifyApiToken).mockResolvedValue({
      token: { id: "tok", scope: "READ", allowDestructive: false, expiresAt: null },
      user: { id: "owner", email: "o@x", name: "o", role: "ARBITER" },
    } as never);
    expect(await call(m)).toEqual({ status: 403, body: { error: "apiError.apiTokenReadOnly" } });
  });

  test.each(["ops", "full", "admin", "superadmin"])("%s passes the guard (the route's own next answer)", async (who) => {
    as(who);
    vi.mocked(db.player.findUnique).mockResolvedValue({ id: "p1", name: "A" } as never);
    const res = await call(m, malformed());
    if (m.method === "DELETE") {
      // No body: the team is deleted.
      expect(res).toEqual({ status: 200, body: { success: true } });
    } else if (m.name === "POST /teams/sort") {
      // An optional body: a malformed one reads as {}, and {} has no mode.
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("common.validationFailed");
    } else {
      expect(res).toEqual({ status: 400, body: { error: "apiError.invalidJson" } });
    }
  });
});

describe("POST /teams — the tournament must be a team system", () => {
  const post = () => MUTATIONS[0];
  test.each(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"])("a %s tournament has no teams → 400 notTeamType", async (type) => {
    as("owner");
    tournamentType = type;
    expect(await call(post(), body({ name: "SK Ost" }))).toEqual({ status: 400, body: { error: "tournamentApi.notTeamType" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("a %s tournament takes a new team (201, starting rank from the counter)", async (type) => {
    as("ops");
    tournamentType = type;
    const res = await call(post(), body({ name: "SK Ost", shortName: "SKO" }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "SK Ost", shortName: "SKO", startingRank: 5, tournamentId: "t1" });
    expect(res.body).not.toHaveProperty("missedRounds");
  });

  test.each([
    ["an empty name", { name: "" }],
    ["a blank name", { name: "   " }],
    ["a name of 201 characters", { name: "x".repeat(201) }],
    ["a short name of 51 characters", { name: "SK", shortName: "y".repeat(51) }],
    ["no name at all", {}],
    ["a numeric name", { name: 42 }],
  ])("%s → 400 validationFailed with details", async (_label, json) => {
    as("owner");
    const res = await call(post(), body(json));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("a name of exactly 200 characters and umlauts is accepted", async () => {
    as("owner");
    const name = "Schachfreunde Großenhain-Ückermünde ".padEnd(200, "ä");
    const res = await call(post(), body({ name }));
    expect(res.status).toBe(201);
    expect(res.body.name).toBe(name);
  });

  test("a client cannot set the starting rank or the tournament id of a new team", async () => {
    as("owner");
    const res = await call(post(), body({ name: "SK", startingRank: 1, tournamentId: "other" }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ startingRank: 5, tournamentId: "t1" });
  });
});

describe("PATCH /teams/[teamId]", () => {
  const patch = () => MUTATIONS[1];
  test("withdrawing a team is audited as a withdrawal", async () => {
    as("ops");
    const res = await call(patch(), body({ active: false }));
    expect(res.status).toBe(200);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ type: "TEAM_UPDATED", meta: { withdrawn: true } });
  });

  test("reinstating a withdrawn team is audited as a reinstatement", async () => {
    as("owner");
    tx.team.findUnique.mockResolvedValue({ name: "SK Ost", shortName: null, startingRank: 1, active: false });
    const res = await call(patch(), body({ active: true }));
    expect(res.status).toBe(200);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ meta: { reinstated: true } });
  });

  test("a rename keeps the active flag out of the audit meta", async () => {
    as("owner");
    await call(patch(), body({ name: "SK West" }));
    expect(vi.mocked(logAudit).mock.calls[0][0]).not.toHaveProperty("meta");
  });

  test("a team of another tournament (record not found) → 404 teamNotFound, not 500", async () => {
    as("owner");
    tx.team.findUnique.mockResolvedValue(null);
    tx.team.update.mockRejectedValue(Object.assign(new Error("not found"), { code: "P2025" }));
    const res = await call(patch(), body({ name: "X" }));
    expect(res).toEqual({ status: 404, body: { error: "tournamentApi.teamNotFound" } });
  });

  test("a blank name → 400 without details (this route never exposed them)", async () => {
    as("owner");
    const res = await call(patch(), body({ name: "  " }));
    expect(res).toEqual({ status: 400, body: { error: "common.validationFailed" } });
  });

  test("active must be a boolean, not the string 'false'", async () => {
    as("owner");
    expect((await call(patch(), body({ active: "false" }))).status).toBe(400);
  });
});

describe("DELETE /teams/[teamId]", () => {
  const del = () => MUTATIONS[2];
  test("a team that never played is deleted, its bye rows first", async () => {
    as("ops");
    const res = await call(del(), body(null));
    expect(res).toEqual({ status: 200, body: { success: true } });
    expect(tx.teamPairing.deleteMany).toHaveBeenCalledWith({ where: { homeTeamId: "tm1", awayTeamId: null } });
    expect(tx.teamPairing.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(tx.team.delete.mock.invocationCallOrder[0]);
  });

  test("a team with a played match → 409 DELETE_TEAM_WITH_GAMES naming the rounds, nothing deleted", async () => {
    as("owner");
    tx.teamPairing.findMany.mockResolvedValue([{ round: { roundNumber: 1 } }, { round: { roundNumber: 3 } }]);
    const res = await call(del(), body(null));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "DELETE_TEAM_WITH_GAMES" });
    expect(tx.team.delete).not.toHaveBeenCalled();
    expect(tx.teamPairing.deleteMany).not.toHaveBeenCalled();
  });

  test("an unknown team → 404 teamNotFound", async () => {
    as("owner");
    vi.mocked(lockForTeamDeletion).mockResolvedValue({ teamId: null, roundsChanged: false } as never);
    expect(await call(del(), body(null))).toEqual({ status: 404, body: { error: "tournamentApi.teamNotFound" } });
  });

  test("a round created while the delete waited re-runs it before anything is deleted", async () => {
    as("owner");
    vi.mocked(lockForTeamDeletion)
      .mockResolvedValueOnce({ teamId: "tm1", roundsChanged: true } as never)
      .mockResolvedValueOnce({ teamId: "tm1", roundsChanged: false } as never);
    const res = await call(del(), body(null));
    expect(res.status).toBe(200);
    expect(lockForTeamDeletion).toHaveBeenCalledTimes(2);
    expect(tx.team.delete).toHaveBeenCalledTimes(1);
  });

  function token(allowDestructive: boolean) {
    currentHeaders = new Headers({
      authorization: "Bearer opk_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "x-openpairing-method": "DELETE",
      "x-openpairing-path": "/api/tournaments/t1/teams/tm1",
    });
    vi.mocked(verifyApiToken).mockResolvedValue({
      token: { id: "tok", scope: "READ_WRITE", allowDestructive, expiresAt: null },
      user: { id: "owner", email: "o@x", name: "o", role: "ARBITER" },
    } as never);
  }

  test("a READ_WRITE token without allowDestructive may not delete a team (403)", async () => {
    token(false);
    expect(await call(del(), body(null))).toEqual({ status: 403, body: { error: "apiError.apiTokenDestructiveRequired" } });
    expect(tx.team.delete).not.toHaveBeenCalled();
  });

  test("a destructive token of the owner deletes the team", async () => {
    token(true);
    expect((await call(del(), body(null))).status).toBe(200);
    expect(tx.team.delete).toHaveBeenCalled();
  });
});

describe("PUT /teams/[teamId]/members — the roster", () => {
  const put = () => MUTATIONS[3];
  const members = (...rows: Array<[string, number]>) => ({ members: rows.map(([playerId, boardNumber]) => ({ playerId, boardNumber })) });
  function inTournament(...ids: string[]) {
    vi.mocked(db.player.findMany).mockImplementation((async ({ where }: { where: { id: { in: string[] } } }) =>
      [...new Set(where.id.in)].filter((id) => ids.includes(id)).map((id) => ({ id }))) as never);
  }

  test("an unknown team → 404 before the body is read", async () => {
    as("owner");
    const res = await call(put(), rejectingBody());
    expect(res.status).toBe(400); // the rejecting body proves the team was found first
    vi.mocked(db.team.findUnique).mockResolvedValue(null as never);
    expect(await call(put(), rejectingBody())).toEqual({ status: 404, body: { error: "tournamentApi.teamNotFound" } });
  });

  test("boards 1..4 in any order replace the roster", async () => {
    as("ops");
    inTournament("a", "b", "c", "d");
    const res = await call(put(), body(members(["c", 3], ["a", 1], ["d", 4], ["b", 2])));
    expect(res.status).toBe(200);
    expect(tx.teamMember.deleteMany).toHaveBeenCalledWith({ where: { teamId: "tm1" } });
    expect(tx.teamMember.createMany.mock.calls[0][0].data).toHaveLength(4);
  });

  test("an empty roster clears the team (no createMany)", async () => {
    as("owner");
    const res = await call(put(), body({ members: [] }));
    expect(res.status).toBe(200);
    expect(tx.teamMember.deleteMany).toHaveBeenCalled();
    expect(tx.teamMember.createMany).not.toHaveBeenCalled();
  });

  test.each([
    ["a gap (1, 3)", [["a", 1], ["b", 3]]],
    ["no board 1 (2, 3)", [["a", 2], ["b", 3]]],
    ["a board twice (1, 1)", [["a", 1], ["b", 1]]],
  ] as Array<[string, Array<[string, number]>]>)("boards with %s → 400 boardsNotSequential", async (_l, rows) => {
    as("owner");
    inTournament("a", "b");
    expect(await call(put(), body(members(...rows)))).toEqual({ status: 400, body: { error: "tournamentApi.boardsNotSequential" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("board 0 is not a board → 400 with details", async () => {
    as("owner");
    const res = await call(put(), body(members(["a", 0])));
    expect(res.status).toBe(400);
    expect(res.body.details).toBeDefined();
  });

  test("a player of another tournament → 400 playersNotInTournament", async () => {
    as("owner");
    inTournament("a");
    expect(await call(put(), body(members(["a", 1], ["stranger", 2])))).toEqual({
      status: 400,
      body: { error: "tournamentApi.playersNotInTournament" },
    });
  });

  test("the same player on two boards is refused (400), never stored twice", async () => {
    as("owner");
    inTournament("a");
    const res = await call(put(), body(members(["a", 1], ["a", 2])));
    expect(res.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("the same player on two boards → 400 LINEUP_DUPLICATE_PLAYER, its own message (not 'not in this tournament')", async () => {
    as("owner");
    vi.mocked(db.player.findMany).mockResolvedValue([{ id: "a", name: "Anna" }, { id: "b", name: "Ben" }] as never);
    const res = await call(put(), body(members(["a", 1], ["b", 2], ["a", 3])));
    expect(res).toEqual({
      status: 400,
      body: { code: "LINEUP_DUPLICATE_PLAYER", error: "tournamentApi.lineupDuplicatePlayer" },
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("a duplicate is named before a stranger in the same lineup is (the more specific answer)", async () => {
    as("owner");
    inTournament("a");
    const res = await call(put(), body(members(["a", 1], ["a", 2], ["stranger", 3])));
    expect(res.body.code).toBe("LINEUP_DUPLICATE_PLAYER");
  });

  test("a player already on another team → 409 naming that team", async () => {
    as("owner");
    inTournament("a", "b");
    vi.mocked(db.teamMember.findMany).mockResolvedValue([{ team: { name: "SV Nord" } }] as never);
    const res = await call(put(), body(members(["a", 1], ["b", 2])));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("tournamentApi.playersAlreadyOnOtherTeams");
  });

  test("shrinking a roster is audited as a removal, growing it as an addition", async () => {
    as("owner");
    inTournament("a");
    tx.teamMember.findMany.mockResolvedValue([{ playerId: "a", boardNumber: 1 }, { playerId: "b", boardNumber: 2 }]);
    await call(put(), body(members(["a", 1])));
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ type: "TEAM_MEMBER_REMOVED" });
    vi.mocked(logAudit).mockClear();
    tx.teamMember.findMany.mockResolvedValue([]);
    await call(put(), body(members(["a", 1])));
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ type: "TEAM_MEMBER_ADDED" });
  });
});

describe("POST /teams/sort", () => {
  const sort = () => MUTATIONS[4];
  test.each(["RR_TEAM", "KNOCKOUT_TEAM"])("a started %s is bound to its schedule → 409 RESORT_SCHEDULE_BOUND", async (type) => {
    as("owner");
    tournamentType = type;
    vi.mocked(db.round.findFirst).mockResolvedValue({ id: "r1" } as never);
    const res = await call(sort(), body({ mode: "alphabetical" }));
    expect(res.status).toBe(409);
    // The block's own code, and the code the client knew before the explained blocks.
    expect(res.body).toMatchObject({ code: "REGENERATE_BLOCKED_SCHEDULE_BOUND", block: { code: "RESORT_SCHEDULE_BOUND" } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test.each(["RR_TEAM", "KNOCKOUT_TEAM", "SWISS_TEAM"])("%s before round 1 re-sorts", async (type) => {
    as("ops");
    tournamentType = type;
    vi.mocked(db.team.findMany).mockResolvedValue([
      { id: "tb", name: "B", members: [] },
      { id: "ta", name: "A", members: [] },
    ] as never);
    const res = await call(sort(), body({ mode: "alphabetical" }));
    expect(res).toEqual({ status: 200, body: { success: true } });
    expect(tx.team.update.mock.calls.map(([a]) => [a.where.id, a.data.startingRank])).toEqual([["ta", 1], ["tb", 2]]);
  });

  test("a Swiss team tournament may be re-sorted after round 1 (it pairs from the ranks each round)", async () => {
    as("owner");
    vi.mocked(db.round.findFirst).mockResolvedValue({ id: "r1" } as never);
    expect((await call(sort(), body({ mode: "alphabetical" }))).status).toBe(200);
  });

  test("a team deleted while the sort waited is skipped, not a 500", async () => {
    as("owner");
    vi.mocked(db.team.findMany).mockResolvedValue([
      { id: "ta", name: "A", members: [] },
      { id: "gone", name: "B", members: [] },
    ] as never);
    const res = await call(sort(), body({ mode: "alphabetical" }));
    expect(res.status).toBe(200);
    expect(tx.team.update.mock.calls.map(([a]) => a.where.id)).toEqual(["ta"]);
  });

  describe("manual order: every team exactly once (as the player seeding)", () => {
    const three = [
      { id: "ta", name: "A", members: [] },
      { id: "tb", name: "B", members: [] },
      { id: "tc", name: "C", members: [] },
    ];
    beforeEach(() => {
      vi.mocked(db.team.findMany).mockResolvedValue(three as never);
    });

    test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"])("%s: a complete order is stored as given", async (type) => {
      as("ops");
      tournamentType = type;
      const res = await call(sort(), body({ mode: "manual", order: ["tc", "ta", "tb"] }));
      expect(res).toEqual({ status: 200, body: { success: true } });
      expect(tx.team.update.mock.calls.map(([a]) => [a.where.id, a.data.startingRank])).toEqual([["tc", 1], ["ta", 2], ["tb", 3]]);
    });

    test.each([
      ["a team left out", ["tc", "ta"], "manualTeamOrderMissingTeams"],
      ["a team twice", ["tc", "ta", "tb", "ta"], "manualTeamOrderDuplicate"],
      ["an id that is no team of the tournament", ["tc", "ta", "tb", "zz"], "manualTeamOrderUnknownTeam"],
      ["an empty order", [], "manualTeamOrderMissingTeams"],
    ] as Array<[string, string[], string]>)("%s → 400, nothing written", async (_l, order, key) => {
      as("owner");
      const res = await call(sort(), body({ mode: "manual", order }));
      expect(res).toEqual({ status: 400, body: { code: "MANUAL_TEAM_ORDER_INVALID", error: `tournamentApi.${key}` } });
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    test("a team added while the sort waited for its lock → 400 under the lock, nothing written", async () => {
      as("owner");
      vi.mocked(db.team.findMany).mockResolvedValue(three.slice(0, 2) as never); // the lock sees ta, tb, tc
      const res = await call(sort(), body({ mode: "manual", order: ["tb", "ta"] }));
      expect(res).toEqual({ status: 400, body: { code: "MANUAL_TEAM_ORDER_INVALID", error: "tournamentApi.manualTeamOrderMissingTeams" } });
      expect(tx.team.update).not.toHaveBeenCalled();
    });

    test("a team deleted while the sort waited is dropped from the order, the rest stored", async () => {
      as("owner");
      vi.mocked(db.team.findMany).mockResolvedValue([...three, { id: "gone", name: "G", members: [] }] as never);
      const res = await call(sort(), body({ mode: "manual", order: ["gone", "tc", "ta", "tb"] }));
      expect(res.status).toBe(200);
      expect(tx.team.update.mock.calls.map(([a]) => [a.where.id, a.data.startingRank])).toEqual([["tc", 2], ["ta", 3], ["tb", 4]]);
    });

    test("the teams are read in starting-rank order (the previous order of anyone the sort keeps)", async () => {
      as("owner");
      await call(sort(), body({ mode: "manual", order: ["tc", "ta", "tb"] }));
      expect(vi.mocked(db.team.findMany).mock.calls[0][0]).toMatchObject({ orderBy: { startingRank: "asc" } });
    });
  });

  test("manual mode without an order → 400 manualSortRequiresOrder", async () => {
    as("owner");
    expect(await call(sort(), body({ mode: "manual" }))).toEqual({ status: 400, body: { error: "tournamentApi.manualSortRequiresOrder" } });
  });

  test("an unknown mode → 400 validationFailed", async () => {
    as("owner");
    const res = await call(sort(), body({ mode: "by_shoe_size" }));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
  });

  test("an OPERATIONS collaborator may not change the sort criterion (a setting) → 403 requiresFullAccess", async () => {
    as("ops");
    const res = await call(sort(), body({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res).toEqual({ status: 403, body: { error: "apiError.requiresFullAccess" } });
  });

  test("an OPERATIONS collaborator may sort by the current criterion (no change)", async () => {
    as("ops");
    const res = await call(sort(), body({ mode: "rating_avg", sortingDisplay: "NATIONAL_RATING" }));
    expect(res.status).toBe(200);
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  test("a criterion with a non-rating mode → 400", async () => {
    as("owner");
    expect((await call(sort(), body({ mode: "alphabetical", sortingDisplay: "INTERNATIONAL_RATING" }))).status).toBe(400);
  });

  test("changing the criterion after round 1 → 409 SORT_CRITERION_PRE_R1_ONLY", async () => {
    as("owner");
    vi.mocked(db.round.findFirst).mockResolvedValue({ id: "r1" } as never);
    const res = await call(sort(), body({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SORT_CRITERION_PRE_R1_ONLY");
  });

  test("a round 1 generated while the sort waited for its lock → 409, nothing written", async () => {
    as("owner");
    tx.round.findFirst.mockResolvedValue({ id: "r1" });
    vi.mocked(db.team.findMany).mockResolvedValue([{ id: "ta", name: "A", members: [] }] as never);
    const res = await call(sort(), body({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res.status).toBe(409);
    expect(tx.team.update).not.toHaveBeenCalled();
    expect(tx.tournament.update).not.toHaveBeenCalled();
  });

  test("a FULL collaborator's criterion change before round 1 is persisted and audited", async () => {
    as("full");
    const res = await call(sort(), body({ mode: "rating_avg", sortingDisplay: "INTERNATIONAL_RATING" }));
    expect(res.status).toBe(200);
    expect(tx.tournament.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { sortingDisplay: "INTERNATIONAL_RATING" } });
  });
});

describe("PUT …/missed-rounds", () => {
  const teamPut = () => MUTATIONS[5];
  const playerPut = () => MUTATIONS[6];

  test("an unknown team → 404 teamNotFound before the body is read", async () => {
    as("owner");
    vi.mocked(db.team.findUnique).mockResolvedValue(null as never);
    expect(await call(teamPut())).toEqual({ status: 404, body: { error: "tournamentApi.teamNotFound" } });
  });

  test("an unknown player → 404 playerNotFound before the body is read", async () => {
    as("owner");
    vi.mocked(db.player.findUnique).mockResolvedValue(null as never);
    expect(await call(playerPut())).toEqual({ status: 404, body: { error: "tournamentApi.playerNotFound" } });
  });

  test.each([
    ["an empty list", { missedRounds: [] }],
    ["round 0", { missedRounds: [{ roundNumber: 0, result: "BYE" }] }],
    ["an unknown result", { missedRounds: [{ roundNumber: 1, result: "WIN" }] }],
    ["201 rounds", { missedRounds: Array.from({ length: 201 }, (_, i) => ({ roundNumber: i + 1, result: null })) }],
  ])("%s → 400 validationFailed", async (_l, json) => {
    as("owner");
    vi.mocked(db.player.findUnique).mockResolvedValue({ id: "p1", name: "A" } as never);
    const res = await call(playerPut(), body(json));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("common.validationFailed");
  });

  test("before the tournament started (no late-entry context) a player edit is refused (400), nothing backed up", async () => {
    as("owner");
    vi.mocked(db.player.findUnique).mockResolvedValue({ id: "p1", name: "A" } as never);
    vi.mocked(db.pairing.findMany).mockResolvedValue([] as never);
    const res = await call(playerPut(), body({ missedRounds: [{ roundNumber: 1, result: "BYE" }] }));
    expect(res.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("before the tournament started a team edit is refused (400)", async () => {
    as("owner");
    vi.mocked(db.teamPairing.findMany).mockResolvedValue([] as never);
    const res = await call(teamPut(), body({ missedRounds: [{ roundNumber: 1, result: "BYE" }] }));
    expect(res.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

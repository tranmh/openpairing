/// <reference types="vitest/globals" />
/**
 * The read tier from the arbiter's chair: every GET an arbiter's browser
 * calls for a tournament, its players and teams and their configuration,
 * driven through the REAL guards (`requireTournamentReadAccess`, the real
 * `resolveApiSession`), only the session source, the token verifier and the
 * database mocked.
 *
 * Rule (CLAUDE.md "Roles", docs/plans/arbiter-read-only-access.md):
 *  - owner, FULL / OPERATIONS collaborator, ADMIN, SUPER_ADMIN → 200
 *  - a foreign ARBITER (no collaborator row) → 200 READ_ONLY, secrets stripped
 *  - PLAYER, VIEWER, an unknown role → 403 forbidden
 *  - no session → 401 unauthorized; a session whose user row is gone → 401
 *    sessionInvalid
 *  - an unknown tournament id → 404 notFound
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
vi.mock("@/lib/api-token/verify", () => ({
  verifyApiToken: vi.fn(),
  touchApiToken: vi.fn(),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ type: "user", id: "x" })) }));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "b1") }));
vi.mock("@/lib/dwz/loader", () => ({ loadPlayerDwzHistory: vi.fn() }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn(async () => null) }));
vi.mock("@/lib/tournaments/load-tournaments-page", () => ({ loadTournamentsPage: vi.fn() }));

const USERS: Record<string, string> = {
  owner: "ARBITER",
  full: "ARBITER",
  ops: "ARBITER",
  foreign: "ARBITER",
  admin: "ADMIN",
  superadmin: "SUPER_ADMIN",
  player: "PLAYER",
  viewer: "VIEWER",
  legacy: "MODERATOR",
};
const COLLABORATORS: Record<string, "FULL" | "OPERATIONS"> = { full: "FULL", ops: "OPERATIONS" };

const PLAYER_ROW = {
  id: "p1",
  name: "Müller, Jürgen",
  startingRank: 1,
  email: "juergen@example.org",
  registeredBy: { name: "Mother", email: "mum@example.org", relationship: "PARENT" },
  claimCode: "CLAIM-123",
  staffRemark: "pays at the door",
  publicRemark: "Gast",
  birthDate: null,
};
const TOURNAMENT_ROW = {
  id: "t1",
  createdById: "owner",
  name: "Open",
  registrationToken: "secret-registration-token",
  createdBy: { name: "Owner", email: "owner@example.org" },
  players: [PLAYER_ROW],
  teams: [],
  roundsList: [],
  tiebreakConfigs: [],
};

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    tournament: { findUnique: vi.fn() },
    tournamentCollaborator: { findUnique: vi.fn() },
    player: { findMany: vi.fn(), findUnique: vi.fn() },
    team: { findMany: vi.fn(), findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    categoryConfig: { findMany: vi.fn() },
    prizeConfig: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    roundSchedule: { findMany: vi.fn() },
    forbiddenPair: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { verifyApiToken } from "@/lib/api-token/verify";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { loadTournamentsPage } from "@/lib/tournaments/load-tournaments-page";

type Res = { status: number; body: unknown };
type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<unknown>;

let sessionUser: string | null = null;

function setSession(id: string | null) {
  sessionUser = id;
  currentHeaders = null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  setSession(null);
  vi.mocked(auth).mockImplementation((async () =>
    sessionUser ? { user: { id: sessionUser, role: USERS[sessionUser] ?? "ARBITER" } } : null) as never);
  vi.mocked(db.user.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    USERS[where.id] ? { id: where.id, role: USERS[where.id], email: `${where.id}@x`, name: where.id } : null) as never);
  vi.mocked(db.tournament.findUnique).mockImplementation((async ({ where }: { where: { id: string } }) =>
    where.id === "t1" ? structuredClone(TOURNAMENT_ROW) : null) as never);
  vi.mocked(db.tournamentCollaborator.findUnique).mockImplementation((async ({
    where,
  }: {
    where: { tournamentId_userId: { tournamentId: string; userId: string } };
  }) => {
    const { tournamentId, userId } = where.tournamentId_userId;
    return tournamentId === "t1" && COLLABORATORS[userId] ? { permission: COLLABORATORS[userId] } : null;
  }) as never);
  vi.mocked(db.player.findMany).mockResolvedValue([structuredClone(PLAYER_ROW)] as never);
  vi.mocked(db.player.findUnique).mockImplementation((async ({ where }: { where: { id: string; tournamentId: string } }) =>
    where.id === "p1" && where.tournamentId === "t1" ? { id: "p1", name: PLAYER_ROW.name } : null) as never);
  vi.mocked(db.team.findMany).mockResolvedValue([{ id: "tm1", name: "SK Ost", members: [] }] as never);
  vi.mocked(db.team.findUnique).mockImplementation((async ({ where }: { where: { id: string; tournamentId: string } }) =>
    where.id === "tm1" && where.tournamentId === "t1" ? { id: "tm1", name: "SK Ost", members: [] } : null) as never);
  vi.mocked(db.pairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.teamPairing.findMany).mockResolvedValue([] as never);
  vi.mocked(db.categoryConfig.findMany).mockResolvedValue([{ id: "c1", type: "AGE", name: "U18" }] as never);
  vi.mocked(db.prizeConfig.findMany).mockResolvedValue([{ place: 1, amount: 100 }] as never);
  vi.mocked(db.tiebreakConfig.findMany).mockResolvedValue([{ id: "tb1", tiebreakType: "BUCHHOLZ", priority: 1 }] as never);
  vi.mocked(db.roundSchedule.findMany).mockResolvedValue([{ roundNumber: 1, dateTime: "2026-01-01T10:00:00.000Z" }] as never);
  vi.mocked(db.forbiddenPair.findMany).mockResolvedValue([] as never);
  vi.mocked(loadPlayerDwzHistory).mockImplementation((async (t: string, p: string) =>
    t === "t1" && p === "p1" ? { player: { id: "p1" }, games: [] } : null) as never);
});

const GETS: Array<{ name: string; load: () => Promise<Handler>; params: Record<string, string> }> = [
  { name: "GET /tournaments/[id]", load: async () => (await import("../route")).GET as Handler, params: {} },
  { name: "GET /players", load: async () => (await import("../players/route")).GET as Handler, params: {} },
  { name: "GET /teams", load: async () => (await import("../teams/route")).GET as Handler, params: {} },
  { name: "GET /categories", load: async () => (await import("../categories/route")).GET as Handler, params: {} },
  { name: "GET /prizes", load: async () => (await import("../prizes/route")).GET as Handler, params: {} },
  { name: "GET /tiebreaks", load: async () => (await import("../tiebreaks/route")).GET as Handler, params: {} },
  { name: "GET /schedule", load: async () => (await import("../schedule/route")).GET as Handler, params: {} },
  { name: "GET /forbidden-pairs", load: async () => (await import("../forbidden-pairs/route")).GET as Handler, params: {} },
  {
    name: "GET /players/[playerId]/dwz-history",
    load: async () => (await import("../players/[playerId]/dwz-history/route")).GET as Handler,
    params: { playerId: "p1" },
  },
  {
    name: "GET /players/[playerId]/missed-rounds",
    load: async () => (await import("../players/[playerId]/missed-rounds/route")).GET as Handler,
    params: { playerId: "p1" },
  },
  {
    name: "GET /teams/[teamId]/missed-rounds",
    load: async () => (await import("../teams/[teamId]/missed-rounds/route")).GET as Handler,
    params: { teamId: "tm1" },
  },
];

beforeAll(async () => {
  await Promise.all(GETS.map((g) => g.load()));
}, 120_000);

async function call(g: (typeof GETS)[number], tournamentId = "t1"): Promise<Res> {
  const handler = await g.load();
  const req = {
    url: `http://localhost/api/tournaments/${tournamentId}`,
    json: () => Promise.reject(new Error("a GET never reads a body")),
  } as unknown as Request;
  return (await handler(req, { params: Promise.resolve({ id: tournamentId, ...g.params }) })) as Res;
}

const ALLOWED = ["owner", "full", "ops", "foreign", "admin", "superadmin"] as const;
const FORBIDDEN = ["player", "viewer", "legacy"] as const;

describe.each(GETS)("$name", (g) => {
  test.each(ALLOWED)("%s may read it (200)", async (who) => {
    setSession(who);
    const res = await call(g);
    expect(res.status).toBe(200);
  });

  test.each(FORBIDDEN)("%s is refused (403 forbidden), nothing read past the guard", async (who) => {
    setSession(who);
    const res = await call(g);
    expect(res).toEqual({ status: 403, body: { error: "apiError.forbidden" } });
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  test("no session → 401 unauthorized", async () => {
    const res = await call(g);
    expect(res).toEqual({ status: 401, body: { error: "apiError.unauthorized" } });
  });

  test("a session whose user row is gone → 401 sessionInvalid", async () => {
    setSession("deleted-user");
    const res = await call(g);
    expect(res).toEqual({ status: 401, body: { error: "apiError.sessionInvalid" } });
  });

  test("an unknown tournament id → 404 notFound, even for an admin", async () => {
    setSession("admin");
    const res = await call(g, "no-such-tournament");
    expect(res).toEqual({ status: 404, body: { error: "apiError.notFound" } });
  });
});

describe("what the read-only tier sees", () => {
  const byName = (name: string) => GETS.find((g) => g.name === name)!;

  test("a foreign arbiter's player list has no email, registrant, claim code or staff remark", async () => {
    setSession("foreign");
    const res = await call(byName("GET /players"));
    const [row] = res.body as Array<Record<string, unknown>>;
    for (const hidden of ["email", "registeredBy", "claimCode", "staffRemark"]) expect(row).not.toHaveProperty(hidden);
    expect(row).toMatchObject({ id: "p1", name: "Müller, Jürgen", publicRemark: "Gast" });
  });

  test.each(["owner", "full", "ops", "admin", "superadmin"])("%s sees the full player rows", async (who) => {
    setSession(who);
    const res = await call(byName("GET /players"));
    const [row] = res.body as Array<Record<string, unknown>>;
    expect(row).toMatchObject({ email: "juergen@example.org", claimCode: "CLAIM-123", staffRemark: "pays at the door" });
  });

  test("a foreign arbiter's tournament GET drops the registration token and the owner's email", async () => {
    setSession("foreign");
    const res = await call(byName("GET /tournaments/[id]"));
    const body = res.body as Record<string, unknown>;
    expect(body).not.toHaveProperty("registrationToken");
    expect(body.createdBy).toEqual({ name: "Owner" });
    const [player] = body.players as Array<Record<string, unknown>>;
    expect(player).not.toHaveProperty("email");
    expect(player).not.toHaveProperty("claimCode");
  });

  test("an OPERATIONS collaborator is not read-only: it keeps the registration token", async () => {
    setSession("ops");
    const res = await call(byName("GET /tournaments/[id]"));
    expect(res.body).toMatchObject({ registrationToken: "secret-registration-token" });
  });

  test("the dwz history of a player of ANOTHER tournament → 404 playerNotFound", async () => {
    setSession("owner");
    const g = byName("GET /players/[playerId]/dwz-history");
    const handler = await g.load();
    const res = (await handler({ url: "http://x" } as Request, {
      params: Promise.resolve({ id: "t1", playerId: "p-of-other-tournament" }),
    })) as Res;
    expect(res).toEqual({ status: 404, body: { error: "tournamentApi.playerNotFound" } });
  });

  test("the missed rounds of an unknown player → 404 playerNotFound", async () => {
    setSession("foreign");
    const handler = await byName("GET /players/[playerId]/missed-rounds").load();
    const res = (await handler({ url: "http://x" } as Request, {
      params: Promise.resolve({ id: "t1", playerId: "ghost" }),
    })) as Res;
    expect(res).toEqual({ status: 404, body: { error: "tournamentApi.playerNotFound" } });
  });

  test("the missed rounds of an unknown team → 404 teamNotFound", async () => {
    setSession("foreign");
    const handler = await byName("GET /teams/[teamId]/missed-rounds").load();
    const res = (await handler({ url: "http://x" } as Request, {
      params: Promise.resolve({ id: "t1", teamId: "ghost" }),
    })) as Res;
    expect(res).toEqual({ status: 404, body: { error: "tournamentApi.teamNotFound" } });
  });

  test("before the start a player's missed rounds are an empty, read-only list", async () => {
    setSession("owner");
    const res = await call(byName("GET /players/[playerId]/missed-rounds"));
    expect(res.body).toMatchObject({ kind: "before-start", editable: false, fideMode: "NONE", rounds: [] });
  });

  test("a team can only miss a round with nothing or a full bye", async () => {
    setSession("owner");
    const res = await call(byName("GET /teams/[teamId]/missed-rounds"));
    expect(res.body).toMatchObject({ allowedResults: ["ZERO_POINT_BYE", "BYE"], editable: false });
  });
});

describe("personal API tokens on the read tier", () => {
  function bearer(method = "GET", path = "/api/tournaments/t1/players") {
    currentHeaders = new Headers({
      authorization: "Bearer opk_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "x-openpairing-method": method,
      "x-openpairing-path": path,
    });
  }
  function token(userId: string, scope: "READ" | "READ_WRITE" = "READ") {
    vi.mocked(verifyApiToken).mockResolvedValue({
      token: { id: "tok", scope, allowDestructive: false, expiresAt: null },
      user: { id: userId, email: `${userId}@x`, name: userId, role: USERS[userId] },
    } as never);
  }
  const players = () => GETS.find((g) => g.name === "GET /players")!;

  test("a READ token of the owner reads the players with full rows", async () => {
    bearer();
    token("owner");
    const res = await call(players());
    expect(res.status).toBe(200);
    expect((res.body as Array<Record<string, unknown>>)[0]).toHaveProperty("email");
  });

  test("a READ token of a foreign arbiter reads the stripped rows", async () => {
    bearer();
    token("foreign");
    const res = await call(players());
    expect(res.status).toBe(200);
    expect((res.body as Array<Record<string, unknown>>)[0]).not.toHaveProperty("email");
  });

  test("a revoked token is a 401 even though a cookie session exists (no silent fallback)", async () => {
    sessionUser = "owner";
    bearer();
    vi.mocked(verifyApiToken).mockResolvedValue(null as never);
    const res = await call(players());
    expect(res).toEqual({ status: 401, body: { error: "apiError.apiTokenInvalid" } });
  });

  test("a token request without the proxy's method/path hints is refused (401)", async () => {
    currentHeaders = new Headers({ authorization: "Bearer opk_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
    token("owner");
    const res = await call(players());
    expect(res).toEqual({ status: 401, body: { error: "apiError.apiTokenInvalid" } });
  });

  test("a PLAYER's token gets the same 403 as the PLAYER's cookie", async () => {
    bearer();
    token("player");
    const res = await call(players());
    expect(res).toEqual({ status: 403, body: { error: "apiError.forbidden" } });
  });
});

describe("GET /api/tournaments (the arbiter's tournament list)", () => {
  async function list(query = "") {
    const { GET } = await import("../../route");
    return (await GET({ url: `http://localhost/api/tournaments${query}` } as Request)) as unknown as Res;
  }
  function page(items: unknown[]) {
    vi.mocked(loadTournamentsPage).mockResolvedValue({ items, page: 1, pageSize: 20, total: items.length, scope: "all" } as never);
  }
  const row = (over: Record<string, unknown>) => ({
    id: "t1", name: "Open", publicSlug: "open", type: "SWISS", status: "SETUP", dateFrom: null, dateTo: null,
    rounds: 7, _count: { players: 12 }, createdById: "owner", createdBy: { name: "Owner" },
    isTestCopy: false, testCopyOfId: null, collaborators: [], ...over,
  });

  test.each([
    ["owner", [], "OWNER"],
    ["full", [{ permission: "FULL" }], "FULL"],
    ["ops", [{ permission: "OPERATIONS" }], "OPERATIONS"],
    ["foreign", [], "READ_ONLY"],
    ["admin", [], "OWNER"],
    ["superadmin", [], "OWNER"],
  ] as const)("%s sees access %s on a tournament it did not necessarily create", async (who, collaborators, access) => {
    setSession(who);
    page([row({ collaborators })]);
    const res = await list("?scope=all");
    expect(res.status).toBe(200);
    expect((res.body as { tournaments: Array<{ access: string }> }).tournaments[0].access).toBe(access);
  });

  test.each(["player", "viewer"])("%s may not list tournaments (403)", async (who) => {
    setSession(who);
    const res = await list();
    expect(res).toEqual({ status: 403, body: { error: "apiError.forbidden" } });
    expect(loadTournamentsPage).not.toHaveBeenCalled();
  });

  test("no session → 401", async () => {
    const res = await list();
    expect(res.status).toBe(401);
  });

  test("the list passes the DB role, not the session claim, to the loader", async () => {
    setSession("foreign");
    vi.mocked(auth).mockResolvedValue({ user: { id: "foreign", role: "SUPER_ADMIN" } } as never);
    page([]);
    await list("?scope=all");
    expect(loadTournamentsPage).toHaveBeenCalledWith(expect.objectContaining({ role: "ARBITER", userId: "foreign" }));
  });
});

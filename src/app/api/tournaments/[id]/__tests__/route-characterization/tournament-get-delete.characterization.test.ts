/**
 * Characterization of GET and DELETE /api/tournaments/[id] (guards, the
 * READ_ONLY stripping, confirmSlug, the tournament-wide lock, the re-run on a
 * changed round set, the image sweep), before Issue 3 moves code around them
 * (docs/plans/entropy-refactoring-round-2.md).
 *
 * Type variants: neither handler reads the type. The DELETE's lock order
 * depends only on whether a round has started (lockTournamentWide): both are
 * pinned on SWISS; a team tournament takes the same statements (the Team rows
 * are locked either way).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("@/lib/images/service", async (orig) =>
  (await import("./harness")).recordedModule(await orig(), ["deleteAllTournamentImages"]),
);

import { characterize, linesOf, recorder, resetWorld, session, world } from "./harness";
import { PARAMS, seedTournament } from "./tournament-fixtures";
import { DELETE, GET } from "../../route";

const get = () => characterize(GET, { url: "/api/tournaments/t1", params: PARAMS });
const del = (query = "?confirmSlug=open-2026") =>
  characterize(DELETE, { method: "DELETE", url: `/api/tournaments/t1${query}`, params: PARAMS });

beforeEach(() => {
  resetWorld();
});

type Body = Record<string, unknown> & { players: Record<string, unknown>[]; createdBy: Record<string, unknown> };

describe("GET /api/tournaments/[id] (requireTournamentReadAccess)", () => {
  function setup() {
    seedTournament({ roundsList: [1] });
    world.seed("tiebreakConfig", [
      { id: "tb2", tournamentId: "t1", tiebreakType: "SONNEBORN_BERGER", priority: 2 },
      { id: "tb1", tournamentId: "t1", tiebreakType: "BUCHHOLZ", priority: 1 },
    ]);
  }

  test("the owner: the full row with players, teams, rounds, tiebreaks (by priority) and the creator", async () => {
    setup();
    const res = await get();
    const body = res.body as Body;
    expect(body.registrationToken).toBe("secret-token");
    expect(body.createdBy).toEqual({ email: "u1@x.test", name: "Owner" });
    expect(body.players[0]).toMatchObject({ email: "p1@x.test", claimCode: "claim-1", staffRemark: "note" });
    expect(res.log).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("an OPERATIONS collaborator sees the full row too", async () => {
    setup();
    session.userId = "u4";
    expect(((await get()).body as Body).registrationToken).toBe("secret-token");
  });

  test("a foreign arbiter (READ_ONLY): no registration token, the creator's name only, players stripped", async () => {
    setup();
    session.userId = "u2";
    const res = await get();
    const body = res.body as Body;
    expect(res.status).toBe(200);
    expect(body).not.toHaveProperty("registrationToken");
    expect(body.createdBy).toEqual({ name: "Owner" });
    for (const p of body.players) {
      expect(p).not.toHaveProperty("email");
      expect(p).not.toHaveProperty("claimCode");
      expect(p).not.toHaveProperty("staffRemark");
      expect(p).not.toHaveProperty("registeredBy");
    }
    expect(res).toMatchSnapshot();
  });

  test("a PLAYER: 403; anonymous: 401; an unknown tournament: 404", async () => {
    setup();
    session.userId = "u3";
    expect(await get()).toMatchSnapshot();
    session.userId = null;
    expect(await get()).toMatchSnapshot();
    session.userId = "u1";
    expect(await characterize(GET, { url: "/api/tournaments/x", params: { id: "x" } })).toMatchSnapshot();
  });
});

describe("DELETE /api/tournaments/[id] (requireTournamentAccess + requireOwnerPermission, confirmSlug)", () => {
  test("not started: rounds, players (FOR UPDATE), stages and teams, round set re-read, rounds then tournament deleted; images swept after", async () => {
    seedTournament({ status: "SETUP" });
    const res = await del();
    expect(res.status).toBe(200);
    expect(world.rows("tournament")).toEqual([]);
    expect(world.rows("player")).toEqual([]);
    expect(res.log.at(-1)).toBe('deleteAllTournamentImages ["t1"]');
    // Audit rows cascade with the tournament: no TOURNAMENT_DELETED entry.
    expect(linesOf(res.log, "logAudit")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("started: stages and teams are locked before the players", async () => {
    seedTournament({ roundsList: [2] });
    world.seed("pairing", [{ id: "g1", roundId: "r1", boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }]);
    const res = await del();
    expect(res.status).toBe(200);
    expect(world.rows("round")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("a round created while it waited: the attempt re-runs before writing anything", async () => {
    seedTournament({ roundsList: [1] });
    let reads = 0;
    world.onSql(/^SELECT "id" FROM "Round" WHERE "tournamentId" = \?$/, (_v, w) => {
      reads += 1;
      const ids = w.rows("round").map((r) => ({ id: r.id }));
      return reads === 1 ? [...ids, { id: "r-late" }] : ids;
    });
    const res = await del();
    expect(res.status).toBe(200);
    expect(res.log.filter((l) => l.endsWith(":begin"))).toHaveLength(2);
    expect(res).toMatchSnapshot();
  });

  test("the round set keeps changing: the third attempt proceeds", async () => {
    seedTournament({ roundsList: [1] });
    world.onSql(/^SELECT "id" FROM "Round" WHERE "tournamentId" = \?$/, () => [{ id: "r1" }, { id: "r-late" }]);
    const res = await del();
    expect(res.status).toBe(200);
    expect(res.log.filter((l) => l.endsWith(":begin"))).toHaveLength(3);
    expect(res).toMatchSnapshot();
  });

  test("a concurrent DELETE won (nothing deleted): 404, no image sweep", async () => {
    seedTournament();
    recorder.on("tx.tournament.deleteMany", () => ({ count: 0 }));
    const res = await del();
    expect(res.status).toBe(404);
    expect(linesOf(res.log, "deleteAllTournamentImages")).toEqual([]);
    expect(res).toMatchSnapshot();
  });

  test("without confirmSlug: 400 slugConfirmationRequired, nothing written", async () => {
    seedTournament();
    const res = await del("");
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(world.rows("tournament")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test("an empty confirmSlug counts as missing", async () => {
    seedTournament();
    expect((await del("?confirmSlug=")).body).toEqual({ error: "tournamentApi.slugConfirmationRequired" });
  });

  test("a wrong slug: 400 slugDoesNotMatch, nothing written (the slug is compared before the delete)", async () => {
    seedTournament();
    const res = await del("?confirmSlug=open-2025");
    expect(res.status).toBe(400);
    expect(res.log).toEqual([]);
    expect(world.rows("tournament")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test.each([
    ["u5", "a FULL collaborator", 403],
    ["u4", "an OPERATIONS collaborator", 403],
    ["u2", "a foreign arbiter", 403],
    ["u3", "a PLAYER", 403],
    [null, "anonymous", 401],
  ])("%s (%s): %s, nothing written", async (user, _who, status) => {
    seedTournament();
    session.userId = user;
    const res = await del();
    expect(res.status).toBe(status);
    expect(res.log).toEqual([]);
    expect(world.rows("tournament")).toHaveLength(1);
    expect(res).toMatchSnapshot();
  });

  test("an admin (OWNER by tier) may delete", async () => {
    seedTournament();
    session.userId = "u6";
    expect((await del()).status).toBe(200);
  });
});

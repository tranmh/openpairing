/**
 * Characterization of PUT /api/tournaments/[id]/players/[playerId]
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3, step 0), before the
 * rating / title delta detection moves to src/lib/player-update.ts:
 *
 * - the start-rating freeze (`syncAtStartOnUpdate`): written when 0 / NULL,
 *   frozen when > 0; `refreezeAtStart` overwrites both;
 * - RATING_UPDATED_MANUALLY only after a non-PENDING round and a rating
 *   change; PLAYER_UPDATED always; both in the transaction of the update;
 * - FIDE mode: a rating / title change after a round answers 409
 *   FIDE_MODE_LOCKED (RATING_TITLE_EDIT), `breakGlass` revokes the mode after
 *   the player row;
 * - WAM: a group change of a player the schedule paired is refused
 *   (WAM_GROUP_SCHEDULE_BOUND), rolled back;
 * - 404s (unknown player, a P2025 of the update) and the 400s.
 *
 * Type variants: the handler reads the type only through the WAM group check
 * (`findWamGroupChangeBlock`, WAM vs every other type: SWISS stands for the
 * six others). FIDE mode is set only on Swiss tournaments; the handler does
 * not look at the type for it.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", async () => (await import("./harness")).nextServerModule());
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/lib/api-token/session", async () => (await import("./harness")).sessionModule());
vi.mock("@/lib/audit", async (orig) => (await import("./harness")).auditModule(await orig()));
vi.mock("@/lib/backup", async (orig) => (await import("./harness")).backupModule(await orig()));
vi.mock("@/lib/notify/notify-admin", async () => (await import("./harness")).notifyAdminModule());
vi.mock("next/cache", async () => (await import("./harness")).nextCacheModule());
vi.mock("next-intl/server", async () => (await import("./player-fixtures")).intlWithParamsModule());

import { characterize, resetWorld, world } from "./harness";
import { auditsOf, resetRanks, seedGame, seedOwner, seedPlayer, seedRound, seedTournament } from "./player-fixtures";
import { PUT } from "../../players/[playerId]/route";

const T = "ta";

afterEach(() => {
  vi.useRealTimers();
});

function put(body: unknown, playerId = "p1") {
  return characterize(PUT, {
    method: "PUT",
    url: `/api/tournaments/${T}/players/${playerId}`,
    body,
    params: { id: T, playerId },
  });
}

const form = (data: Record<string, unknown> = {}) => ({
  name: "Player p1",
  ratingNational: 1510,
  ratingInternational: 1610,
  ...data,
});

beforeEach(() => {
  // The FIDE revoke audit writes the wall-clock time as text.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-01T10:00:00.000Z"));
  resetWorld();
  resetRanks();
  seedOwner();
  seedTournament(T);
  seedPlayer("p1", T, { ratingNationalAtStart: null, ratingInternationalAtStart: 0, title: "FM" });
  seedPlayer("p2", T);
});

describe("players/[playerId] PUT — plain edits and the start-rating freeze", () => {
  test("before round 1: atStart initialized from 0 / NULL; PLAYER_UPDATED only, in the transaction", async () => {
    const r = await put(form({ club: "SC Neu", ratingNational: 1700 }));
    expect(r.status).toBe(200);
    expect(world.get("player", "p1")).toMatchObject({ ratingNationalAtStart: 1700, ratingInternationalAtStart: 1610, club: "SC Neu" });
    expect(auditsOf(r.log).map((a) => [a.type, a.tx])).toEqual([["PLAYER_UPDATED", true]]);
    expect(r).toMatchSnapshot();
  });

  test("a frozen atStart (> 0) stays; after a round a rating change writes RATING_UPDATED_MANUALLY too", async () => {
    Object.assign(world.get("player", "p1")!, { ratingNationalAtStart: 1500, ratingInternationalAtStart: 1600 });
    seedRound("r1", T, 1, "COMPLETED");
    const r = await put(form({ ratingNational: 1550 }));
    expect(world.get("player", "p1")).toMatchObject({ ratingNational: 1550, ratingNationalAtStart: 1500, ratingInternationalAtStart: 1600 });
    expect(auditsOf(r.log).map((a) => [a.type, a.tx])).toEqual([
      ["PLAYER_UPDATED", true],
      ["RATING_UPDATED_MANUALLY", true],
    ]);
    // The player update and both audits in one transaction.
    const begin = r.log.indexOf("db.$transaction:begin");
    const commit = r.log.indexOf("db.$transaction:commit");
    const update = r.log.findIndex((l) => l.startsWith("tx.player.update"));
    expect(begin).toBeLessThan(update);
    expect(r.log.filter((l) => l.startsWith("logAudit")).every((l) => r.log.indexOf(l) < commit)).toBe(true);
    expect(r).toMatchSnapshot();
  });

  test("only PENDING rounds: no RATING_UPDATED_MANUALLY", async () => {
    seedRound("r1", T, 1, "PENDING");
    const r = await put(form({ ratingNational: 1550 }));
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_UPDATED"]);
  });

  test("after a round, no rating change: no RATING_UPDATED_MANUALLY", async () => {
    seedRound("r1", T, 1, "COMPLETED");
    const r = await put(form({ club: "X" }));
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_UPDATED"]);
  });

  test("refreezeAtStart: both atStart overwritten, the audit carries the atStart delta", async () => {
    Object.assign(world.get("player", "p1")!, { ratingNationalAtStart: 1400, ratingInternationalAtStart: 1610 });
    seedRound("r1", T, 1, "COMPLETED");
    const r = await put(form({ refreezeAtStart: true }));
    expect(world.get("player", "p1")).toMatchObject({ ratingNationalAtStart: 1510, ratingInternationalAtStart: 1610 });
    expect(auditsOf(r.log).map((a) => a.type)).toEqual(["PLAYER_UPDATED", "RATING_UPDATED_MANUALLY"]);
    expect(r).toMatchSnapshot();
  });

  test("emptied remarks are stored as NULL, the birth date normalized", async () => {
    Object.assign(world.get("player", "p1")!, { publicRemark: "old", staffRemark: "old" });
    const r = await put(form({ publicRemark: "  ", staffRemark: "keep", birthDate: "2001-02-03" }));
    expect(world.get("player", "p1")).toMatchObject({ publicRemark: null, staffRemark: "keep" });
    expect(r).toMatchSnapshot();
  });
});

describe("players/[playerId] PUT — FIDE mode", () => {
  beforeEach(() => {
    world.get("tournament", T)!.fideMode = "ACTIVE";
    seedRound("r1", T, 1, "COMPLETED");
  });

  test.each([
    ["a rating", { ratingNational: 1550 }],
    ["the title", { title: "IM" }],
    ["the atStart (refreeze)", { refreezeAtStart: true, ratingNational: 1510 }],
  ])("%s changed after a round: 409 FIDE_MODE_LOCKED, nothing written", async (_label, change) => {
    Object.assign(world.get("player", "p1")!, { ratingNationalAtStart: 1400 });
    const r = await put(form(change));
    expect(r.status).toBe(409);
    expect((r.body as { code: string }).code).toBe("FIDE_MODE_LOCKED");
    expect(r.log).toEqual([]);
    expect(r).toMatchSnapshot();
  });

  test("breakGlass: the player row first, then the revoke, the audits in the transaction", async () => {
    const r = await put(form({ ratingNational: 1550, breakGlass: true }));
    expect(r.status).toBe(200);
    expect(world.get("tournament", T)!.fideMode).toBe("REVOKED");
    const playerUpdate = r.log.findIndex((l) => l.startsWith("tx.player.update"));
    const revoke = r.log.findIndex((l) => l.startsWith("tx.tournament.update"));
    expect(revoke).toBeGreaterThan(playerUpdate);
    expect(auditsOf(r.log).map((a) => [a.type, a.tx])).toEqual([
      ["FIDE_MODE_REVOKED", true],
      ["PLAYER_UPDATED", true],
      ["RATING_UPDATED_MANUALLY", true],
    ]);
    expect(r).toMatchSnapshot();
  });

  test("an edit that leaves rating and title alone stays allowed", async () => {
    const r = await put(form({ club: "SC", title: "FM" }));
    expect(r.status).toBe(200);
    expect(world.get("tournament", T)!.fideMode).toBe("ACTIVE");
  });

  test("before round 1 a rating edit stays allowed", async () => {
    world.rows("round").length = 0;
    const r = await put(form({ ratingNational: 1550 }));
    expect(r.status).toBe(200);
    expect(world.get("tournament", T)!.fideMode).toBe("ACTIVE");
  });
});

describe("players/[playerId] PUT — WAM groups", () => {
  beforeEach(() => {
    world.get("tournament", T)!.type = "WAM";
    world.get("player", "p1")!.group = "A";
  });

  test("a paired player's group change: WAM_GROUP_SCHEDULE_BOUND, rolled back", async () => {
    seedRound("r1", T, 1, "PAIRED");
    seedGame("g1", "r1", 1, "p1", "p2");
    const r = await put(form({ group: "B" }));
    expect(r.status).toBe(409);
    expect(r.log.at(-1)).toBe("db.$transaction:rollback");
    expect(world.get("player", "p1")!.group).toBe("A");
    expect(r).toMatchSnapshot();
  });

  test("an unpaired player's group change goes through", async () => {
    const r = await put(form({ group: "B" }));
    expect(r.status).toBe(200);
    expect(world.get("player", "p1")!.group).toBe("B");
    expect(r).toMatchSnapshot();
  });

  test("a Swiss tournament: no schedule check", async () => {
    world.get("tournament", T)!.type = "SWISS";
    seedRound("r1", T, 1, "PAIRED");
    seedGame("g1", "r1", 1, "p1", "p2");
    const r = await put(form({ group: "B" }));
    expect(r.status).toBe(200);
  });
});

describe("players/[playerId] PUT — not found and invalid", () => {
  test("an unknown player: 404 playerNotFound", async () => {
    const r = await put(form(), "nope");
    expect(r).toMatchSnapshot();
  });

  test("a player of another tournament: 404", async () => {
    seedTournament("tz");
    seedPlayer("z1", "tz");
    const r = await put(form(), "z1");
    expect(r.status).toBe(404);
  });

  test("the row gone before the update (P2025): 404 playerNotFound, rolled back", async () => {
    world.failOn("tx.player.update", () => Object.assign(new Error("gone"), { code: "P2025" }));
    const r = await put(form());
    expect(r.status).toBe(404);
    expect(r).toMatchSnapshot();
  });

  test("an invalid body: 400 with details", async () => {
    const r = await put({ name: "", ratingNational: -1 });
    expect(r.status).toBe(400);
    expect(r).toMatchSnapshot();
  });

  test("malformed JSON: 400", async () => {
    const r = await put("{");
    expect(r).toMatchSnapshot();
  });
});

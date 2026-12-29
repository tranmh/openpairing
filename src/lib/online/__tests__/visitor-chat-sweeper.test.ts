import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  email: null as string | null,
  walkIn: null as string | null,
  portalUser: null as string | null,
  chatEnabled: true as boolean,
  gameExists: true,
}));

vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: vi.fn(async () => world.email),
  getPortalPlayerId: vi.fn(async () => world.walkIn),
  getPortalUserId: vi.fn(async () => world.portalUser),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn(async () => [{ id: "pl-1" }, { id: "pl-2" }]) },
    onlineGame: {
      findUnique: vi.fn(async () =>
        world.gameExists ? { tournamentId: "t1", tournament: { onlineChatEnabled: world.chatEnabled } } : null,
      ),
      findMany: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    onlineChatMessage: {
      create: vi.fn(async ({ data }: { data: { sender: string; text: string } }) => ({
        id: "m1",
        sender: data.sender,
        text: data.text,
        createdAt: new Date("2026-12-15T10:00:00Z"),
      })),
      findMany: vi.fn(async () => [
        { id: "m1", sender: "WHITE", text: "hi", createdAt: new Date("2026-12-15T10:00:00Z") },
      ]),
    },
  },
}));
vi.mock("../play", () => ({ flagGame: vi.fn(), controlGame: vi.fn() }));
vi.mock("../settle", () => ({ settleGame: vi.fn() }));

import { db } from "@/lib/db";
import { listChat, postChat } from "../chat";
import { subscribeTournament, type TournamentEvent } from "../hub";
import { controlGame, flagGame } from "../play";
import { settleGame } from "../settle";
import { DECIDED_ELSEWHERE_WHERE, SETTLE_RETRY_AFTER_MS, tick } from "../sweeper";
import { resolveVisitorPlayerIds } from "../visitor";

beforeEach(() => {
  vi.clearAllMocks();
  world.email = null;
  world.walkIn = null;
  world.portalUser = null;
  world.chatEnabled = true;
  world.gameExists = true;
});

describe("resolveVisitorPlayerIds", () => {
  const where = () => vi.mocked(db.player.findMany).mock.calls[0][0]!.where;

  it("returns nothing without any identity, without a query", async () => {
    expect(await resolveVisitorPlayerIds("t1", null)).toEqual(new Set());
    expect(db.player.findMany).not.toHaveBeenCalled();
  });

  it("matches active players by the portal email, case-insensitively", async () => {
    world.email = "anna@example.org";
    expect(await resolveVisitorPlayerIds("t1", null)).toEqual(new Set(["pl-1", "pl-2"]));
    expect(where()).toEqual({
      tournamentId: "t1",
      OR: [{ active: true, email: { equals: "anna@example.org", mode: "insensitive" } }],
    });
  });

  it("matches the walk-in player within the tournament", async () => {
    world.walkIn = "pl-9";
    await resolveVisitorPlayerIds("t1", null);
    expect(where()).toEqual({ tournamentId: "t1", OR: [{ id: "pl-9" }] });
  });

  it("matches players linked to the portal user or the signed-in user, all identities united", async () => {
    world.email = "anna@example.org";
    world.walkIn = "pl-9";
    world.portalUser = "u1";
    await resolveVisitorPlayerIds("t1", "u2");
    expect(where()).toEqual({
      tournamentId: "t1",
      OR: [
        { active: true, email: { equals: "anna@example.org", mode: "insensitive" } },
        { id: "pl-9" },
        { userId: { in: ["u1", "u2"] } },
      ],
    });
  });

  it("does not repeat one user id", async () => {
    world.portalUser = "u1";
    await resolveVisitorPlayerIds("t1", "u1");
    expect(where()).toEqual({ tournamentId: "t1", OR: [{ userId: { in: ["u1"] } }] });
  });
});

describe("chat", () => {
  it("posts a trimmed message and publishes it to the tournament stream", async () => {
    const events: TournamentEvent[] = [];
    const off = subscribeTournament("t1", (e) => events.push(e));
    const result = await postChat({ gameId: "g1", sender: "WHITE", text: "  good luck  ", userId: "ignored" });
    off();
    expect(result).toEqual({
      ok: true,
      message: { id: "m1", sender: "WHITE", text: "good luck", createdAt: "2026-12-15T10:00:00.000Z" },
    });
    expect(vi.mocked(db.onlineChatMessage.create).mock.calls[0][0].data).toEqual({
      gameId: "g1",
      sender: "WHITE",
      userId: null,
      text: "good luck",
    });
    expect(events).toEqual([{ type: "chat", gameId: "g1", message: result.ok ? result.message : null }]);
  });

  it("keeps the arbiter's user id", async () => {
    await postChat({ gameId: "g1", sender: "ARBITER", text: "Please move", userId: "arb" });
    expect(vi.mocked(db.onlineChatMessage.create).mock.calls[0][0].data).toMatchObject({ userId: "arb" });
  });

  it("refuses empty, too long, chat off and a gone game", async () => {
    expect(await postChat({ gameId: "g1", sender: "WHITE", text: "   " })).toEqual({ ok: false, code: "CHAT_EMPTY" });
    expect(await postChat({ gameId: "g1", sender: "WHITE", text: "x".repeat(501) })).toEqual({
      ok: false,
      code: "CHAT_TOO_LONG",
    });
    expect((await postChat({ gameId: "g1", sender: "WHITE", text: `  ${"x".repeat(500)}  ` })).ok).toBe(true);
    world.chatEnabled = false;
    expect(await postChat({ gameId: "g1", sender: "WHITE", text: "hi" })).toEqual({ ok: false, code: "CHAT_OFF" });
    world.gameExists = false;
    expect(await postChat({ gameId: "g1", sender: "WHITE", text: "hi" })).toEqual({ ok: false, code: "GAME_GONE" });
    expect(db.onlineChatMessage.create).toHaveBeenCalledTimes(1);
  });

  it("lists the messages oldest first", async () => {
    expect(await listChat("g1")).toEqual([
      { id: "m1", sender: "WHITE", text: "hi", createdAt: "2026-12-15T10:00:00.000Z" },
    ]);
  });
});

describe("sweeper tick", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  beforeEach(() => {
    vi.mocked(db.onlineGame.findMany).mockReset().mockResolvedValue([] as never);
  });

  it("flags due games and settles finished unsettled ones, an error never stops the tick", async () => {
    vi.mocked(db.onlineGame.findMany)
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }] as never)
      .mockResolvedValueOnce([{ id: "c" }, { id: "d" }] as never);
    vi.mocked(flagGame).mockRejectedValueOnce(new Error("boom"));
    vi.mocked(settleGame).mockRejectedValueOnce(new Error("boom"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    await tick(now);
    spy.mockRestore();

    const [due, unsettled] = vi.mocked(db.onlineGame.findMany).mock.calls.map((c) => c[0]!.where);
    expect(due).toEqual({ status: "ACTIVE", deadlineAt: { lte: now } });
    expect(unsettled).toEqual({
      status: "FINISHED",
      settledAt: null,
      finishedAt: { lt: new Date(now.getTime() - SETTLE_RETRY_AFTER_MS) },
    });
    expect(vi.mocked(flagGame).mock.calls).toEqual([
      ["a", now],
      ["b", now],
    ]);
    expect(vi.mocked(settleGame).mock.calls).toEqual([["c"], ["d"]]);
  });

  it("selects running games whose result was decided elsewhere in one query", async () => {
    await tick(now);
    const calls = vi.mocked(db.onlineGame.findMany).mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[2][0]).toEqual({
      where: {
        status: { in: ["ACTIVE", "PAUSED"] },
        OR: [
          { pairing: { is: { result: { not: "NOT_PLAYED" } } } },
          { boardPairing: { is: { result: { not: "NOT_PLAYED" } } } },
          { round: { is: { status: "COMPLETED" } } },
        ],
      },
      select: { id: true },
      orderBy: { startedAt: "asc" },
      take: 200,
    });
    expect(controlGame).not.toHaveBeenCalled();
  });

  describe("the decided-elsewhere filter", () => {
    // Evaluates DECIDED_ELSEWHERE_WHERE against a game the way Prisma would.
    type Game = {
      status: string;
      pairing: { result: string } | null;
      boardPairing: { result: string } | null;
      round: { status: string };
    };
    const matches = (g: Game) =>
      DECIDED_ELSEWHERE_WHERE.status.in.includes(g.status as "ACTIVE") &&
      ((g.pairing !== null && g.pairing.result !== "NOT_PLAYED") ||
        (g.boardPairing !== null && g.boardPairing.result !== "NOT_PLAYED") ||
        g.round.status === "COMPLETED");
    const game = (over: Partial<Game>): Game => ({
      status: "ACTIVE",
      pairing: { result: "NOT_PLAYED" },
      boardPairing: null,
      round: { status: "IN_PROGRESS" },
      ...over,
    });

    it.each<[string, Game, boolean]>([
      ["a pairing with a result entered by hand", game({ pairing: { result: "WHITE_WIN" } }), true],
      ["a board pairing with a result", game({ pairing: null, boardPairing: { result: "DRAW" } }), true],
      ["a completed round (force-completed)", game({ round: { status: "COMPLETED" } }), true],
      ["a paused game with a result", game({ status: "PAUSED", pairing: { result: "BLACK_WIN" } }), true],
      ["an untouched running game", game({}), false],
      ["an untouched board game", game({ pairing: null, boardPairing: { result: "NOT_PLAYED" } }), false],
      ["a finished game with a result", game({ status: "FINISHED", pairing: { result: "WHITE_WIN" } }), false],
    ])("%s → %s", (_label, g, expected) => {
      expect(matches(g)).toBe(expected);
    });
  });

  it("aborts each decided game through the arbiter's abort and marks it settled; an error never stops the tick", async () => {
    vi.mocked(db.onlineGame.findMany)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([{ id: "e" }, { id: "f" }, { id: "g" }, { id: "h" }] as never);
    vi.mocked(controlGame)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ ok: true, view: {} } as never)
      .mockResolvedValueOnce({ ok: false, code: "GAME_OVER" })
      .mockResolvedValueOnce({ ok: true, view: {} } as never);
    vi.mocked(db.onlineGame.updateMany).mockRejectedValueOnce(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    await tick(now);
    const logged = spy.mock.calls.length;
    spy.mockRestore();

    expect(vi.mocked(controlGame).mock.calls).toEqual([
      ["e", { action: "abort" }, now],
      ["f", { action: "abort" }, now],
      ["g", { action: "abort" }, now],
      ["h", { action: "abort" }, now],
    ]);
    // e threw, g was over meanwhile (its own settle handles it): only f and h are stamped.
    expect(vi.mocked(db.onlineGame.updateMany).mock.calls.map((c) => c[0])).toEqual([
      { where: { id: "f", settledAt: null }, data: { settledAt: now } },
      { where: { id: "h", settledAt: null }, data: { settledAt: now } },
    ]);
    expect(logged).toBe(2);
  });
});

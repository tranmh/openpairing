import { beforeEach, describe, expect, it, vi } from "vitest";
import { spToFen } from "@/lib/chess960/scharnagl";
import { at, gameRow, T0 } from "./game-row";

vi.mock("@/lib/db", () => ({ db: { tournament: { updateMany: vi.fn(async () => ({ count: 1 })) } } }));

import { db } from "@/lib/db";
import { presenceOf, publishGame, subscribeGame, subscribeTournament, type GameEvent } from "../hub";
import { bumpBroadcastRevision, deleteOnlineMirror, ensureOnlineSource, mirrorGame, pgnOf, rebuildOnlineMirror } from "../mirror";
import { GAME_INCLUDE, gameColumns, seatedGame, toView, venueBoardOf } from "../store";
import type { OnlineGameView } from "../types";

describe("hub", () => {
  it("counts presence per seat and announces only changes", () => {
    const events: GameEvent[] = [];
    const watch = subscribeGame("gp", (e) => events.push(e));
    const white1 = subscribeGame("gp", () => {}, { seat: "WHITE" });
    const white2 = subscribeGame("gp", () => {}, { seat: "WHITE" });
    expect(presenceOf("gp")).toEqual({ WHITE: true, BLACK: false });
    white1();
    white1(); // twice is harmless
    expect(presenceOf("gp")).toEqual({ WHITE: true, BLACK: false });
    white2();
    expect(presenceOf("gp")).toEqual({ WHITE: false, BLACK: false });
    expect(events).toEqual([
      { type: "presence", presence: { WHITE: true, BLACK: false } },
      { type: "presence", presence: { WHITE: false, BLACK: false } },
    ]);
    watch();
  });

  it("sends a game to its game stream and its tournament stream; unsubscribed listeners get nothing", () => {
    const game: GameEvent[] = [];
    const tournament: unknown[] = [];
    const offGame = subscribeGame("gx", (e) => game.push(e));
    const offTournament = subscribeTournament("tx", (e) => tournament.push(e));
    const view = { id: "gx" } as OnlineGameView;
    publishGame(view, "tx");
    offGame();
    offTournament();
    publishGame(view, "tx");
    expect(game).toEqual([{ type: "game", game: view }]);
    expect(tournament).toEqual([{ type: "game", game: view }]);
  });
});

describe("store", () => {
  it("builds the view from the stored clocks, with the server's clock", () => {
    const view = toView(gameRow({ moves: "e2e4", ply: 1 }), at(7));
    expect(view).toMatchObject({
      id: "g1",
      moves: ["e2e4"],
      whiteMs: 60_000,
      turnStartedAt: T0.getTime(),
      serverNow: at(7).getTime(),
      roundNumber: 2,
      boardNumber: 3,
      white: "White, Wanda",
      black: "Black, Bert",
      chess960: false,
    });
    expect(toView(gameRow({ startFen: spToFen(0) }), T0).chess960).toBe(true);
  });

  it("reads the seats of a pairing or a team board", () => {
    expect(seatedGame(gameRow())).toEqual({ whitePlayerId: "pw", blackPlayerId: "pb" });
    expect(seatedGame(gameRow({ team: true }))).toEqual({ whitePlayerId: "pw", blackPlayerId: "pb" });
    expect(gameColumns(gameRow()).turnStartedAt).toEqual(T0);
  });
});

describe("mirror", () => {
  beforeEach(() => vi.clearAllMocks());

  function fakeTx(existingSource: { id: string } | null) {
    return {
      broadcastSource: {
        findFirst: vi.fn(async () => existingSource),
        create: vi.fn(async () => ({ id: "src-new" })),
      },
      broadcastGame: { upsert: vi.fn(async () => ({})) },
    };
  }

  it("creates the tournament's ONLINE source on first use", async () => {
    const tx = fakeTx(null);
    expect(await ensureOnlineSource(tx as never, "t1")).toBe("src-new");
    expect(tx.broadcastSource.create).toHaveBeenCalledWith({
      data: { tournamentId: "t1", kind: "ONLINE", status: "ACTIVE", roundId: null },
      select: { id: true },
    });
    const again = fakeTx({ id: "src-1" });
    expect(await ensureOnlineSource(again as never, "t1")).toBe("src-1");
    expect(again.broadcastSource.create).not.toHaveBeenCalled();
  });

  it("upserts a team board by its board pairing and takes the row over", async () => {
    const tx = fakeTx({ id: "src-1" });
    const row = gameRow({
      team: true,
      status: "FINISHED",
      result: "DRAW",
      moves: "e2e4 e7e5",
      clocks: "59500 58999",
      ply: 2,
      whiteMs: 59_500,
      blackMs: 58_999,
    });
    await mirrorGame(tx as never, row);
    const arg = (tx.broadcastGame.upsert.mock.calls[0] as unknown as [Record<string, Record<string, unknown>>])[0];
    expect(arg.where).toEqual({ boardPairingId: "bp1" });
    expect(arg.create).toMatchObject({ boardPairingId: "bp1", sourceId: "src-1", roundId: "r1" });
    expect(arg.update).toMatchObject({
      sourceId: "src-1",
      status: "FINISHED",
      moveCount: 2,
      whiteClockSec: 59,
      blackClockSec: 58,
      resultTag: "1/2-1/2",
      venueBoard: 7,
    });
  });

  it("numbers team boards across the round's matches as the broadcast feature does", () => {
    expect(venueBoardOf(gameRow())).toBe(3);
    const team = gameRow({ team: true });
    expect(venueBoardOf(team)).toBe(7);
    expect(toView(team, T0).boardNumber).toBe(3);
    expect(pgnOf(team)).toContain('[Round "2.7"]');
  });

  it("writes the PGN with the tournament's tags and clocks", () => {
    const pgn = pgnOf(gameRow({ moves: "e2e4", clocks: "59000", ply: 1 }));
    expect(pgn).toContain('[Event "Open 2026"]');
    expect(pgn).toContain('[Round "2.3"]');
    expect(pgn).toContain('[White "White, Wanda"]');
    expect(pgn).toContain('[TimeControl "60+2"]');
    expect(pgn).toContain("1. e4 { [%clk 0:00:59] }");
  });

  it("bumps the broadcast revision in its own statement", async () => {
    await bumpBroadcastRevision("t1");
    expect(db.tournament.updateMany).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { broadcastRevision: { increment: 1 } },
    });
  });
});

describe("mirror upkeep: pairings deleted, backups restored", () => {
  it("deleteOnlineMirror removes only the ONLINE rows of the rounds that lost their pairing", async () => {
    const tx = { broadcastGame: { deleteMany: vi.fn(async () => ({ count: 1 })) } };
    await deleteOnlineMirror(tx as never, ["r1"]);
    expect(tx.broadcastGame.deleteMany).toHaveBeenCalledWith({
      where: { roundId: { in: ["r1"] }, pairingId: null, boardPairingId: null, source: { kind: "ONLINE" } },
    });
  });

  it("deleteOnlineMirror with no round writes nothing", async () => {
    const tx = { broadcastGame: { deleteMany: vi.fn() } };
    await deleteOnlineMirror(tx as never, []);
    expect(tx.broadcastGame.deleteMany).not.toHaveBeenCalled();
  });

  it("rebuildOnlineMirror writes one mirror row per restored game, in one statement", async () => {
    const individual = gameRow({ id: "g1", status: "FINISHED", result: "WHITE_WIN", finishedAt: at(30) });
    const board = gameRow({ id: "g2", team: true, status: "ABORTED" });
    const tx = {
      onlineGame: { findMany: vi.fn(async () => [individual, board]) },
      broadcastSource: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({ id: "src-new" })) },
      broadcastGame: { createMany: vi.fn(async () => ({ count: 2 })) },
    };
    expect(await rebuildOnlineMirror(tx as never, "t1")).toBe(2);
    expect(tx.onlineGame.findMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" }, include: GAME_INCLUDE });
    const data = (tx.broadcastGame.createMany.mock.calls[0] as unknown as [{ data: Record<string, unknown>[] }])[0].data;
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ sourceId: "src-new", pairingId: individual.pairingId, status: "FINISHED", resultTag: "1-0", lastMoveAt: at(30) });
    expect(data[0]).not.toHaveProperty("boardPairingId");
    // An aborted game is no live game.
    expect(data[1]).toMatchObject({ boardPairingId: "bp1", status: "FINISHED", resultTag: null, lastMoveAt: T0 });
  });

  it("rebuildOnlineMirror without games creates no source and writes nothing", async () => {
    const tx = {
      onlineGame: { findMany: vi.fn(async () => []) },
      broadcastSource: { findFirst: vi.fn(), create: vi.fn() },
      broadcastGame: { createMany: vi.fn() },
    };
    expect(await rebuildOnlineMirror(tx as never, "t1")).toBe(0);
    expect(tx.broadcastSource.create).not.toHaveBeenCalled();
    expect(tx.broadcastGame.createMany).not.toHaveBeenCalled();
  });
});

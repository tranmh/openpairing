import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameRow } from "../store";
import { at, gameRow } from "./game-row";

const world = vi.hoisted(() => ({
  row: null as GameRow | null,
  calls: [] as string[],
}));

vi.mock("@/lib/db", () => {
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      world.calls.push(`lock ${strings.join("?")}`);
      return world.row ? [{ id: world.row.id }] : [];
    }),
    onlineGame: {
      findUnique: vi.fn(async () => world.row),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        world.calls.push("onlineGame.update");
        const { version, ...rest } = data;
        void version;
        world.row = { ...world.row!, ...rest, version: world.row!.version + 1 } as GameRow;
        return world.row;
      }),
    },
    broadcastSource: {
      findFirst: vi.fn(async () => ({ id: "src-online" })),
      create: vi.fn(),
    },
    broadcastGame: {
      upsert: vi.fn(async () => {
        world.calls.push("broadcastGame.upsert");
        return {};
      }),
    },
  };
  return {
    db: {
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => {
        world.calls.push("begin");
        const out = await fn(tx);
        world.calls.push("commit");
        return out;
      }),
      tournament: {
        updateMany: vi.fn(async () => {
          world.calls.push("tournament.updateMany");
          return { count: 1 };
        }),
      },
      __tx: tx,
    },
  };
});

vi.mock("../settle", () => ({
  settleGame: vi.fn(async () => {
    world.calls.push("settle");
    return { status: "written", completed: false };
  }),
}));

import { db } from "@/lib/db";
import { subscribeGame, type GameEvent } from "../hub";
import { controlGame, flagGame, playAction, playMove } from "../play";
import { settleGame } from "../settle";

const tx = (db as unknown as { __tx: { onlineGame: { update: ReturnType<typeof vi.fn> }; broadcastGame: { upsert: ReturnType<typeof vi.fn> } } }).__tx;

let events: GameEvent[];
let unsubscribe: () => void;

beforeEach(() => {
  world.row = gameRow();
  world.calls = [];
  vi.clearAllMocks();
  events = [];
  unsubscribe?.();
  unsubscribe = subscribeGame("g1", (e) => events.push(e));
});

describe("playMove", () => {
  it("writes the move under the game lock, mirrors it, then bumps the revision and publishes", async () => {
    const result = await playMove("g1", "WHITE", "e2e4", at(5));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.moves).toEqual(["e2e4"]);
    expect(result.view.version).toBe(1);
    expect(result.view.whiteMs).toBe(57_000); // 60 s − 5 s + 2 s increment

    expect(world.calls).toEqual([
      "begin",
      'lock SELECT "id" FROM "OnlineGame" WHERE "id" = ? FOR UPDATE',
      "onlineGame.update",
      "broadcastGame.upsert",
      "commit",
      "tournament.updateMany",
    ]);
    const update = tx.onlineGame.update.mock.calls[0][0];
    expect(update.data).toMatchObject({ moves: "e2e4", ply: 1, version: { increment: 1 } });
    const upsert = tx.broadcastGame.upsert.mock.calls[0][0];
    expect(upsert.where).toEqual({ pairingId: "p1" });
    expect(upsert.update).toMatchObject({
      sourceId: "src-online",
      status: "LIVE",
      moveCount: 1,
      venueBoard: 3,
      resultTag: null,
      lastMoveAt: at(5),
    });
    expect(upsert.update.pgn).toContain('[TimeControl "60+2"]');
    expect(events).toEqual([{ type: "game", game: result.view }]);
    expect(settleGame).not.toHaveBeenCalled();
  });

  it("refuses a move out of turn: nothing written, nothing published", async () => {
    const result = await playMove("g1", "BLACK", "e7e5", at(5));
    expect(result).toEqual({ ok: false, code: "NOT_YOUR_TURN" });
    expect(tx.onlineGame.update).not.toHaveBeenCalled();
    expect(db.tournament.updateMany).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("answers GAME_GONE for a missing row", async () => {
    world.row = null;
    expect(await playMove("g1", "WHITE", "e2e4", at(5))).toEqual({ ok: false, code: "GAME_GONE" });
  });

  it("settles a game the move finished, after the publish", async () => {
    world.row = gameRow({ moves: "e2e4 e7e5 f1c4 b8c6 d1h5 g8f6", clocks: "1 1 1 1 1 1", ply: 6 });
    const result = await playMove("g1", "WHITE", "h5f7", at(5));
    expect(result.ok && result.view.termination).toBe("CHECKMATE");
    expect(result.ok && result.view.result).toBe("WHITE_WIN");
    expect(settleGame).toHaveBeenCalledWith("g1");
    expect(world.calls.slice(-2)).toEqual(["tournament.updateMany", "settle"]);
    expect(tx.broadcastGame.upsert.mock.calls[0][0].update).toMatchObject({ status: "FINISHED", resultTag: "1-0" });
  });

  it("keeps the move when the settle fails (the sweeper retries)", async () => {
    vi.mocked(settleGame).mockRejectedValueOnce(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    world.row = gameRow({ moves: "e2e4 e7e5 f1c4 b8c6 d1h5 g8f6", clocks: "1 1 1 1 1 1", ply: 6 });
    const result = await playMove("g1", "WHITE", "h5f7", at(5));
    expect(result.ok).toBe(true);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("playAction / flagGame / controlGame", () => {
  it("resigns and settles", async () => {
    const result = await playAction("g1", "WHITE", "resign", at(3));
    expect(result.ok && result.view.result).toBe("BLACK_WIN");
    expect(settleGame).toHaveBeenCalledWith("g1");
  });

  it("flags a player who never moved as a no-show (forfeit)", async () => {
    const result = await flagGame("g1", at(61));
    expect(result.ok && result.view.termination).toBe("NO_SHOW");
    expect(result.ok && result.view.result).toBe("BLACK_WIN_FORFEIT");
    expect(settleGame).toHaveBeenCalled();
    // No move: lastMoveAt is not written.
    expect(tx.broadcastGame.upsert.mock.calls[0][0].update).not.toHaveProperty("lastMoveAt");
  });

  it("refuses a flag before the deadline", async () => {
    expect(await flagGame("g1", at(30))).toEqual({ ok: false, code: "NOTHING_TO_DO" });
  });

  it("pauses without settling", async () => {
    const result = await controlGame("g1", { action: "pause" }, at(10));
    expect(result.ok && result.view.status).toBe("PAUSED");
    expect(result.ok && result.view.whiteMs).toBe(50_000);
    expect(settleGame).not.toHaveBeenCalled();
  });

  it("aborts without settling; the mirror shows it finished", async () => {
    const result = await controlGame("g1", { action: "abort" }, at(10));
    expect(result.ok && result.view.status).toBe("ABORTED");
    expect(settleGame).not.toHaveBeenCalled();
    expect(tx.broadcastGame.upsert.mock.calls[0][0].update).toMatchObject({ status: "FINISHED", resultTag: null });
  });
});

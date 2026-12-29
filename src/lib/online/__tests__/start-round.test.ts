import { beforeEach, describe, expect, it, vi } from "vitest";
import { spToFen } from "@/lib/chess960/scharnagl";
import { startFenFor } from "../rules";
import { at, T0 } from "./game-row";

type Candidate = {
  id: string;
  result: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  koMatchNumber?: number | null;
  teamPairing?: { koMatchNumber: number | null };
  chess960Sp: number | null;
  onlineGame: { id: string; status: string; settledAt: Date | null } | null;
};

const world = vi.hoisted(() => ({
  roundStatus: "PAIRED" as string | null,
  round: { tournamentId: "t1", chess960Sp: null as number | null } as { tournamentId: string; chess960Sp: number | null } | null,
  tournament: {
    onlinePlay: true,
    onlineBaseMinutes: 15,
    onlineIncrementSeconds: 10,
    chess960: false,
    chess960Mode: "ROUND",
    chess960Sp: null as number | null,
  },
  pairings: [] as Candidate[],
  boards: [] as Candidate[],
  /** The tournament's ACTIVE / PAUSED games, as the busy-player read selects them. */
  running: [] as { pairing: { whitePlayerId: string; blackPlayerId: string | null } | null; boardPairing: { whitePlayerId: string; blackPlayerId: string | null } | null }[],
  calls: [] as string[],
}));

vi.mock("@/lib/db", () => {
  const client = {
    round: { findUnique: vi.fn(async () => world.round) },
    tournament: { findUnique: vi.fn(async () => world.tournament) },
    pairing: {
      findMany: vi.fn(async ({ where }: { where: { id?: string } }) =>
        world.pairings.filter((p) => !where.id || p.id === where.id),
      ),
    },
    boardPairing: {
      findMany: vi.fn(async ({ where }: { where: { id?: string } }) =>
        world.boards.filter((b) => !where.id || b.id === where.id),
      ),
    },
    onlineGame: {
      findMany: vi.fn(async () => world.running),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        world.calls.push(`delete ${where.id}`);
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = (data.pairingId ?? data.boardPairingId) as string;
        world.calls.push(`create ${id}`);
        return { id: `game-${id}`, data };
      }),
    },
  };
  return { db: { ...client, $transaction: vi.fn(async (fn: (t: typeof client) => unknown) => fn(client)) } };
});
vi.mock("@/lib/rounds/lock", () => ({
  lockRound: vi.fn(async () => {
    world.calls.push("lockRound");
    return world.roundStatus;
  }),
}));
vi.mock("../mirror", () => ({
  mirrorGame: vi.fn(async () => {
    world.calls.push("mirror");
  }),
  bumpBroadcastRevision: vi.fn(async () => {
    world.calls.push("bump");
  }),
}));
vi.mock("../hub", () => ({ publishGame: vi.fn() }));
vi.mock("../store", async () => {
  const actual = await vi.importActual<typeof import("../store")>("../store");
  return { ...actual, toView: vi.fn(() => ({})) };
});

import { db } from "@/lib/db";
import { publishGame } from "../hub";
import { bumpBroadcastRevision } from "../mirror";
import { countStartable, startOnlineGames } from "../start-round";

const create = () => vi.mocked(db.onlineGame.create);

const pairing = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  result: "NOT_PLAYED",
  whitePlayerId: `w-${id}`,
  blackPlayerId: `b-${id}`,
  chess960Sp: null,
  onlineGame: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  world.roundStatus = "PAIRED";
  world.round = { tournamentId: "t1", chess960Sp: null };
  world.tournament = { ...world.tournament, onlinePlay: true, chess960: false, chess960Mode: "ROUND", chess960Sp: null };
  world.pairings = [];
  world.boards = [];
  world.running = [];
  world.calls = [];
});

const start = (only?: { pairingId?: string; boardPairingId?: string }) =>
  startOnlineGames({ tournamentId: "t1", roundId: "r1", only, now: T0 });

describe("startOnlineGames", () => {
  it("starts one game per playable pairing: skips byes, results and running games", async () => {
    world.pairings = [
      pairing("p1"),
      pairing("p2", { blackPlayerId: null, result: "BYE" }),
      pairing("p3", { result: "DRAW" }),
      pairing("p4", { onlineGame: { id: "g4", status: "ACTIVE", settledAt: null } }),
      pairing("p5", { onlineGame: { id: "g5", status: "FINISHED", settledAt: null } }),
    ];
    expect(await start()).toEqual({ ok: true, started: 1 });
    expect(world.calls).toEqual(["lockRound", "create p1", "mirror", "bump"]);
    const data = create().mock.calls[0][0].data;
    expect(data).toMatchObject({
      tournamentId: "t1",
      roundId: "r1",
      pairingId: "p1",
      status: "ACTIVE",
      startFen: startFenFor(null),
      whiteMs: 900_000,
      blackMs: 900_000,
      incrementMs: 10_000,
      turnStartedAt: T0,
      deadlineAt: at(900),
    });
    expect(publishGame).toHaveBeenCalledTimes(1);
  });

  it("replaces an aborted game (deleted first) and a finished, settled one", async () => {
    world.pairings = [
      pairing("p1", { onlineGame: { id: "old1", status: "ABORTED", settledAt: null } }),
      pairing("p2", { onlineGame: { id: "old2", status: "FINISHED", settledAt: T0 } }),
    ];
    expect(await start()).toEqual({ ok: true, started: 2 });
    expect(world.calls).toEqual(["lockRound", "delete old1", "create p1", "mirror", "delete old2", "create p2", "mirror", "bump"]);
  });

  it("starts team boards", async () => {
    world.boards = [pairing("bp1"), pairing("bp2", { blackPlayerId: null, result: "WHITE_WIN_FORFEIT" })];
    expect(await start()).toEqual({ ok: true, started: 1 });
    expect(create().mock.calls[0][0].data).toMatchObject({ boardPairingId: "bp1" });
  });

  it("restarts only the named board", async () => {
    world.pairings = [pairing("p1"), pairing("p2")];
    world.boards = [pairing("bp1")];
    expect(await start({ pairingId: "p2" })).toEqual({ ok: true, started: 1 });
    expect(create().mock.calls[0][0].data).toMatchObject({ pairingId: "p2" });
    expect(db.boardPairing.findMany).not.toHaveBeenCalled();
  });

  it("uses the Chess960 position of the tournament's mode", async () => {
    world.tournament = { ...world.tournament, chess960: true, chess960Mode: "GAME" };
    world.pairings = [pairing("p1", { chess960Sp: 0 })];
    await start();
    expect(create().mock.calls[0][0].data).toMatchObject({ startFen: spToFen(0), currentFen: spToFen(0) });

    vi.clearAllMocks();
    world.tournament = { ...world.tournament, chess960Mode: "ROUND" };
    world.round = { tournamentId: "t1", chess960Sp: 959 };
    await start();
    expect(create().mock.calls[0][0].data).toMatchObject({ startFen: spToFen(959) });
  });

  it("refuses without online play, an unstartable round and a gone round", async () => {
    world.pairings = [pairing("p1")];
    world.tournament = { ...world.tournament, onlinePlay: false };
    expect(await start()).toEqual({ ok: false, code: "ONLINE_PLAY_OFF" });
    world.tournament = { ...world.tournament, onlinePlay: true };
    world.roundStatus = "PENDING";
    expect(await start()).toEqual({ ok: false, code: "ROUND_NOT_STARTABLE" });
    world.roundStatus = "COMPLETED";
    expect(await start()).toEqual({ ok: false, code: "ROUND_NOT_STARTABLE" });
    world.roundStatus = null;
    expect(await start()).toEqual({ ok: false, code: "ROUND_GONE" });
    world.roundStatus = "PAIRED";
    world.round = { tournamentId: "other", chess960Sp: null };
    expect(await start()).toEqual({ ok: false, code: "ROUND_GONE" });
    expect(create()).not.toHaveBeenCalled();
    expect(bumpBroadcastRevision).not.toHaveBeenCalled();
  });

  it("does not bump the revision when nothing started", async () => {
    world.pairings = [pairing("p1", { result: "DRAW" })];
    expect(await start()).toEqual({ ok: true, started: 0 });
    expect(bumpBroadcastRevision).not.toHaveBeenCalled();
  });
});

describe("countStartable", () => {
  it("counts pairings and boards the start would (re)start", async () => {
    world.pairings = [pairing("p1"), pairing("p2", { onlineGame: { id: "g", status: "PAUSED", settledAt: null } })];
    world.boards = [pairing("bp1", { onlineGame: { id: "g2", status: "ABORTED", settledAt: null } })];
    expect(await countStartable("t1", "r1")).toBe(2);
  });

  it("applies the one-game-per-player rule of the start", async () => {
    world.pairings = [
      pairing("g1", { whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: 1 }),
      pairing("g2", { whitePlayerId: "B", blackPlayerId: "A", koMatchNumber: 2 }),
      pairing("x", { whitePlayerId: "C", blackPlayerId: "D" }),
    ];
    world.running = [{ pairing: { whitePlayerId: "D", blackPlayerId: "E" }, boardPairing: null }];
    expect(await countStartable("t1", "r1")).toBe(1);
    expect(db.onlineGame.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1", status: { in: ["ACTIVE", "PAUSED"] } } }),
    );
  });
});

describe("one game at a time per player", () => {
  const match = (over: { result?: string; game?: { id: string; status: string; settledAt: Date | null } | null } = {}) => [
    pairing("m1g1", { whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: 1, result: over.result ?? "NOT_PLAYED", onlineGame: over.game ?? null }),
    pairing("m1g2", { whitePlayerId: "B", blackPlayerId: "A", koMatchNumber: 2 }),
    pairing("m1g3", { whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: 3 }),
  ];

  it("knockout with several games per match: starts game 1 of every match only", async () => {
    // Rows come back by board (a match's games are consecutive boards); game order wins.
    world.pairings = [
      ...match(),
      pairing("m2g1", { whitePlayerId: "C", blackPlayerId: "D", koMatchNumber: 1 }),
      pairing("m2g2", { whitePlayerId: "D", blackPlayerId: "C", koMatchNumber: 2 }),
    ];
    expect(await start()).toEqual({ ok: true, started: 2 });
    expect(create().mock.calls.map((c) => c[0].data.pairingId)).toEqual(["m1g1", "m2g1"]);
  });

  it("orders by game of the match before the board", async () => {
    world.pairings = [
      pairing("late", { whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: 2 }),
      pairing("first", { whitePlayerId: "B", blackPlayerId: "A", koMatchNumber: 1 }),
    ];
    expect(await start()).toEqual({ ok: true, started: 1 });
    expect(create().mock.calls[0][0].data).toMatchObject({ pairingId: "first" });
  });

  it("the next game once the previous one has its result", async () => {
    world.pairings = match({ result: "WHITE_WIN", game: { id: "old", status: "FINISHED", settledAt: T0 } });
    expect(await countStartable("t1", "r1")).toBe(1);
    expect(await start()).toEqual({ ok: true, started: 1 });
    expect(create().mock.calls[0][0].data).toMatchObject({ pairingId: "m1g2" });
  });

  it("a player still playing (ACTIVE / PAUSED, this or another round) gets no second board", async () => {
    world.pairings = match({ game: { id: "g", status: "PAUSED", settledAt: null } });
    world.running = [{ pairing: { whitePlayerId: "A", blackPlayerId: "B" }, boardPairing: null }];
    expect(await countStartable("t1", "r1")).toBe(0);
    expect(await start()).toEqual({ ok: true, started: 0 });

    world.pairings = [pairing("p1", { whitePlayerId: "X", blackPlayerId: "Y" }), pairing("p2")];
    world.running = [{ pairing: null, boardPairing: { whitePlayerId: "Q", blackPlayerId: "Y" } }];
    expect(await start()).toEqual({ ok: true, started: 1 });
    expect(create().mock.calls.at(-1)?.[0].data).toMatchObject({ pairingId: "p2" });
  });

  it("a later game of a decided match stays startable (the arbiter's call)", async () => {
    // 2–0 in a best-of-three: game 3 is still a NOT_PLAYED row without a game.
    world.pairings = [
      pairing("m1g1", { whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: 1, result: "WHITE_WIN" }),
      pairing("m1g2", { whitePlayerId: "B", blackPlayerId: "A", koMatchNumber: 2, result: "BLACK_WIN" }),
      pairing("m1g3", { whitePlayerId: "A", blackPlayerId: "B", koMatchNumber: 3 }),
    ];
    expect(await countStartable("t1", "r1")).toBe(1);
  });

  it("team boards: match order, the tiebreak team matches one after the other", async () => {
    world.boards = [
      pairing("tb1-1", { whitePlayerId: "A", blackPlayerId: "B", teamPairing: { koMatchNumber: 1 } }),
      pairing("tb1-2", { whitePlayerId: "C", blackPlayerId: "D", teamPairing: { koMatchNumber: 1 } }),
      pairing("tb2-1", { whitePlayerId: "B", blackPlayerId: "A", teamPairing: { koMatchNumber: 2 } }),
      pairing("tb2-2", { whitePlayerId: "D", blackPlayerId: "C", teamPairing: { koMatchNumber: 2 } }),
    ];
    expect(await start()).toEqual({ ok: true, started: 2 });
    expect(create().mock.calls.map((c) => c[0].data.boardPairingId)).toEqual(["tb1-1", "tb1-2"]);
  });

  it("the restart of one board follows the same rule", async () => {
    world.pairings = [pairing("p1", { whitePlayerId: "A", blackPlayerId: "B", onlineGame: { id: "old", status: "ABORTED", settledAt: null } })];
    world.running = [{ pairing: { whitePlayerId: "B", blackPlayerId: "Z" }, boardPairing: null }];
    expect(await start({ pairingId: "p1" })).toEqual({ ok: true, started: 0 });
    expect(create()).not.toHaveBeenCalled();
    world.running = [];
    expect(await start({ pairingId: "p1" })).toEqual({ ok: true, started: 1 });
  });
});

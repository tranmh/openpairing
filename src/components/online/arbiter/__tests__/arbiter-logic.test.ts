import { describe, expect, it } from "vitest";
import { gameView } from "../../__tests__/fixtures";
import {
  awaitsSettle,
  controlsFor,
  defaultRound,
  gamesOfRound,
  livePosition,
  mergeGame,
  mergeOverview,
  msToInput,
  needsRefetch,
  parseClockInput,
  roundCounts,
  roundNumbers,
  type ArbiterGame,
} from "../arbiter-logic";

const game = (over: Partial<ArbiterGame> = {}): ArbiterGame => ({ ...gameView(), settled: false, ...over });

describe("mergeGame", () => {
  it("replaces a game with a newer version and keeps its settled flag", () => {
    const games = [game({ id: "a", settled: true }), game({ id: "b" })];
    const next = mergeGame(games, gameView({ id: "a", version: 2, moves: ["e2e4"] }));
    expect(next[0]).toMatchObject({ id: "a", version: 2, moves: ["e2e4"], settled: true });
    expect(next[1]).toBe(games[1]);
  });

  it("ignores an older or equal version", () => {
    const games = [game({ id: "a", version: 3 })];
    expect(mergeGame(games, gameView({ id: "a", version: 3, moves: ["e2e4"] }))).toBe(games);
    expect(mergeGame(games, gameView({ id: "a", version: 2 }))).toBe(games);
  });

  it("adds a game it does not hold, not settled", () => {
    const next = mergeGame([], gameView({ id: "n" }));
    expect(next).toEqual([{ ...gameView({ id: "n" }), settled: false }]);
  });

  it("takes the settled flag when the incoming view carries one", () => {
    const next = mergeGame([game({ id: "a" })], { ...gameView({ id: "a", version: 2 }), settled: true });
    expect(next[0].settled).toBe(true);
  });
});

describe("mergeOverview", () => {
  it("takes the read list, keeps a newer held view, drops games no longer listed", () => {
    const held = [game({ id: "a", version: 5, status: "PAUSED" }), game({ id: "gone" }), game({ id: "b", version: 1 })];
    const fetched = [game({ id: "a", version: 4 }), game({ id: "b", version: 2, settled: true }), game({ id: "new" })];
    const next = mergeOverview(held, fetched);
    expect(next.map((g) => [g.id, g.version])).toEqual([
      ["a", 5],
      ["b", 2],
      ["new", 1],
    ]);
    expect(next[0].status).toBe("PAUSED");
    expect(next[1].settled).toBe(true);
  });
});

describe("needsRefetch", () => {
  const held = [game({ id: "a", version: 2 })];
  it("re-reads on a gap, an unknown game, and a game that just ended", () => {
    expect(needsRefetch(held, gameView({ id: "a", version: 4 }))).toBe(true);
    expect(needsRefetch(held, gameView({ id: "x" }))).toBe(true);
    expect(needsRefetch(held, gameView({ id: "a", version: 3, status: "FINISHED", result: "DRAW" }))).toBe(true);
  });
  it("does not for the next move or a late echo", () => {
    expect(needsRefetch(held, gameView({ id: "a", version: 3, moves: ["e2e4"] }))).toBe(false);
    expect(needsRefetch(held, gameView({ id: "a", version: 2 }))).toBe(false);
  });
});

describe("rounds", () => {
  const rounds = [
    { roundNumber: 1, status: "COMPLETED", startable: 0 },
    { roundNumber: 2, status: "PAIRED", startable: 4 },
    { roundNumber: 3, status: "PENDING", startable: 0 },
  ];

  it("groups a round's games by board", () => {
    const games = [game({ id: "b3", boardNumber: 3, roundNumber: 2 }), game({ id: "r1", roundNumber: 1 }), game({ id: "b1", boardNumber: 1, roundNumber: 2 })];
    expect(gamesOfRound(games, 2).map((g) => g.id)).toEqual(["b1", "b3"]);
  });

  it("defaults to the latest round with games, else the latest startable, else the latest", () => {
    expect(defaultRound(rounds, [game({ roundNumber: 1 })])).toBe(1);
    expect(defaultRound(rounds, [])).toBe(2);
    expect(defaultRound([{ roundNumber: 5, status: "COMPLETED", startable: 0 }], [])).toBe(5);
    expect(defaultRound([], [])).toBeNull();
  });

  it("offers every round and every round with games, ascending", () => {
    expect(roundNumbers(rounds.slice(1), [game({ roundNumber: 1 })])).toEqual([1, 2, 3]);
  });

  it("counts the games by status and the boards not started", () => {
    const games = [
      game({ status: "ACTIVE" }),
      game({ status: "ACTIVE" }),
      game({ status: "PAUSED" }),
      game({ status: "FINISHED" }),
      game({ status: "ABORTED" }),
    ];
    expect(roundCounts(games, { roundNumber: 2, status: "IN_PROGRESS", startable: 3 })).toEqual({
      running: 2,
      paused: 1,
      finished: 1,
      aborted: 1,
      notStarted: 2,
    });
    expect(roundCounts([], undefined).notStarted).toBe(0);
  });
});

describe("controlsFor", () => {
  it("offers pause and the live controls for a running game", () => {
    expect(controlsFor(game({ status: "ACTIVE" }), false)).toEqual({
      pause: true,
      resume: false,
      setClocks: true,
      adjudicate: true,
      abort: true,
      restart: false,
    });
  });
  it("offers resume for a paused game", () => {
    const c = controlsFor(game({ status: "PAUSED" }), false);
    expect(c.resume).toBe(true);
    expect(c.pause).toBe(false);
    expect(c.setClocks).toBe(true);
  });
  it("offers restart only for an aborted game or a finished, settled one", () => {
    expect(controlsFor(game({ status: "ABORTED" }), false)).toMatchObject({ restart: true, abort: false, adjudicate: false });
    expect(controlsFor(game({ status: "FINISHED", settled: true }), false).restart).toBe(true);
    expect(controlsFor(game({ status: "FINISHED", settled: false }), false).restart).toBe(false);
  });
  it("offers nothing to a read-only viewer", () => {
    expect(Object.values(controlsFor(game({ status: "ACTIVE" }), true)).some(Boolean)).toBe(false);
  });
});

describe("awaitsSettle", () => {
  it("is a finished game not settled", () => {
    expect(awaitsSettle(game({ status: "FINISHED" }))).toBe(true);
    expect(awaitsSettle(game({ status: "FINISHED", settled: true }))).toBe(false);
    expect(awaitsSettle(game({ status: "ABORTED" }))).toBe(false);
  });
});

describe("livePosition", () => {
  it("is the start position before a move", () => {
    const view = gameView();
    expect(livePosition(view)).toEqual({ fen: view.startFen, lastMove: [] });
  });
  it("is the position after the last move, with its squares", () => {
    const pos = livePosition(gameView({ moves: ["e2e4", "e7e5"] }));
    expect(pos.fen.split(" ")[0]).toBe("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR");
    expect(pos.lastMove).toEqual(["e7", "e5"]);
  });
});

describe("clock inputs", () => {
  it("formats milliseconds as m:ss", () => {
    expect(msToInput(750_400)).toBe("12:30");
    expect(msToInput(5_000)).toBe("0:05");
    expect(msToInput(-1)).toBe("0:00");
  });
  it("parses m:ss and bare minutes", () => {
    expect(parseClockInput("12:30")).toBe(750_000);
    expect(parseClockInput(" 5 ")).toBe(300_000);
    expect(parseClockInput("0:00")).toBe(0);
    expect(parseClockInput("1440:00")).toBe(86_400_000);
  });
  it("refuses anything else", () => {
    for (const bad of ["", "abc", "12:60", "12:5", "-1:00", "1:00:00", "1440:01"]) {
      expect(parseClockInput(bad), bad).toBeNull();
    }
  });
});

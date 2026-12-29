import { describe, it, expect } from "vitest";
import type { Prisma, RoundStatus } from "@/generated/prisma/client";
import type { LineupTeamPairing, ResultValidationError } from "@/lib/results/validate";
import { editLineupTx, lineupRefusal } from "../lineup";

/** A transaction double: the round lock answers `locked`, `teamPairing.findMany` answers `matches`. */
function mockTx(locked: RoundStatus | null, matches: unknown[] = []) {
  const calls: string[] = [];
  const tx = new Proxy(
    {},
    {
      get: (_t, model: string) =>
        model === "$queryRaw"
          ? async () => {
              calls.push("lock");
              return locked === null ? [] : [{ status: locked }];
            }
          : new Proxy(
              {},
              {
                get: (_m, method: string) => async (arg: unknown) => {
                  calls.push(`${model}.${method} ${JSON.stringify(arg)}`);
                  return model === "teamPairing" && method === "findMany" ? matches : undefined;
                },
              },
            ),
    },
  ) as unknown as Prisma.TransactionClient;
  return { tx, calls };
}

/** One match: board 3 (b3) without a result, board 4 (b4) with one. */
const MATCH: LineupTeamPairing & { id: string; awayTeamId: string } = {
  id: "tp1",
  awayTeamId: "away",
  boardPairings: [
    { id: "b3", boardNumber: 3, result: "NOT_PLAYED", whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
    { id: "b4", boardNumber: 4, result: "DRAW", whitePlayerId: "a2", blackPlayerId: "h2", whiteIsHome: false },
  ],
  homeTeam: { members: [{ playerId: "h1" }, { playerId: "h2" }, { playerId: "h3" }] },
  awayTeam: { members: [{ playerId: "a1" }, { playerId: "a2" }, { playerId: "a3" }] },
};

describe("lineupRefusal", () => {
  const after: ResultValidationError = { code: "cannotChangeLineupAfterResult" };

  it("a board with a result: the LINEUP_AFTER_RESULT block naming the board", () => {
    const updates = [{ boardPairingId: "b4", whitePlayerId: "a3", blackPlayerId: "h2" }];
    expect(lineupRefusal(after, [MATCH], updates, 5)).toEqual({
      ok: false,
      code: "BLOCKED",
      block: {
        code: "LINEUP_AFTER_RESULT",
        error: { ns: "tournamentApi", key: "cannotChangeLineupAfterResult" },
        params: { board: 4 },
        workaroundParams: { enterResults: { roundNumber: 5 } },
      },
    });
  });

  it('no board found: the block names "?"', () => {
    const out = lineupRefusal(after, [], [{ boardPairingId: "bX", whitePlayerId: "x", blackPlayerId: "y" }], 2);
    expect(out).toMatchObject({ code: "BLOCKED", block: { params: { board: "?" } } });
  });

  it.each<ResultValidationError>([
    { code: "boardPairingNotInRound", params: { boardPairingId: "bX" } },
    { code: "playerNotInHomeTeam", params: { playerId: "p" } },
    { code: "playerNotInAwayTeam", params: { playerId: "p" } },
    { code: "duplicatePlayerOnBoards" },
  ])("every other lineup error stays INVALID ($code)", (err) => {
    expect(lineupRefusal(err, [MATCH], [], 1)).toEqual({ ok: false, code: "INVALID", error: err });
  });
});

describe("editLineupTx", () => {
  const READ =
    'teamPairing.findMany {"where":{"roundId":"r1"},"include":{"boardPairings":{"include":{"onlineGame":{"select":{"status":true}}}},' +
    '"homeTeam":{"include":{"members":{"select":{"playerId":true}}}},' +
    '"awayTeam":{"include":{"members":{"select":{"playerId":true}}}}}}';

  it.each<[RoundStatus | null, string]>([
    [null, "ROUND_GONE"],
    ["COMPLETED", "ROUND_COMPLETED"],
  ])("a round %s under the lock refuses before any other statement", async (status, code) => {
    const m = mockTx(status, [MATCH]);
    const out = await editLineupTx(m.tx, { roundId: "r1", roundNumber: 1, boardPlayerUpdates: [] });
    expect(out).toEqual({ ok: false, code });
    expect(m.calls).toEqual(["lock"]);
  });

  it("lock, boards as locked, one update per board", async () => {
    const m = mockTx("PAIRED", [MATCH]);
    const updates = [{ boardPairingId: "b3", whitePlayerId: "h3", blackPlayerId: "a3" }];
    expect(await editLineupTx(m.tx, { roundId: "r1", roundNumber: 1, boardPlayerUpdates: updates })).toEqual({
      ok: true,
    });
    expect(m.calls).toEqual([
      "lock",
      READ,
      'boardPairing.update {"where":{"id":"b3"},"data":{"whitePlayerId":"h3","blackPlayerId":"a3"}}',
    ]);
  });

  it("a result entered while the edit waited: the block, nothing written", async () => {
    const m = mockTx("IN_PROGRESS", [MATCH]);
    const updates = [{ boardPairingId: "b4", whitePlayerId: "a3", blackPlayerId: "h2" }];
    const out = await editLineupTx(m.tx, { roundId: "r1", roundNumber: 3, boardPlayerUpdates: updates });
    expect(out).toMatchObject({ ok: false, code: "BLOCKED", block: { code: "LINEUP_AFTER_RESULT", params: { board: 4 } } });
    expect(m.calls).toEqual(["lock", READ]);
  });

  it("another lineup error under the lock: INVALID, nothing written", async () => {
    const m = mockTx("PAIRED", [MATCH]);
    const updates = [{ boardPairingId: "b3", whitePlayerId: "a1", blackPlayerId: "a3" }];
    const out = await editLineupTx(m.tx, { roundId: "r1", roundNumber: 1, boardPlayerUpdates: updates });
    expect(out).toEqual({ ok: false, code: "INVALID", error: { code: "playerNotInHomeTeam", params: { playerId: "a1" } } });
    expect(m.calls).toEqual(["lock", READ]);
  });

  it("a game played online started on the board while the edit waited: the block, nothing written", async () => {
    const started = {
      ...MATCH,
      boardPairings: MATCH.boardPairings.map((b) => (b.id === "b3" ? { ...b, onlineGame: { status: "ACTIVE" } } : b)),
    };
    const m = mockTx("IN_PROGRESS", [started]);
    const updates = [{ boardPairingId: "b3", whitePlayerId: "h3", blackPlayerId: "a3" }];
    const out = await editLineupTx(m.tx, { roundId: "r1", roundNumber: 3, boardPlayerUpdates: updates });
    expect(out).toMatchObject({ ok: false, code: "BLOCKED", block: { code: "LINEUP_AFTER_RESULT", params: { board: 3 } } });
    expect(m.calls).toEqual(["lock", READ]);
  });
});

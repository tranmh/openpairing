/**
 * Arbiter cases: the writers of missed-round byes (late-entry/apply.ts) —
 * the rows they write into COMPLETED rounds, decided under the round lock.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/rounds/lock", () => ({ lockRounds: vi.fn(async () => undefined) }));

import { lockRounds } from "@/lib/rounds/lock";
import {
  LateEntryConflict,
  applyMissedRounds,
  applyTeamMissedRounds,
  insertLateEntryByes,
  isLateEntryConflict,
  lockMissedRounds,
} from "../apply";

type Row = { id: string; roundId: string; blackPlayerId: string | null; result: string };

function makeTx(opts: {
  rounds: { id: string; roundNumber: number; status: string }[];
  rows?: Row[];
  lastBoard?: Record<string, number>;
  teamRows?: { id: string; roundId: string; awayTeamId: string | null }[];
  lastMatch?: Record<string, number>;
}) {
  return {
    round: { findMany: vi.fn(async () => opts.rounds) },
    pairing: {
      findMany: vi.fn(async () => opts.rows ?? []),
      aggregate: vi.fn(async ({ where }: { where: { roundId: string } }) => ({
        _max: { boardNumber: opts.lastBoard?.[where.roundId] ?? null },
      })),
      create: vi.fn(async () => undefined),
      update: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    },
    teamPairing: {
      findMany: vi.fn(async () => opts.teamRows ?? []),
      aggregate: vi.fn(async ({ where }: { where: { roundId: string } }) => ({
        _max: { matchNumber: opts.lastMatch?.[where.roundId] ?? null },
      })),
      create: vi.fn(async () => ({ id: "tp-new" })),
      delete: vi.fn(async () => undefined),
    },
    boardPairing: { create: vi.fn(async () => undefined), deleteMany: vi.fn(async () => undefined) },
  };
}

const done = (n: number) => ({ id: `r${n}`, roundNumber: n, status: "COMPLETED" });
const data = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.map((c) => (c[0] as { data: unknown }).data);

beforeEach(() => vi.clearAllMocks());

describe("individual missed rounds", () => {
  it("late entry in round 4: three byes, each after that round's last board", async () => {
    const tx = makeTx({ rounds: [done(1), done(2), done(3)], lastBoard: { r1: 10, r2: 10, r3: 11 } });
    await insertLateEntryByes(tx as never, {
      tournamentId: "t",
      playerId: "late",
      missedRounds: [
        { roundNumber: 3, result: "ZERO_POINT_BYE" },
        { roundNumber: 1, result: "HALF_POINT_BYE" },
        { roundNumber: 2, result: "BYE" },
      ],
    });
    expect(data(tx.pairing.create)).toEqual([
      { roundId: "r1", boardNumber: 11, whitePlayerId: "late", blackPlayerId: null, result: "HALF_POINT_BYE" },
      { roundId: "r2", boardNumber: 11, whitePlayerId: "late", blackPlayerId: null, result: "BYE" },
      { roundId: "r3", boardNumber: 12, whitePlayerId: "late", blackPlayerId: null, result: "ZERO_POINT_BYE" },
    ]);
  });

  it("the change list is sorted by round, whatever the request order", async () => {
    const tx = makeTx({ rounds: [done(1), done(2)] });
    const changes = await insertLateEntryByes(tx as never, {
      tournamentId: "t",
      playerId: "p",
      missedRounds: [
        { roundNumber: 2, result: "BYE" },
        { roundNumber: 1, result: "BYE" },
      ],
    });
    expect(changes.map((c) => c.roundNumber)).toEqual([1, 2]);
  });

  it("removing a bye that does not exist is no change and no write", async () => {
    const tx = makeTx({ rounds: [done(1)] });
    expect(await applyMissedRounds(tx as never, { tournamentId: "t", playerId: "p", changes: [{ roundNumber: 1, result: null }] })).toEqual([]);
    expect(tx.pairing.delete).not.toHaveBeenCalled();
    expect(tx.pairing.create).not.toHaveBeenCalled();
  });

  it("a pairing-allocated full bye (odd number of players) can be turned into a half bye", async () => {
    const tx = makeTx({ rounds: [done(2)], rows: [{ id: "x", roundId: "r2", blackPlayerId: null, result: "BYE" }] });
    const changes = await applyMissedRounds(tx as never, {
      tournamentId: "t",
      playerId: "p",
      changes: [{ roundNumber: 2, result: "HALF_POINT_BYE" }],
    });
    expect(tx.pairing.update).toHaveBeenCalledWith({ where: { id: "x" }, data: { result: "HALF_POINT_BYE" } });
    expect(changes).toEqual([{ roundNumber: 2, before: "BYE", after: "HALF_POINT_BYE" }]);
  });

  it("a game found in the second of two rounds refuses with that round's number", async () => {
    const tx = makeTx({
      rounds: [done(1), done(2)],
      rows: [{ id: "g", roundId: "r2", blackPlayerId: "opp", result: "WHITE_WINS" }],
    });
    const err = await applyMissedRounds(tx as never, {
      tournamentId: "t",
      playerId: "p",
      changes: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 2, result: "BYE" },
      ],
    }).catch((e) => e);
    expect(isLateEntryConflict(err)).toBe(true);
    expect(err).toMatchObject({ key: "missedRoundHasGame", params: { round: 2 } });
  });

  it("the player as BLACK in a game is a game too (the read covers both colours)", async () => {
    const tx = makeTx({ rounds: [done(1)], rows: [{ id: "g", roundId: "r1", blackPlayerId: "p", result: "DRAW" }] });
    await expect(
      applyMissedRounds(tx as never, { tournamentId: "t", playerId: "p", changes: [{ roundNumber: 1, result: "BYE" }] }),
    ).rejects.toMatchObject({ key: "missedRoundHasGame" });
    expect(tx.pairing.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ OR: [{ whitePlayerId: "p" }, { blackPlayerId: "p" }] }) }),
    );
  });

  it("onlyEmptyRounds: a returning player's own game is kept, no refusal", async () => {
    const tx = makeTx({
      rounds: [done(1), done(2)],
      rows: [{ id: "g", roundId: "r1", blackPlayerId: "opp", result: "DRAW" }],
      lastBoard: { r2: 3 },
    });
    const changes = await applyMissedRounds(tx as never, {
      tournamentId: "t",
      playerId: "p",
      onlyEmptyRounds: true,
      changes: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(changes).toEqual([{ roundNumber: 2, before: null, after: "ZERO_POINT_BYE" }]);
    expect(data(tx.pairing.create)).toEqual([
      { roundId: "r2", boardNumber: 4, whitePlayerId: "p", blackPlayerId: null, result: "ZERO_POINT_BYE" },
    ]);
  });

  it.each(["PAIRED", "IN_PROGRESS", "PENDING"])("a round %s under the lock refuses before any read of rows", async (status) => {
    const tx = makeTx({ rounds: [done(1), { id: "r2", roundNumber: 2, status }] });
    await expect(
      insertLateEntryByes(tx as never, {
        tournamentId: "t",
        playerId: "p",
        missedRounds: [
          { roundNumber: 1, result: "BYE" },
          { roundNumber: 2, result: "BYE" },
        ],
      }),
    ).rejects.toMatchObject({ key: "missedRoundNotCompleted", params: { round: 2 } });
    expect(tx.pairing.findMany).not.toHaveBeenCalled();
  });
});

describe("lockMissedRounds / LateEntryConflict", () => {
  it("no rounds: no read, no lock", async () => {
    const tx = makeTx({ rounds: [] });
    await lockMissedRounds(tx as never, "t", []);
    expect(tx.round.findMany).not.toHaveBeenCalled();
    expect(lockRounds).not.toHaveBeenCalled();
  });

  it("locks the ids of exactly the named rounds of this tournament", async () => {
    const tx = makeTx({ rounds: [done(2), done(5)] });
    await lockMissedRounds(tx as never, "t9", [5, 2]);
    expect(tx.round.findMany).toHaveBeenCalledWith({ where: { tournamentId: "t9", roundNumber: { in: [5, 2] } }, select: { id: true } });
    expect(vi.mocked(lockRounds).mock.calls[0][1]).toEqual(["r2", "r5"]);
  });

  it("isLateEntryConflict: true for the class, false for other errors and non-errors", () => {
    expect(isLateEntryConflict(new LateEntryConflict("missedRoundDuplicate", { round: 1 }))).toBe(true);
    expect(isLateEntryConflict(new Error("LateEntryConflict: x"))).toBe(false);
    expect(isLateEntryConflict({ name: "LateEntryConflict" })).toBe(false);
    expect(isLateEntryConflict(null)).toBe(false);
  });
});

describe("team missed rounds", () => {
  const lineup = [
    { playerId: "m1", boardNumber: 1 },
    { playerId: "m2", boardNumber: 2 },
    { playerId: "m3", boardNumber: 3 },
    { playerId: "m4", boardNumber: 4 },
    { playerId: "m5", boardNumber: 5 },
  ];

  it.each([
    [1, 4, "BYE"],
    [0.5, 2, "HALF_POINT_BYE"],
    [0, 0, "ZERO_POINT_BYE"],
  ] as const)("bye value %s on 4 boards: home score %s, each board %s", async (pointsForBye, homeScore, boardResult) => {
    const tx = makeTx({ rounds: [done(1)] });
    await applyTeamMissedRounds(tx as never, {
      tournament: { id: "t", boardCount: 4, pointsForBye },
      teamId: "T",
      lineup,
      changes: [{ roundNumber: 1, result: "BYE" }],
    });
    expect(data(tx.teamPairing.create)[0]).toMatchObject({ homeScore, awayScore: 0, awayTeamId: null });
    const boards = data(tx.boardPairing.create) as { result: string; boardNumber: number; whitePlayerId: string }[];
    expect(boards.map((b) => b.boardNumber)).toEqual([1, 2, 3, 4]);
    expect(boards.every((b) => b.result === boardResult)).toBe(true);
  });

  it("the reserve (board 5) is not seated on a 4-board bye", async () => {
    const tx = makeTx({ rounds: [done(1)] });
    await applyTeamMissedRounds(tx as never, {
      tournament: { id: "t", boardCount: 4, pointsForBye: 1 },
      teamId: "T",
      lineup,
      changes: [{ roundNumber: 1, result: "BYE" }],
    });
    expect((data(tx.boardPairing.create) as { whitePlayerId: string }[]).map((b) => b.whitePlayerId)).toEqual(["m1", "m2", "m3", "m4"]);
  });

  it("a team with nobody seatable still gets its match row (no board rows)", async () => {
    const tx = makeTx({ rounds: [done(1)] });
    await applyTeamMissedRounds(tx as never, {
      tournament: { id: "t", boardCount: 4, pointsForBye: 1 },
      teamId: "T",
      lineup: [{ playerId: "w", boardNumber: 1, active: false }],
      changes: [{ roundNumber: 1, result: "BYE" }],
    });
    expect(tx.teamPairing.create).toHaveBeenCalledTimes(1);
    expect(tx.boardPairing.create).not.toHaveBeenCalled();
  });

  it("the team bye is numbered after the round's matches; the first match of an empty round is 1", async () => {
    const tx = makeTx({ rounds: [done(1), done(2)], lastMatch: { r1: 6 } });
    await applyTeamMissedRounds(tx as never, {
      tournament: { id: "t", boardCount: 2, pointsForBye: 1 },
      teamId: "T",
      lineup,
      changes: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 2, result: "BYE" },
      ],
    });
    expect((data(tx.teamPairing.create) as { matchNumber: number }[]).map((d) => d.matchNumber)).toEqual([7, 1]);
  });

  it.each([
    ["an existing bye asked again", [{ id: "tp", roundId: "r1", awayTeamId: null }], "BYE"],
    ["no row, zero-point asked", [], "ZERO_POINT_BYE"],
    ["no row, removal asked", [], null],
  ] as const)("%s: no change, no write", async (_l, teamRows, result) => {
    const tx = makeTx({ rounds: [done(1)], teamRows: [...teamRows] });
    const changes = await applyTeamMissedRounds(tx as never, {
      tournament: { id: "t", boardCount: 4, pointsForBye: 1 },
      teamId: "T",
      lineup,
      changes: [{ roundNumber: 1, result }],
    });
    expect(changes).toEqual([]);
    expect(tx.teamPairing.create).not.toHaveBeenCalled();
    expect(tx.teamPairing.delete).not.toHaveBeenCalled();
  });

  it("the team as AWAY side of a played match is a game: refused", async () => {
    // The read covers home and away; a row with an away team is a match.
    const tx = makeTx({ rounds: [done(1)], teamRows: [{ id: "tp", roundId: "r1", awayTeamId: "T" }] });
    await expect(
      applyTeamMissedRounds(tx as never, {
        tournament: { id: "t", boardCount: 4, pointsForBye: 1 },
        teamId: "T",
        lineup,
        changes: [{ roundNumber: 1, result: "BYE" }],
      }),
    ).rejects.toMatchObject({ key: "missedRoundHasGame", params: { round: 1 } });
  });

  it("nothing to change: no lock, no read", async () => {
    const tx = makeTx({ rounds: [] });
    expect(
      await applyTeamMissedRounds(tx as never, { tournament: { id: "t", boardCount: 4, pointsForBye: 1 }, teamId: "T", lineup, changes: [] }),
    ).toEqual([]);
    expect(tx.round.findMany).not.toHaveBeenCalled();
  });
});

// Decision D8 (8): one change per round, whatever the caller sends.
describe("decision: a round named twice is written once", () => {
  it("individual: the same round twice → one bye row, the later request's result", async () => {
    const tx = makeTx({ rounds: [done(1)], lastBoard: { r1: 4 } });
    const changes = await applyMissedRounds(tx as never, {
      tournamentId: "t",
      playerId: "p",
      changes: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 1, result: "HALF_POINT_BYE" },
      ],
    });
    expect(data(tx.pairing.create)).toEqual([
      { roundId: "r1", boardNumber: 5, whitePlayerId: "p", blackPlayerId: null, result: "HALF_POINT_BYE" },
    ]);
    expect(changes).toEqual([{ roundNumber: 1, before: null, after: "HALF_POINT_BYE" }]);
  });

  it("individual: the same request twice is the same as once", async () => {
    const tx = makeTx({ rounds: [done(1), done(2)] });
    await insertLateEntryByes(tx as never, {
      tournamentId: "t",
      playerId: "late",
      missedRounds: [
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
      ],
    });
    expect(tx.pairing.create).toHaveBeenCalledTimes(2);
  });

  it("team: the same round twice → one bye match", async () => {
    const tx = makeTx({ rounds: [done(1)] });
    await applyTeamMissedRounds(tx as never, {
      tournament: { id: "t", boardCount: 2, pointsForBye: 1 },
      teamId: "T",
      changes: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 1, result: "BYE" },
      ],
      lineup: [
        { playerId: "m1", boardNumber: 1 },
        { playerId: "m2", boardNumber: 2 },
      ],
    });
    expect(tx.teamPairing.create).toHaveBeenCalledTimes(1);
  });
});

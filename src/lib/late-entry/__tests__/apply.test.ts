import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/rounds/lock", () => ({ lockRounds: vi.fn() }));

import { lockRounds } from "@/lib/rounds/lock";
import { applyMissedRounds, applyTeamMissedRounds, insertLateEntryByes, isLateEntryConflict } from "../apply";

type Row = { id: string; roundId: string; blackPlayerId: string | null; result: string };

function makeTx(opts: {
  rounds: { id: string; roundNumber: number; status: string }[];
  rows?: Row[];
  lastBoard?: Record<string, number>;
  teamRows?: { id: string; roundId: string; awayTeamId: string | null }[];
  lastMatch?: Record<string, number>;
}) {
  const calls: string[] = [];
  const tx = {
    round: {
      findMany: vi.fn(async () => {
        calls.push("round.findMany");
        return opts.rounds;
      }),
    },
    pairing: {
      findMany: vi.fn(async () => {
        calls.push("pairing.findMany");
        return opts.rows ?? [];
      }),
      aggregate: vi.fn(async ({ where }: { where: { roundId: string } }) => ({
        _max: { boardNumber: opts.lastBoard?.[where.roundId] ?? null },
      })),
      create: vi.fn(async () => calls.push("pairing.create")),
      update: vi.fn(async () => calls.push("pairing.update")),
      delete: vi.fn(async () => calls.push("pairing.delete")),
    },
    teamPairing: {
      findMany: vi.fn(async () => opts.teamRows ?? []),
      aggregate: vi.fn(async ({ where }: { where: { roundId: string } }) => ({
        _max: { matchNumber: opts.lastMatch?.[where.roundId] ?? null },
      })),
      create: vi.fn(async () => ({ id: "tp-new" })),
      delete: vi.fn(async () => undefined),
    },
    boardPairing: {
      create: vi.fn(async () => undefined),
      deleteMany: vi.fn(async () => undefined),
    },
  };
  vi.mocked(lockRounds).mockImplementation(async () => {
    calls.push("lockRounds");
  });
  return { tx, calls };
}

beforeEach(() => vi.clearAllMocks());

const R1 = { id: "r1", roundNumber: 1, status: "COMPLETED" };
const R2 = { id: "r2", roundNumber: 2, status: "COMPLETED" };

describe("insertLateEntryByes", () => {
  it("locks the rounds first, re-reads them, then writes one bye row per round after the last board", async () => {
    const { tx, calls } = makeTx({ rounds: [R1, R2], lastBoard: { r1: 4, r2: 5 } });
    const changes = await insertLateEntryByes(tx as never, {
      tournamentId: "t1",
      playerId: "late",
      missedRounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "HALF_POINT_BYE" },
      ],
    });
    expect(calls.indexOf("lockRounds")).toBeLessThan(calls.indexOf("pairing.findMany"));
    expect(calls.indexOf("lockRounds")).toBeLessThan(calls.indexOf("pairing.create"));
    expect(vi.mocked(lockRounds).mock.calls[0][1]).toEqual(["r1", "r2"]);
    expect(tx.pairing.create.mock.calls.map((c) => (c as unknown as [{ data: unknown }])[0].data)).toEqual([
      { roundId: "r1", boardNumber: 5, whitePlayerId: "late", blackPlayerId: null, result: "ZERO_POINT_BYE" },
      { roundId: "r2", boardNumber: 6, whitePlayerId: "late", blackPlayerId: null, result: "HALF_POINT_BYE" },
    ]);
    expect(changes).toEqual([
      { roundNumber: 1, before: null, after: "ZERO_POINT_BYE" },
      { roundNumber: 2, before: null, after: "HALF_POINT_BYE" },
    ]);
  });

  it("never changes a round's status (no round write at all)", async () => {
    const { tx } = makeTx({ rounds: [R1] });
    await insertLateEntryByes(tx as never, {
      tournamentId: "t1",
      playerId: "late",
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
    });
    expect(Object.keys(tx.round)).toEqual(["findMany"]);
  });

  it("a round no longer COMPLETED under the lock (reopened meanwhile) refuses before writing", async () => {
    const { tx } = makeTx({ rounds: [R1, { ...R2, status: "IN_PROGRESS" }] });
    const err = await insertLateEntryByes(tx as never, {
      tournamentId: "t1",
      playerId: "late",
      missedRounds: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 2, result: "BYE" },
      ],
    }).catch((e) => e);
    expect(isLateEntryConflict(err)).toBe(true);
    expect(err).toMatchObject({ key: "missedRoundNotCompleted", params: { round: 2 } });
    expect(tx.pairing.create).not.toHaveBeenCalled();
  });

  it("a round deleted meanwhile refuses", async () => {
    const { tx } = makeTx({ rounds: [] });
    const err = await insertLateEntryByes(tx as never, {
      tournamentId: "t1",
      playerId: "late",
      missedRounds: [{ roundNumber: 1, result: "BYE" }],
    }).catch((e) => e);
    expect(err).toMatchObject({ key: "missedRoundNotCompleted" });
  });

  it("nothing to do: no lock, no read", async () => {
    const { tx } = makeTx({ rounds: [R1] });
    expect(await insertLateEntryByes(tx as never, { tournamentId: "t1", playerId: "p", missedRounds: [] })).toEqual([]);
    expect(lockRounds).not.toHaveBeenCalled();
  });
});

describe("applyMissedRounds (an existing player)", () => {
  it("changes an existing bye, removes another, adds a third", async () => {
    const R3 = { id: "r3", roundNumber: 3, status: "COMPLETED" };
    const { tx } = makeTx({
      rounds: [R1, R2, R3],
      rows: [
        { id: "b1", roundId: "r1", blackPlayerId: null, result: "ZERO_POINT_BYE" },
        { id: "b2", roundId: "r2", blackPlayerId: null, result: "HALF_POINT_BYE" },
      ],
      lastBoard: { r3: 2 },
    });
    const changes = await applyMissedRounds(tx as never, {
      tournamentId: "t1",
      playerId: "p",
      changes: [
        { roundNumber: 1, result: "BYE" },
        { roundNumber: 2, result: null },
        { roundNumber: 3, result: "HALF_POINT_BYE" },
      ],
    });
    expect(tx.pairing.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { result: "BYE" } });
    expect(tx.pairing.delete).toHaveBeenCalledWith({ where: { id: "b2" } });
    expect(tx.pairing.create).toHaveBeenCalledWith({
      data: { roundId: "r3", boardNumber: 3, whitePlayerId: "p", blackPlayerId: null, result: "HALF_POINT_BYE" },
    });
    expect(changes).toEqual([
      { roundNumber: 1, before: "ZERO_POINT_BYE", after: "BYE" },
      { roundNumber: 2, before: "HALF_POINT_BYE", after: null },
      { roundNumber: 3, before: null, after: "HALF_POINT_BYE" },
    ]);
  });

  it("an unchanged round is no change", async () => {
    const { tx } = makeTx({ rounds: [R1], rows: [{ id: "b1", roundId: "r1", blackPlayerId: null, result: "BYE" }] });
    expect(
      await applyMissedRounds(tx as never, { tournamentId: "t1", playerId: "p", changes: [{ roundNumber: 1, result: "BYE" }] }),
    ).toEqual([]);
    expect(tx.pairing.update).not.toHaveBeenCalled();
  });

  it("a round where the player has a game (seen under the lock) refuses, nothing written", async () => {
    const { tx } = makeTx({ rounds: [R1], rows: [{ id: "g", roundId: "r1", blackPlayerId: "opp", result: "DRAW" }] });
    const err = await applyMissedRounds(tx as never, {
      tournamentId: "t1",
      playerId: "p",
      changes: [{ roundNumber: 1, result: null }],
    }).catch((e) => e);
    expect(err).toMatchObject({ key: "missedRoundHasGame", params: { round: 1 } });
    expect(tx.pairing.delete).not.toHaveBeenCalled();
  });

  it("onlyEmptyRounds (a row reactivated by a move back): rounds with a game or a bye are kept, the empty ones get the bye", async () => {
    const R3 = { id: "r3", roundNumber: 3, status: "COMPLETED" };
    const { tx, calls } = makeTx({
      rounds: [R1, R2, R3],
      rows: [
        { id: "g", roundId: "r1", blackPlayerId: "opp", result: "WHITE_WIN" },
        { id: "b2", roundId: "r2", blackPlayerId: null, result: "BYE" },
      ],
      lastBoard: { r3: 4 },
    });
    const changes = await applyMissedRounds(tx as never, {
      tournamentId: "t1",
      playerId: "p",
      changes: [
        { roundNumber: 1, result: "ZERO_POINT_BYE" },
        { roundNumber: 2, result: "ZERO_POINT_BYE" },
        { roundNumber: 3, result: "ZERO_POINT_BYE" },
      ],
      onlyEmptyRounds: true,
    });
    // Decided on the rows read under the round lock.
    expect(calls.indexOf("lockRounds")).toBeLessThan(calls.indexOf("pairing.findMany"));
    expect(tx.pairing.update).not.toHaveBeenCalled();
    expect(tx.pairing.delete).not.toHaveBeenCalled();
    expect(tx.pairing.create).toHaveBeenCalledTimes(1);
    expect(tx.pairing.create).toHaveBeenCalledWith({
      data: { roundId: "r3", boardNumber: 5, whitePlayerId: "p", blackPlayerId: null, result: "ZERO_POINT_BYE" },
    });
    expect(changes).toEqual([{ roundNumber: 3, before: null, after: "ZERO_POINT_BYE" }]);
  });
});

describe("applyTeamMissedRounds", () => {
  const tournament = { id: "t1", boardCount: 4, pointsForBye: 1 };
  const lineup = [
    { playerId: "a", boardNumber: 1 },
    { playerId: "b", boardNumber: 2, active: false },
    { playerId: "c", boardNumber: 3 },
  ];

  it("BYE: the pairing bye — home score boards × bye points, board bye rows for the seatable members", async () => {
    const { tx } = makeTx({ rounds: [R1], lastMatch: { r1: 3 } });
    const changes = await applyTeamMissedRounds(tx as never, {
      tournament,
      teamId: "T",
      lineup,
      changes: [{ roundNumber: 1, result: "BYE" }],
    });
    // The bye is listed after the round's matches (final review, finding 4).
    expect(tx.teamPairing.create).toHaveBeenCalledWith({
      data: { roundId: "r1", homeTeamId: "T", awayTeamId: null, homeScore: 4, awayScore: 0, matchNumber: 4 },
    });
    expect(tx.boardPairing.create.mock.calls.map((c) => (c as unknown as [{ data: unknown }])[0].data)).toEqual([
      { boardNumber: 1, whitePlayerId: "a", blackPlayerId: null, result: "BYE", whiteIsHome: true, teamPairingId: "tp-new" },
      { boardNumber: 2, whitePlayerId: "c", blackPlayerId: null, result: "BYE", whiteIsHome: true, teamPairingId: "tp-new" },
    ]);
    expect(changes).toEqual([{ roundNumber: 1, before: null, after: "BYE" }]);
  });

  it("ZERO_POINT_BYE is no row: an existing team bye is removed with its boards", async () => {
    const { tx } = makeTx({ rounds: [R1], teamRows: [{ id: "tp1", roundId: "r1", awayTeamId: null }] });
    const changes = await applyTeamMissedRounds(tx as never, {
      tournament,
      teamId: "T",
      lineup,
      changes: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
    });
    expect(tx.boardPairing.deleteMany).toHaveBeenCalledWith({ where: { teamPairingId: "tp1" } });
    expect(tx.teamPairing.delete).toHaveBeenCalledWith({ where: { id: "tp1" } });
    expect(changes).toEqual([{ roundNumber: 1, before: "BYE", after: null }]);
  });

  it("a half-point bye or a played match refuses", async () => {
    const half = makeTx({ rounds: [R1] });
    await expect(
      applyTeamMissedRounds(half.tx as never, { tournament, teamId: "T", lineup, changes: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] }),
    ).rejects.toMatchObject({ key: "missedRoundHalfByeTeam" });
    const played = makeTx({ rounds: [R1], teamRows: [{ id: "tp1", roundId: "r1", awayTeamId: "U" }] });
    await expect(
      applyTeamMissedRounds(played.tx as never, { tournament, teamId: "T", lineup, changes: [{ roundNumber: 1, result: null }] }),
    ).rejects.toMatchObject({ key: "missedRoundHasGame" });
  });
});

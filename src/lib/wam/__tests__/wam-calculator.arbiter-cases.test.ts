import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { calculateWamStandings, countGroupRounds, isWamGroupRound } from "@/lib/wam/wam-calculator";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import { findWamGroupChangeBlock, findWamGroupsClearBlock, wamGroupScheduleBoundBlock } from "@/lib/wam/group-change";
import type { GameResult } from "@/generated/prisma/client";

/**
 * The WAM group tables as the arbiter's dashboard, the public pages, the
 * kiosk and the stage close read them (calculateWamStandings), plus the
 * per-group scopes and the group-change refusal.
 */

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockPlayers = vi.mocked(db.player.findMany);
const mockTiebreaks = vi.mocked(db.tiebreakConfig.findMany);
const mockRounds = vi.mocked(db.round.findMany);

type P = { id: string; group: string | null; startingRank: number; active?: boolean };
function install(players: P[], rounds: { roundNumber: number; pairings: [string, string | null, GameResult][]; extra?: object }[], tiebreaks: string[] = []) {
  mockTournament.mockResolvedValue({ pointsForBye: 1 } as never);
  mockPlayers.mockResolvedValue(
    players.map((p) => ({
      id: p.id,
      name: p.id,
      active: p.active ?? true,
      ratingNational: 2000 - p.startingRank,
      startingRank: p.startingRank,
      group: p.group,
      pointsAdd: null,
    })) as never,
  );
  mockTiebreaks.mockResolvedValue(tiebreaks.map((t, i) => ({ tiebreakType: t, priority: i + 1 })) as never);
  mockRounds.mockResolvedValue(
    rounds.map((r) => ({
      roundNumber: r.roundNumber,
      pairingSystem: null,
      wamPhase: "GROUP",
      stage: null,
      _count: { pairings: r.pairings.length, teamPairings: 0 },
      pairings: r.pairings.map(([w, b, result]) => ({ whitePlayerId: w, blackPlayerId: b, result })),
      ...r.extra,
    })) as never,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("isWamGroupRound — which rounds feed the group tables", () => {
  it.each([
    [{}, true],
    [{ wamPhase: "GROUP" }, true],
    [{ wamPhase: null, pairingSystem: null, stage: null }, true],
    [{ wamPhase: "KNOCKOUT" }, false],
    [{ wamPhase: "FINAL" }, false],
    [{ pairingSystem: "WAM" }, true],
    [{ pairingSystem: "SWISS" }, true],
    [{ pairingSystem: "ROUND_ROBIN" }, true],
    [{ pairingSystem: "KNOCKOUT" }, false],
    [{ pairingSystem: "PLACEMENT_BRACKET" }, false],
    [{ stage: { pairingSystem: "KNOCKOUT" } }, false],
    [{ stage: { pairingSystem: "PLACEMENT_BRACKET" } }, false],
    [{ stage: { pairingSystem: "WAM" } }, true],
    [{ pairingSystem: "WAM", stage: { pairingSystem: "KNOCKOUT" } }, true],
    [{ pairingSystem: "KNOCKOUT", stage: { pairingSystem: "WAM" } }, false],
    [{ wamPhase: "KNOCKOUT", pairingSystem: "WAM" }, false],
  ])("%j -> %s", (round, expected) => {
    expect(isWamGroupRound(round)).toBe(expected);
  });
});

describe("countGroupRounds — completed rounds a group has played", () => {
  const ids = new Set(["a1", "a2", "a3"]);
  const r = (...pairings: [string, string | null][]) => ({
    pairings: pairings.map(([w, b]) => ({ whitePlayerId: w, blackPlayerId: b })),
  });

  it("no rounds: 0", () => {
    expect(countGroupRounds([], ids)).toBe(0);
  });

  it("a round with a game of the group counts", () => {
    expect(countGroupRounds([r(["a1", "a2"])], ids)).toBe(1);
  });

  it("a round with only the group's bye counts", () => {
    expect(countGroupRounds([r(["a3", null])], ids)).toBe(1);
  });

  it("a round of other groups only does not count", () => {
    expect(countGroupRounds([r(["b1", "b2"]), r(["a1", "a2"])], ids)).toBe(1);
  });

  it("a cross-group game (accepted) counts for neither group", () => {
    expect(countGroupRounds([r(["a1", "b1"])], ids)).toBe(0);
    expect(countGroupRounds([r(["b1", "a1"])], ids)).toBe(0);
  });

  it("a round counts once however many games the group has in it", () => {
    expect(countGroupRounds([r(["a1", "a2"], ["a3", null])], ids)).toBe(1);
  });

  it("an empty group never played", () => {
    expect(countGroupRounds([r(["a1", "a2"])], new Set())).toBe(0);
  });
});

describe("calculateWamStandings — the tables of a whole WAM", () => {
  it("throws for an unknown tournament", async () => {
    mockTournament.mockResolvedValue(null as never);
    await expect(calculateWamStandings("nope")).rejects.toThrow(/not found/);
  });

  it("no players: no groups, nobody ungrouped", async () => {
    install([], []);
    await expect(calculateWamStandings("t")).resolves.toEqual({ groups: [], ungrouped: [] });
  });

  it("labels '10', '2', 'A' are listed 2, 10, A", async () => {
    install(
      [
        { id: "x", group: "A", startingRank: 1 },
        { id: "y", group: "10", startingRank: 2 },
        { id: "z", group: "2", startingRank: 3 },
      ],
      [],
    );
    const { groups } = await calculateWamStandings("t");
    expect(groups.map((g) => g.groupName)).toEqual(["2", "10", "A"]);
  });

  it("ungrouped players are listed by starting rank, with their active flag", async () => {
    install(
      [
        { id: "u3", group: null, startingRank: 9 },
        { id: "a1", group: "A", startingRank: 1 },
        { id: "u1", group: "", startingRank: 4, active: false },
        { id: "u2", group: null, startingRank: 7 },
      ],
      [],
    );
    const { ungrouped } = await calculateWamStandings("t");
    expect(ungrouped).toEqual([
      { playerId: "u1", active: false },
      { playerId: "u2", active: true },
      { playerId: "u3", active: true },
    ]);
  });

  it("uneven groups 4 / 2: totalRounds 3 and 1, the pair complete after round 1", async () => {
    install(
      [
        ...["a1", "a2", "a3", "a4"].map((id, i) => ({ id, group: "A", startingRank: i + 1 })),
        { id: "b1", group: "B", startingRank: 5 },
        { id: "b2", group: "B", startingRank: 6 },
      ],
      [{ roundNumber: 1, pairings: [["a1", "a4", "DRAW"], ["a2", "a3", "DRAW"], ["b1", "b2", "WHITE_WIN"]] }],
    );
    const { groups } = await calculateWamStandings("t");
    expect(groups.map((g) => [g.groupName, g.playerCount, g.completedRounds, g.totalRounds])).toEqual([
      ["A", 4, 1, 3],
      ["B", 2, 1, 1],
    ]);
  });

  it("a group of 1 (typo label): its own table, 1 round planned, none played", async () => {
    install(
      [
        { id: "a1", group: "A", startingRank: 1 },
        { id: "a2", group: "A", startingRank: 2 },
        { id: "a3", group: "A", startingRank: 3 },
        { id: "lost", group: "a", startingRank: 4 },
      ],
      [],
    );
    const { groups } = await calculateWamStandings("t");
    const lonely = groups.find((g) => g.groupName === "a")!;
    expect([lonely.playerCount, lonely.completedRounds, lonely.standings.rows.length]).toEqual([1, 0, 1]);
  });

  it("a group whose players all withdrew stays a table, every row flagged", async () => {
    install(
      [
        { id: "a1", group: "A", startingRank: 1 },
        { id: "a2", group: "A", startingRank: 2 },
        { id: "b1", group: "B", startingRank: 3, active: false },
        { id: "b2", group: "B", startingRank: 4, active: false },
      ],
      [],
    );
    const { groups } = await calculateWamStandings("t");
    const b = groups.find((g) => g.groupName === "B")!;
    expect(b.standings.rows.every((row) => row.withdrawn)).toBe(true);
  });

  it("knockout-stage rounds after the groups never change a group table (a final A1-A2)", async () => {
    install(
      ["a1", "a2", "a3"].map((id, i) => ({ id, group: "A", startingRank: i + 1 })),
      [
        { roundNumber: 1, pairings: [["a1", null, "BYE"], ["a2", "a3", "DRAW"]] },
        { roundNumber: 2, pairings: [["a3", null, "BYE"], ["a1", "a2", "DRAW"]] },
        { roundNumber: 3, pairings: [["a2", null, "BYE"], ["a3", "a1", "DRAW"]] },
        { roundNumber: 4, pairings: [["a1", "a2", "WHITE_WIN"]], extra: { wamPhase: null, pairingSystem: "KNOCKOUT" } },
      ],
    );
    const { groups } = await calculateWamStandings("t");
    expect(groups[0].completedRounds).toBe(3);
    expect(groups[0].standings.rows.map((r) => r.score)).toEqual([2, 2, 2]);
  });

  it("upToRound 1 folds round 1 only", async () => {
    install(
      ["a1", "a2", "a3", "a4"].map((id, i) => ({ id, group: "A", startingRank: i + 1 })),
      [
        { roundNumber: 1, pairings: [["a1", "a4", "WHITE_WIN"], ["a2", "a3", "WHITE_WIN"]] },
        { roundNumber: 2, pairings: [["a4", "a3", "WHITE_WIN"], ["a1", "a2", "WHITE_WIN"]] },
      ],
    );
    const { groups } = await calculateWamStandings("t", { upToRound: 1 });
    expect(groups[0].completedRounds).toBe(1);
    expect(Object.fromEntries(groups[0].standings.rows.map((r) => [r.playerId, r.score]))).toEqual({ a1: 1, a2: 1, a3: 0, a4: 0 });
  });

  it("upToRound 0: nothing folded, everybody 0", async () => {
    install(
      ["a1", "a2", "a3", "a4"].map((id, i) => ({ id, group: "A", startingRank: i + 1 })),
      [{ roundNumber: 1, pairings: [["a1", "a4", "WHITE_WIN"], ["a2", "a3", "WHITE_WIN"]] }],
    );
    const { groups } = await calculateWamStandings("t", { upToRound: 0 });
    expect(groups[0].completedRounds).toBe(0);
    expect(groups[0].standings.rows.every((r) => r.score === 0)).toBe(true);
  });

  it("a group of 4 beside a group of 6 (rounds 4-5 only the 6): Buchholz of the 4 counts its 3 rounds only", async () => {
    // Group B (4): R1 b1-b4 1-0, b2-b3 ½ | R2 b4-b3 0-1, b1-b2 ½ | R3 b2-b4 1-0, b3-b1 0-1
    // Buchholz: b1 3.5, b2 4, b3 4.5, b4 6 (hand-worked, see standings.arbiter-cases)
    install(
      [
        ...["a1", "a2", "a3", "a4", "a5", "a6"].map((id, i) => ({ id, group: "A", startingRank: i + 1 })),
        ...["b1", "b2", "b3", "b4"].map((id, i) => ({ id, group: "B", startingRank: i + 7 })),
      ],
      [
        { roundNumber: 1, pairings: [["a1", "a6", "DRAW"], ["b1", "b4", "WHITE_WIN"], ["b2", "b3", "DRAW"]] },
        { roundNumber: 2, pairings: [["a6", "a4", "DRAW"], ["b4", "b3", "BLACK_WIN"], ["b1", "b2", "DRAW"]] },
        { roundNumber: 3, pairings: [["a2", "a6", "DRAW"], ["b2", "b4", "WHITE_WIN"], ["b3", "b1", "BLACK_WIN"]] },
        { roundNumber: 4, pairings: [["a6", "a5", "DRAW"]] },
        { roundNumber: 5, pairings: [["a3", "a6", "DRAW"]] },
      ],
      ["BUCHHOLZ"],
    );
    const { groups } = await calculateWamStandings("t");
    const b = groups.find((g) => g.groupName === "B")!;
    expect(b.completedRounds).toBe(3);
    expect(b.standings.rows.map((r) => [r.playerId, r.tiebreaks[0].value])).toEqual([
      ["b1", 3.5],
      ["b2", 4],
      ["b3", 4.5],
      ["b4", 6],
    ]);
  });
});

describe("loadWamGroupScopes — one report table per group", () => {
  it("no group label: null (the stage prints one table)", async () => {
    mockPlayers.mockResolvedValue([{ id: "p1", group: null }] as never);
    await expect(loadWamGroupScopes("t", "s0")).resolves.toBeNull();
  });

  it("one label: null (one table, as the WAM stage engine reads it)", async () => {
    mockPlayers.mockResolvedValue([{ id: "p1", group: "A" }, { id: "p2", group: "A" }] as never);
    await expect(loadWamGroupScopes("t", "s0")).resolves.toBeNull();
  });

  it("two labels: one scope each, in the WAM group order, ungrouped in none", async () => {
    mockPlayers.mockResolvedValue([
      { id: "p1", group: "10" },
      { id: "p2", group: "2" },
      { id: "p3", group: null },
      { id: "p4", group: "10" },
    ] as never);
    await expect(loadWamGroupScopes("t", "s0")).resolves.toEqual([
      { id: "2", index: 0, label: "2", scope: { stageId: "s0", entrantIds: ["p2"] } },
      { id: "10", index: 1, label: "10", scope: { stageId: "s0", entrantIds: ["p1", "p4"] } },
    ]);
  });
});

describe("group change once the schedule exists (WAM_GROUP_SCHEDULE_BOUND)", () => {
  function client(type: string | null, rounds: number[]) {
    return {
      tournament: { findUnique: vi.fn().mockResolvedValue(type === null ? null : { type }) },
      pairing: { findMany: vi.fn().mockResolvedValue(rounds.map((roundNumber) => ({ round: { roundNumber } }))) },
    };
  }
  const player = { id: "p1", name: "Anna Müller", group: "A" };

  it("same group: no block, no read", async () => {
    const c = client("WAM", [1]);
    await expect(findWamGroupChangeBlock(c as never, "t", player, "A")).resolves.toBeNull();
    expect(c.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("'' and null both mean no group: no change", async () => {
    const c = client("WAM", [1]);
    await expect(findWamGroupChangeBlock(c as never, "t", { ...player, group: null }, "")).resolves.toBeNull();
  });

  it("not a WAM: no block", async () => {
    await expect(findWamGroupChangeBlock(client("SWISS", [1]) as never, "t", player, "B")).resolves.toBeNull();
  });

  it("tournament gone: no block", async () => {
    await expect(findWamGroupChangeBlock(client(null, [1]) as never, "t", player, "B")).resolves.toBeNull();
  });

  it("not paired yet (late entrant): may get a group", async () => {
    await expect(findWamGroupChangeBlock(client("WAM", []) as never, "t", player, "B")).resolves.toBeNull();
  });

  it("paired in rounds 3, 1, 2, 1: blocked, rounds listed once and sorted", async () => {
    const block = await findWamGroupChangeBlock(client("WAM", [3, 1, 2, 1]) as never, "t", player, "B");
    expect(block).toEqual({
      code: "WAM_GROUP_SCHEDULE_BOUND",
      error: { ns: "tournamentApi", key: "wamGroupChangeScheduleBound" },
      params: { name: "Anna Müller", group: "A", rounds: "1, 2, 3" },
    });
  });

  it("removing a paired player's group is blocked too", async () => {
    const block = await findWamGroupChangeBlock(client("WAM", [1]) as never, "t", player, null);
    expect(block?.code).toBe("WAM_GROUP_SCHEDULE_BOUND");
  });

  it("a player without a group so far, already paired (cross-group game by hand), given one: blocked, group ''", async () => {
    const block = await findWamGroupChangeBlock(client("WAM", [2]) as never, "t", { ...player, group: null }, "B");
    expect(block?.params).toMatchObject({ group: "", rounds: "2" });
  });

  it("clearing every group: blocked once any round is paired", async () => {
    const block = await findWamGroupsClearBlock(client("WAM", [1, 2]) as never, "t");
    expect(block).toEqual({
      code: "WAM_GROUP_SCHEDULE_BOUND",
      error: { ns: "tournamentApi", key: "wamGroupsClearScheduleBound" },
      params: { rounds: "1, 2" },
    });
  });

  it("clearing every group before the schedule: allowed", async () => {
    await expect(findWamGroupsClearBlock(client("WAM", []) as never, "t")).resolves.toBeNull();
  });

  it("clearing groups of a tournament converted away from WAM: allowed", async () => {
    await expect(findWamGroupsClearBlock(client("SWISS", [1]) as never, "t")).resolves.toBeNull();
  });

  it("the clear block carries no player name", () => {
    expect(wamGroupScheduleBoundBlock({ name: null, group: "A", rounds: [2] }).params).toEqual({ rounds: "2" });
  });
});

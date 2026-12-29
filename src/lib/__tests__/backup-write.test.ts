/**
 * The batched backup writer (altbach-day FINDING-25 / FINDING-27): the pure
 * plan of rows a backup restores (references, ghosts, older backups), and the
 * writer — one `createMany` per model in chunks, parents first.
 * The column coverage is pinned in backup-fields.test.ts.
 */
import { describe, expect, test, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  BACKUP_WRITE_ORDER,
  exportResolutions,
  existingUserIds,
  planBackupRows,
  writeBackupRows,
  type BackupRowPlan,
  type BackupRowWriter,
} from "../backup-write";
import { createManyInChunks, newRowId } from "../row-id";

const OTHER = { sameTournament: false, existingUserIds: new Set<string>() };

function plan(data: Record<string, unknown>, ctx = OTHER): BackupRowPlan {
  let n = 0;
  return planBackupRows("T", { tournament: {}, ...data }, ctx, () => `id${++n}`);
}

const players = [1, 2, 3].map((r) => ({ startingRank: r, name: `P${r}` }));
const idOf = (p: BackupRowPlan, rank: number) => p.player.find((x) => x.startingRank === rank)!.id;

describe("planBackupRows", () => {
  test("references a backup names but does not hold are dropped, never written dangling", () => {
    const p = plan({
      players,
      teams: [{ startingRank: 1, name: "A", members: [{ playerRank: 1 }, { playerRank: 99 }] }],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { boardNumber: 1, whitePlayerRank: 99, blackPlayerRank: 1 },
            { boardNumber: 2, whitePlayerRank: 2, blackPlayerRank: 98 },
          ],
          teamPairings: [{ homeTeamRank: 7, awayTeamRank: 1, boardPairings: [] }],
          excludedRounds: [{ playerRank: 42 }, { playerRank: 3 }],
        },
      ],
      forbiddenPairs: [{ player1Rank: 1, player2Rank: 77 }],
      checkIns: [{ playerRank: 55 }],
      stages: [{ index: 0, slots: [{ playerRank: 66 }, { playerRank: 1, groupIndex: 9 }] }],
    });
    expect(p.teamMember).toHaveLength(1);
    expect(p.pairing).toEqual([expect.objectContaining({ boardNumber: 2, whitePlayerId: idOf(p, 2), blackPlayerId: null })]);
    expect(p.teamPairing).toEqual([]);
    expect(p.excludedRound).toEqual([expect.objectContaining({ playerId: idOf(p, 3) })]);
    expect(p.forbiddenPair).toEqual([]);
    expect(p.checkIn).toEqual([]);
    expect(p.stageSlot).toEqual([expect.objectContaining({ playerId: idOf(p, 1), groupId: null })]);
  });

  test("a team's point deductions (TeamPenalty, team leagues Phase 2b) come back under the team, fresh ids", () => {
    const p = plan({
      teams: [
        {
          startingRank: 1,
          name: "A",
          withdrawnAfterRound: 4,
          members: [],
          penalties: [{ id: "old", matchPoints: 2, boardPoints: 0.5, reason: "no-show", decidedOn: "2026-11-02T00:00:00.000Z", fromRound: 5 }],
        },
      ],
    });
    expect(p.team[0]).toMatchObject({ withdrawnAfterRound: 4 });
    expect(p.teamPenalty).toEqual([
      expect.objectContaining({
        teamId: p.team[0].id,
        tournamentId: "T",
        matchPoints: 2,
        boardPoints: 0.5,
        reason: "no-show",
        decidedOn: "2026-11-02T00:00:00.000Z",
        fromRound: 5,
      }),
    ]);
    expect(p.teamPenalty[0].id).not.toBe("old");
  });

  test("an older backup's team matches are numbered in file order; its stages take the column defaults", () => {
    const p = plan({
      teams: [1, 2, 3, 4].map((r) => ({ startingRank: r, name: `T${r}` })),
      stages: [{ index: 0, name: "Swiss", system: "SWISS", config: null }],
      rounds: [
        {
          roundNumber: 1,
          teamPairings: [
            { homeTeamRank: 1, awayTeamRank: 2, boardPairings: [] },
            { homeTeamRank: 3, awayTeamRank: 4, boardPairings: [] },
          ],
        },
      ],
    });
    expect(p.teamPairing.map((m) => m.matchNumber)).toEqual([1, 2]);
    expect(p.stage[0]).toMatchObject({ status: "PENDING", rounds: 0, config: {}, isPlayoff: false, parentStageId: null });
  });

  test("koManualResolutions: winners by rank remapped, an unresolved winner dropped, a legacy winnerId kept", () => {
    const p = plan({
      players,
      teams: [{ startingRank: 1, name: "A" }],
      rounds: [
        {
          roundNumber: 1,
          koManualResolutions: [
            { slotNumber: 1, winnerPlayerRank: 2 },
            { slotNumber: 2, winnerTeamRank: 1 },
            { slotNumber: 3, winnerPlayerRank: 50 },
            { slotNumber: 4, winnerId: "legacy-id" },
          ],
        },
        { roundNumber: 2, koManualResolutions: null },
      ],
    });
    expect(p.round[0].koManualResolutions).toEqual([
      { slotNumber: 1, winnerId: idOf(p, 2) },
      { slotNumber: 2, winnerId: p.team[0].id },
      { slotNumber: 4, winnerId: "legacy-id" },
    ]);
    expect(p.round[1].koManualResolutions).toBe(Prisma.DbNull);
  });

  test("a profile link to a user that no longer exists is not restored", () => {
    const p = plan(
      { players: [{ startingRank: 1, name: "A", userId: "gone" }, { startingRank: 2, name: "B", userId: "here" }] },
      { sameTournament: true, existingUserIds: new Set(["here"]) },
    );
    expect(p.player.map((x) => x.userId)).toEqual([null, "here"]);
  });

  test("exportResolutions writes winners as ranks and leaves unknown ids", () => {
    const out = exportResolutions(
      [{ slotNumber: 1, winnerId: "p" }, { slotNumber: 2, winnerId: "t" }, { slotNumber: 3, winnerId: "x" }],
      new Map([["p", 4]]),
      new Map([["t", 2]]),
    );
    expect(out).toEqual([
      { slotNumber: 1, winnerPlayerRank: 4 },
      { slotNumber: 2, winnerTeamRank: 2 },
      { slotNumber: 3, winnerId: "x" },
    ]);
  });
});

describe("writeBackupRows", () => {
  test("one createMany per model with rows, parents first, 500 rows per statement", async () => {
    const calls: Array<[string, number]> = [];
    const tx = Object.fromEntries(
      BACKUP_WRITE_ORDER.map((m) => [m, { createMany: vi.fn(async (a: { data: unknown[] }) => void calls.push([m, a.data.length])) }]),
    ) as unknown as BackupRowWriter;
    const p = plan({
      players: Array.from({ length: 1200 }, (_, i) => ({ startingRank: i + 1, name: `P${i}` })),
      rounds: [{ roundNumber: 1, pairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2 }] }],
    });
    await writeBackupRows(tx, p);
    expect(calls).toEqual([
      ["player", 500],
      ["player", 500],
      ["player", 200],
      ["round", 1],
      ["pairing", 1],
    ]);
  });

  test("the write order puts every parent before its children", () => {
    const order = BACKUP_WRITE_ORDER as readonly string[];
    const before = (a: string, b: string) => expect(order.indexOf(a), `${a} before ${b}`).toBeLessThan(order.indexOf(b));
    before("subgroup", "player");
    before("player", "teamMember");
    before("team", "teamMember");
    before("team", "teamPenalty");
    before("stage", "stageGroup");
    before("stageGroup", "stageSlot");
    before("stage", "round");
    before("round", "pairing");
    before("teamPairing", "boardPairing");
    before("round", "excludedRound");
    before("player", "registration");
    before("team", "teamRegistration");
  });
});

describe("existingUserIds", () => {
  test("reads the users only for the same tournament", async () => {
    const findMany = vi.fn(async () => [{ id: "u1" }]);
    const data = { players: [{ userId: "u1" }, { userId: "u2" }, { userId: "u1" }, {}] };
    expect(await existingUserIds({ user: { findMany } }, data, false)).toEqual(new Set());
    expect(findMany).not.toHaveBeenCalled();
    expect(await existingUserIds({ user: { findMany } }, data, true)).toEqual(new Set(["u1"]));
    expect(findMany).toHaveBeenCalledWith({ where: { id: { in: ["u1", "u2"] } }, select: { id: true } });
  });
});

describe("row ids", () => {
  test("cuid-shaped, unique and increasing within a process", () => {
    const ids = Array.from({ length: 2000 }, () => newRowId());
    for (const id of ids) expect(id).toMatch(/^c[0-9a-z]{24}$/);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });

  test("createManyInChunks writes every row in order", async () => {
    const seen: number[][] = [];
    await createManyInChunks(async ({ data }: { data: number[] }) => void seen.push(data), [1, 2, 3, 4, 5], 2);
    expect(seen).toEqual([[1, 2], [3, 4], [5]]);
  });
});

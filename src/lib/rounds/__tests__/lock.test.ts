import { describe, it, expect, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { lockRound, lockRounds, lockTournamentRounds } from "../lock";
import { lockRoundForResultWrite } from "@/lib/results/apply";

function txAnswering(rows: unknown[]) {
  const queryRaw = vi.fn(async (..._args: unknown[]) => rows);
  const sql = () => {
    const [strings, ...values] = queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    return { text: strings.join("?").replace(/\s+/g, " ").trim(), values };
  };
  return { tx: { $queryRaw: queryRaw } as unknown as Prisma.TransactionClient, queryRaw, sql };
}

describe("lockRound", () => {
  it("locks the round row FOR NO KEY UPDATE and returns its committed status", async () => {
    const m = txAnswering([{ status: "COMPLETED" }]);
    await expect(lockRound(m.tx, "r1")).resolves.toBe("COMPLETED");
    expect(m.queryRaw).toHaveBeenCalledTimes(1);
    expect(m.sql()).toEqual({
      text: 'SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE',
      values: ["r1"],
    });
  });

  it("returns null when the round row no longer exists", async () => {
    const m = txAnswering([]);
    await expect(lockRound(m.tx, "gone")).resolves.toBeNull();
  });

  it("lockRoundForResultWrite is the same lock", async () => {
    const m = txAnswering([{ status: "IN_PROGRESS" }]);
    await expect(lockRoundForResultWrite(m.tx, "r2")).resolves.toBe("IN_PROGRESS");
    expect(m.sql().text).toBe('SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE');
  });
});

describe("lockTournamentRounds", () => {
  it("locks every round of the tournament in ascending roundNumber order, FOR UPDATE", async () => {
    const m = txAnswering([]);
    await lockTournamentRounds(m.tx, "t1");
    expect(m.sql()).toEqual({
      text: 'SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE',
      values: ["t1"],
    });
  });
});

describe("lockRounds", () => {
  // The rounds may belong to several tournaments (profile erasure: the
  // rounds of one player's disputes). roundNumber is unique only within a
  // tournament, so ties are broken by id: one total order for every
  // multi-round locker, consistent with lockTournamentRounds within a
  // tournament.
  it("locks the given rounds ascending by roundNumber, then id, FOR NO KEY UPDATE", async () => {
    const m = txAnswering([]);
    await lockRounds(m.tx, ["r2", "r1"]);
    expect(m.sql()).toEqual({
      text: 'SELECT "id" FROM "Round" WHERE "id" = ANY(?) ORDER BY "roundNumber", "id" FOR NO KEY UPDATE',
      values: [["r2", "r1"]],
    });
  });

  it("an empty list issues no statement", async () => {
    const m = txAnswering([]);
    await lockRounds(m.tx, []);
    expect(m.queryRaw).not.toHaveBeenCalled();
  });
});

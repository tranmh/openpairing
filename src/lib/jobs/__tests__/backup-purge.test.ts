import { describe, it, expect, beforeEach, vi } from "vitest";

// purgeOldTournamentBackups had ZERO direct tests before this file. Batch 15
// (src/lib CLAUDE.md area, docs/qa/test-audit.md "Batch 15") explicitly
// deferred the 30-day retention-window arithmetic to this Tier-4 jobs batch
// (backup-purge-cron.test.ts there only covers the cron scheduling wrapper
// and mocks this function's body out).
const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    tournamentBackup: { deleteMany: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));

import { purgeOldTournamentBackups } from "../backup-purge";

beforeEach(() => {
  dbMock.tournamentBackup.deleteMany.mockReset();
  dbMock.tournamentBackup.deleteMany.mockResolvedValue({ count: 0 });
  vi.useRealTimers();
});

describe("purgeOldTournamentBackups — retention window", () => {
  it("computes the cutoff as exactly 30 days before now", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-09T12:00:00.000Z"));
    await purgeOldTournamentBackups(() => {});
    vi.useRealTimers();

    const call = dbMock.tournamentBackup.deleteMany.mock.calls[0][0];
    const cutoff = call.where.createdAt.lt as Date;
    expect(cutoff.toISOString()).toBe("2026-06-09T12:00:00.000Z");
  });

  it("sends the exact where-clause shape: COMPLETED status, dateTo OR dateTo-null+updatedAt, backup createdAt cutoff", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-09T12:00:00.000Z"));
    await purgeOldTournamentBackups(() => {});
    vi.useRealTimers();

    const cutoff = new Date("2026-06-09T12:00:00.000Z");
    expect(dbMock.tournamentBackup.deleteMany).toHaveBeenCalledWith({
      where: {
        tournament: {
          status: "COMPLETED",
          OR: [
            { dateTo: { lt: cutoff } },
            { dateTo: null, updatedAt: { lt: cutoff } },
          ],
        },
        createdAt: { lt: cutoff },
      },
    });
  });

  it("uses strict less-than (not <=) for every date comparison — a backup exactly at the cutoff is retained", async () => {
    // Mutation-probe guard: an `lt` → `lte` mutant would delete a backup
    // created at the exact cutoff instant. Pinning the operator via toEqual
    // above already fails such a mutant; this test documents the intent.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-09T12:00:00.000Z"));
    await purgeOldTournamentBackups(() => {});
    vi.useRealTimers();

    const call = dbMock.tournamentBackup.deleteMany.mock.calls[0][0];
    expect(Object.keys(call.where.createdAt)).toEqual(["lt"]);
    expect(Object.keys(call.where.tournament.OR[0].dateTo)).toEqual(["lt"]);
    expect(Object.keys(call.where.tournament.OR[1].updatedAt)).toEqual(["lt"]);
  });

  it("returns the deletedCount from the Prisma result", async () => {
    dbMock.tournamentBackup.deleteMany.mockResolvedValue({ count: 7 });
    const result = await purgeOldTournamentBackups(() => {});
    expect(result).toEqual({ deletedCount: 7 });
  });

  it("returns zero when nothing matched (nothing to do)", async () => {
    dbMock.tournamentBackup.deleteMany.mockResolvedValue({ count: 0 });
    const result = await purgeOldTournamentBackups(() => {});
    expect(result).toEqual({ deletedCount: 0 });
  });

  it("logs the cutoff and the deleted count through the supplied log callback", async () => {
    dbMock.tournamentBackup.deleteMany.mockResolvedValue({ count: 3 });
    const lines: string[] = [];
    await purgeOldTournamentBackups((line) => lines.push(line));

    expect(lines.some((l) => l.includes("Cutoff:") && l.includes("30 days"))).toBe(true);
    expect(lines.some((l) => l.includes("Deleted 3 expired"))).toBe(true);
  });

  it("defaults to console.log when no log callback is supplied (legacy callers)", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    dbMock.tournamentBackup.deleteMany.mockResolvedValue({ count: 1 });
    await purgeOldTournamentBackups();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("propagates a DB error without swallowing it (caller/cron decides how to react)", async () => {
    dbMock.tournamentBackup.deleteMany.mockRejectedValue(new Error("connection refused"));
    await expect(purgeOldTournamentBackups(() => {})).rejects.toThrow("connection refused");
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { pruneOfflineStats } from "../offline-stats-prune";

describe("pruneOfflineStats", () => {
  it("deletes installations, expired hello counters, activity rows and per-account daily counts by their cutoffs", async () => {
    const del = (count: number) => vi.fn().mockResolvedValue({ count });
    const client = {
      offlineInstallation: { deleteMany: del(1) },
      rateLimitEntry: { deleteMany: del(2) },
      offlineActivity: { deleteMany: del(3) },
      offlineUserStatDaily: { deleteMany: del(4) },
    };
    const lines: string[] = [];
    const now = new Date("2028-12-15T03:00:00Z");
    const result = await pruneOfflineStats((l) => lines.push(l), { client: client as never, now: () => now });
    expect(result).toEqual({ installations: 1, rateLimitEntries: 2, activities: 3, userStatDays: 4 });
    expect(client.offlineActivity.deleteMany).toHaveBeenCalledWith({ where: { at: { lt: new Date("2026-12-15T03:00:00.000Z") } } });
    expect(client.offlineUserStatDaily.deleteMany).toHaveBeenCalledWith({ where: { day: { lt: new Date("2026-12-15T00:00:00.000Z") } } });
    expect(lines).toHaveLength(4);
  });
});

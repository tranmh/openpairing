import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { ratingHistorySnapshot: { findMany: vi.fn() } },
}));

import { loadRatingHistory } from "../rating-history";
import { db } from "@/lib/db";

const findMany = db.ratingHistorySnapshot.findMany as unknown as ReturnType<
  typeof vi.fn
>;

beforeEach(() => findMany.mockReset());

describe("loadRatingHistory", () => {
  it("queries DWZ by pkz and each FIDE type by fideId", async () => {
    findMany.mockResolvedValue([]);
    await loadRatingHistory({ pkz: "NU4323350", fideId: "16225546" });

    const wheres = findMany.mock.calls.map((c) => c[0].where);
    expect(wheres).toContainEqual({ type: "DWZ", subjectKey: "NU4323350" });
    expect(wheres).toContainEqual({ type: "FIDE_STANDARD", subjectKey: "16225546" });
    expect(wheres).toContainEqual({ type: "FIDE_RAPID", subjectKey: "16225546" });
    expect(wheres).toContainEqual({ type: "FIDE_BLITZ", subjectKey: "16225546" });
    expect(findMany).toHaveBeenCalledTimes(4);
  });

  it("skips a type whose subject key is null (no query, empty series)", async () => {
    findMany.mockResolvedValue([]);
    const res = await loadRatingHistory({ pkz: "NU1", fideId: null });

    expect(findMany).toHaveBeenCalledTimes(1); // DWZ only
    expect(findMany.mock.calls[0][0].where).toEqual({ type: "DWZ", subjectKey: "NU1" });
    expect(res.FIDE_STANDARD).toEqual([]);
    expect(res.FIDE_RAPID).toEqual([]);
    expect(res.FIDE_BLITZ).toEqual([]);
  });

  it("returns all-empty when both keys are null and queries nothing", async () => {
    const res = await loadRatingHistory({ pkz: null, fideId: null });
    expect(findMany).not.toHaveBeenCalled();
    expect(res).toEqual({ DWZ: [], FIDE_STANDARD: [], FIDE_RAPID: [], FIDE_BLITZ: [] });
  });

  it("builds a series (deltas) from the returned rows, ordered by observedAt", async () => {
    // Only DWZ is queried here (fideId is null), so a single resolved value suffices.
    findMany.mockResolvedValue([
      { observedAt: new Date("2026-01-01"), rating: 1900, dwzIndex: 65, validityPeriod: "202601" },
      { observedAt: new Date("2026-02-01"), rating: 1912, dwzIndex: 66, validityPeriod: "202606" },
    ]);
    const res = await loadRatingHistory({ pkz: "NU1", fideId: null });
    expect(res.DWZ.map((p) => p.rating)).toEqual([1900, 1912]);
    expect(res.DWZ.map((p) => p.delta)).toEqual([0, 12]);
    expect(res.DWZ[1].cumulativeDelta).toBe(12);
  });

  it("orders each query by observedAt ascending", async () => {
    findMany.mockResolvedValue([]);
    await loadRatingHistory({ pkz: "NU1", fideId: null });
    expect(findMany.mock.calls[0][0].orderBy).toEqual({ observedAt: "asc" });
  });
});

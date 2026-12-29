// Unit coverage for percentile-history.ts (previously the only profile
// module without a test file — audit batch 11). Mirrors the sibling
// rating-history.test.ts: per-type subjectKey routing, null-key skips,
// row→point mapping and the birthYear pick.

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { percentileSnapshot: { findMany: vi.fn() } },
}));

import { loadPercentileHistory } from "../percentile-history";
import { db } from "@/lib/db";

const findMany = db.percentileSnapshot.findMany as unknown as ReturnType<
  typeof vi.fn
>;

beforeEach(() => findMany.mockReset());

describe("loadPercentileHistory", () => {
  it("queries DWZ by pkz and each FIDE type by fideId, ordered by observedAt asc", async () => {
    findMany.mockResolvedValue([]);
    await loadPercentileHistory({ pkz: "NU4323350", fideId: "16225546" });

    const wheres = findMany.mock.calls.map((c) => c[0].where);
    expect(wheres).toContainEqual({ type: "DWZ", subjectKey: "NU4323350" });
    expect(wheres).toContainEqual({ type: "FIDE_STANDARD", subjectKey: "16225546" });
    expect(wheres).toContainEqual({ type: "FIDE_RAPID", subjectKey: "16225546" });
    expect(wheres).toContainEqual({ type: "FIDE_BLITZ", subjectKey: "16225546" });
    expect(findMany).toHaveBeenCalledTimes(4);
    for (const [args] of findMany.mock.calls) {
      expect(args.orderBy).toEqual({ observedAt: "asc" });
    }
  });

  it("skips types whose subject key is null (no query, empty series)", async () => {
    findMany.mockResolvedValue([]);
    const res = await loadPercentileHistory({ pkz: "NU1", fideId: null });

    expect(findMany).toHaveBeenCalledTimes(1); // DWZ only
    expect(findMany.mock.calls[0][0].where).toEqual({ type: "DWZ", subjectKey: "NU1" });
    expect(res.series.FIDE_STANDARD).toEqual([]);
    expect(res.series.FIDE_RAPID).toEqual([]);
    expect(res.series.FIDE_BLITZ).toEqual([]);
  });

  it("returns all-empty series and birthYear null when both keys are null", async () => {
    const res = await loadPercentileHistory({ pkz: null, fideId: null });
    expect(findMany).not.toHaveBeenCalled();
    expect(res).toEqual({
      series: { DWZ: [], FIDE_STANDARD: [], FIDE_RAPID: [], FIDE_BLITZ: [] },
      birthYear: null,
    });
  });

  it("maps rows to points (birthYear stripped from points, kept once at top level)", async () => {
    findMany.mockResolvedValue([
      { observedAt: new Date("2026-01-01"), percentile: 87.5, cohortSize: 412, birthYear: 2012 },
      { observedAt: new Date("2026-02-01"), percentile: 91.2, cohortSize: 415, birthYear: 2012 },
    ]);
    const res = await loadPercentileHistory({ pkz: "NU1", fideId: null });
    expect(res.birthYear).toBe(2012);
    expect(res.series.DWZ).toEqual([
      { observedAt: new Date("2026-01-01"), percentile: 87.5, cohortSize: 412 },
      { observedAt: new Date("2026-02-01"), percentile: 91.2, cohortSize: 415 },
    ]);
  });

  it("birthYear stays null when every queried type returns no rows", async () => {
    findMany.mockResolvedValue([]);
    const res = await loadPercentileHistory({ pkz: "NU1", fideId: "16225546" });
    expect(res.birthYear).toBeNull();
  });
});

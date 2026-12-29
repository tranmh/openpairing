import { describe, it, expect } from "vitest";
import { buildCareerDwzSeries, type CareerDwzInput } from "../career-dwz";

function input(p: Partial<CareerDwzInput> & { tournamentId: string }): CareerDwzInput {
  const ratingOld = p.ratingOld ?? 1500;
  const ratingNew = "ratingNew" in p ? (p.ratingNew as number | null) : null;
  // Auto-derive delta when ratingNew is provided but delta isn't, mirroring
  // how upstream callers compose CareerDwzInput from DWZ snapshots.
  const delta =
    "delta" in p ? (p.delta as number | null) : ratingNew !== null ? ratingNew - ratingOld : null;
  return {
    tournamentName: p.tournamentName ?? "T",
    tournamentDate: p.tournamentDate ?? null,
    tournamentId: p.tournamentId,
    ratingOld,
    ratingNew,
    delta,
  };
}

describe("buildCareerDwzSeries — empty / single-tournament", () => {
  it("returns empty array for empty input", () => {
    expect(buildCareerDwzSeries([])).toEqual([]);
  });

  it("returns a single point when given one tournament with a final rating", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingOld: 1500,
        ratingNew: 1520,
        delta: 20,
      }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ tournamentId: "t1", ratingNew: 1520, delta: 20 });
  });

  it("skips tournaments with null ratingNew (player had no rated games)", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingOld: 1500,
        ratingNew: null,
      }),
    ]);
    expect(out).toEqual([]);
  });
});

describe("buildCareerDwzSeries — chronological ordering", () => {
  it("sorts by tournamentDate ascending regardless of input order", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t2",
        tournamentDate: new Date("2026-03-01"),
        ratingNew: 1530,
      }),
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingNew: 1520,
      }),
      input({
        tournamentId: "t3",
        tournamentDate: new Date("2026-05-01"),
        ratingNew: 1545,
      }),
    ]);
    expect(out.map((r) => r.tournamentId)).toEqual(["t1", "t2", "t3"]);
  });

  it("places null-date tournaments at the start (treated as oldest)", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "tDated",
        tournamentDate: new Date("2026-03-01"),
        ratingNew: 1550,
      }),
      input({
        tournamentId: "tUndated",
        tournamentDate: null,
        ratingNew: 1500,
      }),
    ]);
    expect(out.map((r) => r.tournamentId)).toEqual(["tUndated", "tDated"]);
  });
});

describe("buildCareerDwzSeries — chaining + delta", () => {
  it("emits a continuous series — each ratingNew becomes the next ratingOld for context", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingOld: 1500,
        ratingNew: 1520,
        delta: 20,
      }),
      input({
        tournamentId: "t2",
        tournamentDate: new Date("2026-03-01"),
        ratingOld: 1520,
        ratingNew: 1545,
        delta: 25,
      }),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].ratingNew).toBe(1520);
    expect(out[1].ratingNew).toBe(1545);
    expect(out[1].cumulativeDelta).toBe(45);
  });

  it("computes cumulativeDelta from the first tournament's ratingOld", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingOld: 1500,
        ratingNew: 1480,
        delta: -20,
      }),
      input({
        tournamentId: "t2",
        tournamentDate: new Date("2026-03-01"),
        ratingOld: 1480,
        ratingNew: 1530,
        delta: 50,
      }),
    ]);
    expect(out[0].cumulativeDelta).toBe(-20);
    expect(out[1].cumulativeDelta).toBe(30);
  });
});

describe("buildCareerDwzSeries — gap handling", () => {
  it("includes a tournament with null ratingNew between rated tournaments? No — it's skipped", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingOld: 1500,
        ratingNew: 1520,
        delta: 20,
      }),
      input({
        tournamentId: "tGap",
        tournamentDate: new Date("2026-02-01"),
        ratingOld: 1520,
        ratingNew: null, // unrated tournament
        delta: null,
      }),
      input({
        tournamentId: "t2",
        tournamentDate: new Date("2026-03-01"),
        ratingOld: 1520,
        ratingNew: 1545,
        delta: 25,
      }),
    ]);
    expect(out.map((r) => r.tournamentId)).toEqual(["t1", "t2"]);
  });
});

describe("buildCareerDwzSeries — career start / end / overall", () => {
  it("careerStart equals the earliest ratingOld", () => {
    const out = buildCareerDwzSeries([
      input({
        tournamentId: "t1",
        tournamentDate: new Date("2026-01-01"),
        ratingOld: 1500,
        ratingNew: 1520,
      }),
      input({
        tournamentId: "t2",
        tournamentDate: new Date("2026-02-01"),
        ratingOld: 1520,
        ratingNew: 1540,
      }),
    ]);
    expect(out[0].careerStart).toBe(1500);
    expect(out[1].careerStart).toBe(1500);
  });
});

/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    categoryConfig: { findUnique: vi.fn() },
    // Stage pipeline (Phase 10). Every snapshot builder resolves the pipeline
    // first; a single-stage tournament returns an EMPTY stage list, which is what
    // keeps these snapshots byte-identical to their pre-pipeline shape.
    stage: { findMany: vi.fn(async () => []) },
    stageSlot: { findMany: vi.fn(async () => []) },
    stageGroup: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(),
}));
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: vi.fn(),
}));

import { db } from "@/lib/db";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { getStandingsSnapshot } from "@/lib/kiosk/snapshots";

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockRounds = vi.mocked(db.round.findMany);
const mockPlayers = vi.mocked(db.player.findMany);
const mockCategory = vi.mocked(db.categoryConfig.findUnique);
const mockCalc = vi.mocked(calculateStandings);

function row(id: string, name: string, score: number) {
  return {
    playerId: id,
    name,
    rating: 1800,
    score,
    rank: 1,
    tiebreaks: [],
    withdrawn: false,
    ratingNational: 1800,
    ratingInternational: 0,
  };
}

describe("getStandingsSnapshot with categoryId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTournament.mockResolvedValue({
      id: "t1",
      name: "Test",
      type: "SWISS",
      rounds: 5,
      koBracketFormat: null,
      koGrandFinalMode: null,
      ratedFide: false,
      fideRatingType: "NONE",
      sortingDisplay: "NATIONAL",
    } as never);
    mockRounds.mockResolvedValue([{ roundNumber: 3 }] as never);
  });

  it("returns only players matching the category", async () => {
    mockCalc.mockResolvedValue({
      rows: [
        row("p1", "Junior A", 2),
        row("p2", "Senior B", 3),
        row("p3", "Junior C", 1),
        // Distinct source ranks: a shared one stays shared (F-B6).
      ].map((r, i) => ({ ...r, rank: i + 1 })),
      tiebreakColumns: [],
      droppedTiebreaks: [],
    } as never);
    // U18 category: only players born >= 2008
    mockCategory.mockResolvedValue({
      id: "c1",
      tournamentId: "t1",
      type: "AGE",
      maxValue: 2008,
      genderFilter: null,
    } as never);
    mockPlayers.mockResolvedValue([
      { id: "p1", birthDate: new Date("2010-01-01"), ratingNational: 1800, ratingInternational: 0, sex: null },
      { id: "p2", birthDate: new Date("1980-01-01"), ratingNational: 1800, ratingInternational: 0, sex: null },
      { id: "p3", birthDate: new Date("2012-01-01"), ratingNational: 1800, ratingInternational: 0, sex: null },
    ] as never);

    const snap = await getStandingsSnapshot("t1", 3, "c1");
    expect(snap.variant).toBe("individual");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.rows.map((r) => r.playerId)).toEqual(["p1", "p3"]);
    // ranks re-assigned within the filtered list
    expect(snap.rows.map((r) => r.rank)).toEqual([1, 2]);
  });

  it("honors a RATING band's lower bound (minValue)", async () => {
    mockCalc.mockResolvedValue({
      rows: [
        row("p1", "Below band", 2),
        row("p2", "In band", 3),
        row("p3", "Above band", 1),
      ],
      tiebreakColumns: [],
      droppedTiebreaks: [],
    } as never);
    // Prize band 1850–1999: minValue 1850 (inclusive), maxValue 2000 (exclusive).
    mockCategory.mockResolvedValue({
      id: "c2",
      tournamentId: "t1",
      type: "RATING",
      minValue: 1850,
      maxValue: 2000,
      genderFilter: null,
    } as never);
    mockPlayers.mockResolvedValue([
      { id: "p1", birthDate: null, ratingNational: 1700, ratingInternational: 0, sex: null },
      { id: "p2", birthDate: null, ratingNational: 1900, ratingInternational: 0, sex: null },
      { id: "p3", birthDate: null, ratingNational: 2100, ratingInternational: 0, sex: null },
    ] as never);

    const snap = await getStandingsSnapshot("t1", 3, "c2");
    if (snap.variant !== "individual") throw new Error("expected individual");
    // Only the in-band player survives — the sub-1850 player must NOT leak in.
    expect(snap.rows.map((r) => r.playerId)).toEqual(["p2"]);
  });

  it("returns all players when categoryId is omitted", async () => {
    mockCalc.mockResolvedValue({
      rows: [row("p1", "A", 2), row("p2", "B", 3)],
      tiebreakColumns: [],
      droppedTiebreaks: [],
    } as never);

    const snap = await getStandingsSnapshot("t1", 3);
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.rows.map((r) => r.playerId)).toEqual(["p1", "p2"]);
    expect(mockCategory).not.toHaveBeenCalled();
  });

  it("ignores a category that does not belong to the tournament", async () => {
    mockCalc.mockResolvedValue({
      rows: [row("p1", "A", 2), row("p2", "B", 3)],
      tiebreakColumns: [],
      droppedTiebreaks: [],
    } as never);
    mockCategory.mockResolvedValue(null as never);

    const snap = await getStandingsSnapshot("t1", 3, "missing");
    if (snap.variant !== "individual") throw new Error("expected individual");
    expect(snap.rows.map((r) => r.playerId)).toEqual(["p1", "p2"]);
  });
});

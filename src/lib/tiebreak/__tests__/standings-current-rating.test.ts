import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "@/lib/db";
import type { SortingDisplay } from "@/generated/prisma/client";
import { calculateStandings } from "../calculator";

/**
 * `rating` vs `currentRating` on StandingsRow.
 *
 * `rating` (frozen, FIDE-conform) is what the standings sort and tiebreak
 * formulas use; `currentRating` (live) is purely a UI signal — the standings
 * page renders it next to `rating` when the values differ. The two fields
 * come from different sources:
 *   - `rating`        → the rating at the start (atStart, else live)
 *   - `currentRating` → the live rating only
 *
 * If a refactor collapsed them, mid-tournament rating edits would either
 * propagate into pairings / tiebreaks (bad) or never show up in the UI.
 */
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

function player(atStart: { national: number | null; international: number | null }) {
  return {
    id: "p1",
    name: "Anna",
    active: true,
    ratingNational: 2000,
    ratingInternational: 2100,
    ratingNationalAtStart: atStart.national,
    ratingInternationalAtStart: atStart.international,
    startingRank: 1,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    kFactor: null,
    birthDate: null,
  };
}

function setup(sortingDisplay: SortingDisplay, p: ReturnType<typeof player>) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay,
    pointsForBye: 1,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
  } as never);
  mockedDb.player.findMany.mockResolvedValue([p] as never);
  mockedDb.round.findMany.mockResolvedValue([] as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("calculateStandings builds StandingsRow with rating + currentRating", () => {
  it("`rating` is the rating at the start (FIDE-conform), `currentRating` the live one", async () => {
    setup("NATIONAL_RATING", player({ national: 1900, international: 2050 }));
    const { rows } = await calculateStandings("t1");
    expect(rows[0]).toMatchObject({ rating: 1900, currentRating: 2000 });
  });

  it("follows the sorting display for both (international)", async () => {
    setup("INTERNATIONAL_RATING", player({ national: 1900, international: 2050 }));
    const { rows } = await calculateStandings("t1");
    expect(rows[0]).toMatchObject({ rating: 2050, currentRating: 2100 });
  });

  it("without a snapshot at the start both are the live rating", async () => {
    setup("NATIONAL_RATING", player({ national: null, international: null }));
    const { rows } = await calculateStandings("t1");
    expect(rows[0]).toMatchObject({ rating: 2000, currentRating: 2000 });
  });

  it("loads ratingNationalAtStart + ratingInternationalAtStart from the DB", async () => {
    setup("NATIONAL_RATING", player({ national: 1900, international: 2050 }));
    await calculateStandings("t1");
    const query = mockedDb.player.findMany.mock.calls[0][0] as { select: Record<string, boolean> };
    expect(query.select).toMatchObject({
      ratingNational: true,
      ratingInternational: true,
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
    });
  });
});

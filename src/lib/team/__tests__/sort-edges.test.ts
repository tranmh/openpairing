import { describe, it, expect } from "vitest";
import { sortTeams, getTeamAverageRating, type TeamForSort } from "../sort";

function makeTeam(id: string, name: string, ratings: number[]): TeamForSort {
  return {
    id,
    name,
    members: ratings.map((r) => ({
      player: { ratingNational: r, ratingInternational: r },
    })),
  };
}

describe("sortTeams — manual mode edges", () => {
  const teamA = makeTeam("a", "Alpha", [2400]);
  const teamB = makeTeam("b", "Bravo", [2300]);
  const teamC = makeTeam("c", "Charlie", [2200]);

  it("manual mode without a manualOrder leaves the input order unchanged", () => {
    const result = sortTeams([teamC, teamA, teamB], "manual", "NATIONAL_RATING");
    expect(result.map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  it("teams missing from manualOrder sort after the listed ones (never the top seed)", () => {
    // "b" is not in the manual order — e.g. a team added after the order was
    // chosen. It goes last (the route refuses such an order; this is the
    // pure fallback), never to the front.
    const result = sortTeams(
      [teamA, teamB, teamC],
      "manual",
      "NATIONAL_RATING",
      ["c", "a"],
    );
    expect(result.map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  it("does not mutate the input array", () => {
    const input = [teamC, teamA];
    sortTeams(input, "alphabetical", "NATIONAL_RATING");
    expect(input.map((t) => t.id)).toEqual(["c", "a"]);
  });
});

describe("getTeamAverageRating — rounding and eligibility edges", () => {
  it("rounds .5 averages up (Math.round): (2001 + 2000) / 2 -> 2001", () => {
    const members = [
      { boardNumber: 1, player: { ratingNational: 2001, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: 2000, ratingInternational: 0 } },
    ];
    expect(getTeamAverageRating(members, 2, "NATIONAL_RATING")).toBe(2001);
  });

  it("rounds below .5 down: (2000 + 2001 + 2001) / 3 = 2000.67 -> 2001, (2000+2000+2001)/3 -> 2000", () => {
    const up = [
      { boardNumber: 1, player: { ratingNational: 2000, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: 2001, ratingInternational: 0 } },
      { boardNumber: 3, player: { ratingNational: 2001, ratingInternational: 0 } },
    ];
    expect(getTeamAverageRating(up, 3, "NATIONAL_RATING")).toBe(2001);
    const down = [
      { boardNumber: 1, player: { ratingNational: 2000, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: 2000, ratingInternational: 0 } },
      { boardNumber: 3, player: { ratingNational: 2001, ratingInternational: 0 } },
    ];
    expect(getTeamAverageRating(down, 3, "NATIONAL_RATING")).toBe(2000);
  });

  it("boardCount 0 leaves no eligible members -> 0", () => {
    const members = [
      { boardNumber: 1, player: { ratingNational: 2400, ratingInternational: 0 } },
    ];
    expect(getTeamAverageRating(members, 0, "NATIONAL_RATING")).toBe(0);
  });

  it("boardNumber exactly equal to boardCount is eligible (inclusive boundary)", () => {
    const members = [
      { boardNumber: 4, player: { ratingNational: 1800, ratingInternational: 0 } },
      { boardNumber: 5, player: { ratingNational: 1000, ratingInternational: 0 } },
    ];
    expect(getTeamAverageRating(members, 4, "NATIONAL_RATING")).toBe(1800);
  });
});

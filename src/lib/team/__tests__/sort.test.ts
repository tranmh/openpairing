import { describe, it, expect } from "vitest";
import { sortTeams, type TeamForSort, getTeamAverageRating } from "../sort";
import { isTeamListSortedByAvgRating, type RankedTeam } from "../check-order";

function makeTeam(
  id: string,
  name: string,
  ratings: number[]
): TeamForSort {
  return {
    id,
    name,
    members: ratings.map((r) => ({
      player: { ratingNational: r, ratingInternational: r },
    })),
  };
}

/** Build a team with distinct national/international ratings per member. */
function makeTeamNI(
  id: string,
  name: string,
  members: { nat: number; int: number }[]
): TeamForSort {
  return {
    id,
    name,
    members: members.map((m) => ({
      player: { ratingNational: m.nat, ratingInternational: m.int },
    })),
  };
}

describe("sortTeams", () => {
  const teamA = makeTeam("a", "Alpha", [2400, 2200]);
  const teamB = makeTeam("b", "Bravo", [2600, 2500]);
  const teamC = makeTeam("c", "Charlie", [2100, 2000]);

  it("sorts alphabetically by team name", () => {
    const result = sortTeams([teamC, teamA, teamB], "alphabetical", "NATIONAL_RATING");
    expect(result.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("sorts by average national rating descending", () => {
    const result = sortTeams([teamA, teamC, teamB], "rating_avg", "NATIONAL_RATING");
    // B avg=2550, A avg=2300, C avg=2050
    expect(result.map((t) => t.id)).toEqual(["b", "a", "c"]);
  });

  it("sorts by average international rating descending", () => {
    const result = sortTeams([teamA, teamC, teamB], "rating_avg", "INTERNATIONAL_RATING");
    expect(result.map((t) => t.id)).toEqual(["b", "a", "c"]);
  });

  it("applies manual order from provided team IDs", () => {
    const result = sortTeams(
      [teamA, teamB, teamC],
      "manual",
      "NATIONAL_RATING",
      ["c", "a", "b"]
    );
    expect(result.map((t) => t.id)).toEqual(["c", "a", "b"]);
  });

  it("produces a random permutation (shuffle)", () => {
    // Run 20 shuffles — at least one should differ from original order
    const original = [teamA, teamB, teamC];
    let foundDifferent = false;
    for (let i = 0; i < 20; i++) {
      const result = sortTeams([...original], "random", "NATIONAL_RATING");
      if (result.map((t) => t.id).join() !== "a,b,c") {
        foundDifferent = true;
        break;
      }
    }
    expect(foundDifferent).toBe(true);
  });

  it("handles teams with no members for rating_avg sort", () => {
    const empty: TeamForSort = { id: "e", name: "Empty", members: [] };
    const result = sortTeams([teamA, empty], "rating_avg", "NATIONAL_RATING");
    // teamA avg=2300 > empty avg=0
    expect(result.map((t) => t.id)).toEqual(["a", "e"]);
  });

  it("breaks rating_avg ties by team name ascending (deterministic)", () => {
    // Two teams with identical avg = 2100, names "Zeta" and "Alpha"
    const zeta = makeTeam("z", "Zeta", [2100, 2100]);
    const alpha = makeTeam("alph", "Alpha", [2200, 2000]);
    const result = sortTeams([zeta, alpha], "rating_avg", "NATIONAL_RATING");
    // Alpha must come first alphabetically when avg is equal
    expect(result.map((t) => t.id)).toEqual(["alph", "z"]);
  });

  it("rating_avg sort is idempotent when already sorted (consistent with preflight check)", () => {
    const t1 = makeTeam("t1", "Alpha", [2100, 2100]); // avg 2100
    const t2 = makeTeam("t2", "Bravo", [2100, 2100]); // avg 2100
    const t3 = makeTeam("t3", "Charlie", [2100, 2100]); // avg 2100
    const first = sortTeams([t3, t1, t2], "rating_avg", "NATIONAL_RATING");
    const second = sortTeams(first, "rating_avg", "NATIONAL_RATING");
    expect(first.map((t) => t.id)).toEqual(second.map((t) => t.id));
  });
});

describe("sortTeams rating_avg honors all SortingDisplay modes", () => {
  // Team A: national 1000, international 2600 (only high on international/max)
  // Team B: national 2000, international 1800 (only high on national)
  // Under a national-only average: A=1000 < B=2000 -> B first (WRONG for these modes)
  // Under the correct per-player rating selection: A=2600 > B=2000 -> A first
  const teamA = makeTeamNI("a", "Alpha", [{ nat: 1000, int: 2600 }]);
  const teamB = makeTeamNI("b", "Bravo", [{ nat: 2000, int: 1800 }]);

  it("RATING_MAX: picks max(nat, int) per player, not national-only", () => {
    const result = sortTeams([teamB, teamA], "rating_avg", "RATING_MAX");
    expect(result.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("INTERNATIONAL_RATING_ONLY: uses international rating, not national", () => {
    const result = sortTeams([teamB, teamA], "rating_avg", "INTERNATIONAL_RATING_ONLY");
    expect(result.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("INT_THEN_NAT_RATING: prefers international when present", () => {
    const result = sortTeams([teamB, teamA], "rating_avg", "INT_THEN_NAT_RATING");
    expect(result.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("NAT_THEN_INT_RATING: prefers national when present (control differs from INT_THEN_NAT)", () => {
    // With NAT_THEN_INT_RATING, both players have a national rating > 0, so
    // national is used for both: A=1000 < B=2000 -> B first.
    const result = sortTeams([teamA, teamB], "rating_avg", "NAT_THEN_INT_RATING");
    expect(result.map((t) => t.id)).toEqual(["b", "a"]);
  });

  it("NATIONAL_RATING control: unaffected, stays national-only", () => {
    const result = sortTeams([teamA, teamB], "rating_avg", "NATIONAL_RATING");
    expect(result.map((t) => t.id)).toEqual(["b", "a"]);
  });

  it("sortTeams order agrees with isTeamListSortedByAvgRating for RATING_MAX", () => {
    const sorted = sortTeams([teamB, teamA], "rating_avg", "RATING_MAX");
    const ranked: RankedTeam[] = sorted.map((t, i) => ({
      id: t.id,
      name: t.name,
      startingRank: i + 1,
      members: t.members,
    }));
    expect(isTeamListSortedByAvgRating(ranked, "RATING_MAX")).toBe(true);
  });

  it("sortTeams order agrees with isTeamListSortedByAvgRating for INTERNATIONAL_RATING_ONLY", () => {
    const sorted = sortTeams([teamB, teamA], "rating_avg", "INTERNATIONAL_RATING_ONLY");
    const ranked: RankedTeam[] = sorted.map((t, i) => ({
      id: t.id,
      name: t.name,
      startingRank: i + 1,
      members: t.members,
    }));
    expect(isTeamListSortedByAvgRating(ranked, "INTERNATIONAL_RATING_ONLY")).toBe(true);
  });

  it("sortTeams order agrees with isTeamListSortedByAvgRating for INT_THEN_NAT_RATING", () => {
    const sorted = sortTeams([teamB, teamA], "rating_avg", "INT_THEN_NAT_RATING");
    const ranked: RankedTeam[] = sorted.map((t, i) => ({
      id: t.id,
      name: t.name,
      startingRank: i + 1,
      members: t.members,
    }));
    expect(isTeamListSortedByAvgRating(ranked, "INT_THEN_NAT_RATING")).toBe(true);
  });

  it("sortTeams order agrees with isTeamListSortedByAvgRating for NAT_THEN_INT_RATING", () => {
    const sorted = sortTeams([teamA, teamB], "rating_avg", "NAT_THEN_INT_RATING");
    const ranked: RankedTeam[] = sorted.map((t, i) => ({
      id: t.id,
      name: t.name,
      startingRank: i + 1,
      members: t.members,
    }));
    expect(isTeamListSortedByAvgRating(ranked, "NAT_THEN_INT_RATING")).toBe(true);
  });
});

describe("getTeamAverageRating", () => {
  it("computes average of first N members by board number using national rating", () => {
    const members = [
      { boardNumber: 1, player: { ratingNational: 2400, ratingInternational: 2450 } },
      { boardNumber: 2, player: { ratingNational: 2200, ratingInternational: 2250 } },
      { boardNumber: 3, player: { ratingNational: 2000, ratingInternational: 2050 } },
      { boardNumber: 4, player: { ratingNational: 1800, ratingInternational: 1850 } },
    ];
    expect(getTeamAverageRating(members, 2, "NATIONAL_RATING")).toBe(2300);
  });

  it("uses international rating when sortingDisplay says so", () => {
    const members = [
      { boardNumber: 1, player: { ratingNational: 2400, ratingInternational: 2500 } },
      { boardNumber: 2, player: { ratingNational: 2200, ratingInternational: 2300 } },
    ];
    expect(getTeamAverageRating(members, 2, "INTERNATIONAL_RATING")).toBe(2400);
  });

  it("returns 0 for empty members", () => {
    expect(getTeamAverageRating([], 4, "NATIONAL_RATING")).toBe(0);
  });

  it("only counts members with boardNumber <= boardCount", () => {
    const members = [
      { boardNumber: 1, player: { ratingNational: 2400, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: 2200, ratingInternational: 0 } },
      { boardNumber: 5, player: { ratingNational: 1000, ratingInternational: 0 } },
    ];
    expect(getTeamAverageRating(members, 4, "NATIONAL_RATING")).toBe(2300);
  });
});

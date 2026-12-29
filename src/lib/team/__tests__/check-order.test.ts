import { describe, test, expect } from "vitest";
import {
  isTeamListSortedByAvgRating,
  findBoardOrderViolations,
  type RankedTeam,
  type TeamWithBoards,
} from "../check-order";

function team(
  id: string,
  name: string,
  startingRank: number,
  ratings: number[]
): RankedTeam {
  return {
    id,
    name,
    startingRank,
    members: ratings.map((r) => ({
      player: { ratingNational: r, ratingInternational: r },
    })),
  };
}

function teamBoards(
  id: string,
  name: string,
  boards: { boardNumber: number; rating: number }[]
): TeamWithBoards {
  return {
    id,
    name,
    members: boards.map((b) => ({
      boardNumber: b.boardNumber,
      player: { ratingNational: b.rating, ratingInternational: b.rating },
    })),
  };
}

describe("isTeamListSortedByAvgRating", () => {
  test("empty list is sorted", () => {
    expect(isTeamListSortedByAvgRating([], "NATIONAL_RATING")).toBe(true);
  });

  test("single team is sorted", () => {
    expect(
      isTeamListSortedByAvgRating(
        [team("a", "A", 1, [2000, 1800])],
        "NATIONAL_RATING"
      )
    ).toBe(true);
  });

  test("correctly sorted by avg rating returns true", () => {
    const teams = [
      team("b", "Bravo", 1, [2600, 2500]), // avg 2550
      team("a", "Alpha", 2, [2400, 2200]), // avg 2300
      team("c", "Charlie", 3, [2100, 2000]), // avg 2050
    ];
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(true);
  });

  test("inversion returns false", () => {
    const teams = [
      team("a", "Alpha", 1, [2400, 2200]), // avg 2300
      team("b", "Bravo", 2, [2600, 2500]), // avg 2550 — should be first!
      team("c", "Charlie", 3, [2100, 2000]),
    ];
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(false);
  });

  test("equal averages sorted by name ascending is acceptable", () => {
    const teams = [
      team("a", "Alpha", 1, [2200, 2000]), // avg 2100
      team("b", "Bravo", 2, [2100, 2100]), // avg 2100
    ];
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(true);
  });

  test("equal averages with names in reverse order returns false", () => {
    const teams = [
      team("z", "Zeta", 1, [2200, 2000]), // avg 2100
      team("a", "Alpha", 2, [2100, 2100]), // avg 2100
    ];
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(false);
  });

  test("uses INTERNATIONAL_RATING when configured", () => {
    const teams = [
      {
        id: "a",
        name: "A",
        startingRank: 1,
        members: [
          { player: { ratingNational: 1000, ratingInternational: 2500 } },
          { player: { ratingNational: 1000, ratingInternational: 2400 } },
        ],
      },
      {
        id: "b",
        name: "B",
        startingRank: 2,
        members: [
          { player: { ratingNational: 2600, ratingInternational: 2200 } },
          { player: { ratingNational: 2500, ratingInternational: 2100 } },
        ],
      },
    ];
    expect(isTeamListSortedByAvgRating(teams, "INTERNATIONAL_RATING")).toBe(true);
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(false);
  });

  test("input order doesn't matter — sorts by startingRank internally", () => {
    const teams = [
      team("c", "Charlie", 3, [2100, 2000]),
      team("a", "Alpha", 2, [2400, 2200]),
      team("b", "Bravo", 1, [2600, 2500]),
    ];
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(true);
  });

  test("empty team (no members) treated as avg 0", () => {
    const teams = [
      team("a", "A", 1, [2000]),
      { id: "b", name: "B", startingRank: 2, members: [] },
    ];
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(true);
  });
});

describe("findBoardOrderViolations", () => {
  test("empty list returns empty", () => {
    expect(findBoardOrderViolations([], "NATIONAL_RATING")).toEqual([]);
  });

  test("valid board order (rating desc by board asc) returns empty", () => {
    const teams = [
      teamBoards("a", "Alpha", [
        { boardNumber: 1, rating: 2400 },
        { boardNumber: 2, rating: 2200 },
        { boardNumber: 3, rating: 2000 },
      ]),
    ];
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([]);
  });

  test("flags a single team with inversion", () => {
    const teams = [
      teamBoards("a", "Alpha", [
        { boardNumber: 1, rating: 2000 },
        { boardNumber: 2, rating: 2400 }, // should be on board 1
      ]),
    ];
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([
      { teamId: "a", teamName: "Alpha" },
    ]);
  });

  test("equal ratings treated as sorted", () => {
    const teams = [
      teamBoards("a", "A", [
        { boardNumber: 1, rating: 2000 },
        { boardNumber: 2, rating: 2000 },
        { boardNumber: 3, rating: 2000 },
      ]),
    ];
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([]);
  });

  test("returns only the offending teams, preserving team-list order", () => {
    const teams = [
      teamBoards("good", "Good", [
        { boardNumber: 1, rating: 2400 },
        { boardNumber: 2, rating: 2200 },
      ]),
      teamBoards("bad1", "BadOne", [
        { boardNumber: 1, rating: 2000 },
        { boardNumber: 2, rating: 2300 },
      ]),
      teamBoards("bad2", "BadTwo", [
        { boardNumber: 1, rating: 1500 },
        { boardNumber: 2, rating: 1800 },
      ]),
    ];
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([
      { teamId: "bad1", teamName: "BadOne" },
      { teamId: "bad2", teamName: "BadTwo" },
    ]);
  });

  test("empty team is not flagged", () => {
    const teams = [
      teamBoards("a", "A", []),
      teamBoards("b", "B", [{ boardNumber: 1, rating: 2000 }]),
    ];
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([]);
  });

  test("uses INTERNATIONAL_RATING when configured", () => {
    const teams = [
      {
        id: "a",
        name: "A",
        members: [
          {
            boardNumber: 1,
            player: { ratingNational: 1000, ratingInternational: 2400 },
          },
          {
            boardNumber: 2,
            player: { ratingNational: 2000, ratingInternational: 2200 },
          },
        ],
      },
    ];
    expect(findBoardOrderViolations(teams, "INTERNATIONAL_RATING")).toEqual([]);
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([
      { teamId: "a", teamName: "A" },
    ]);
  });

  test("RATING_MAX uses the higher of the two per player", () => {
    const teams = [
      teamBoards("a", "A", [
        { boardNumber: 1, rating: 2400 },
        { boardNumber: 2, rating: 2200 },
      ]),
    ];
    expect(findBoardOrderViolations(teams, "RATING_MAX")).toEqual([]);
  });

  test("input order of members doesn't matter — we sort by boardNumber", () => {
    const teams = [
      {
        id: "a",
        name: "A",
        members: [
          {
            boardNumber: 3,
            player: { ratingNational: 2000, ratingInternational: 2000 },
          },
          {
            boardNumber: 1,
            player: { ratingNational: 2400, ratingInternational: 2400 },
          },
          {
            boardNumber: 2,
            player: { ratingNational: 2200, ratingInternational: 2200 },
          },
        ],
      },
    ];
    expect(findBoardOrderViolations(teams, "NATIONAL_RATING")).toEqual([]);
  });
});

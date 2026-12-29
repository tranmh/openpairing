import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn() },
    categoryConfig: { findUnique: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { filterRowsByCategoryId, loadCategoryPlayerMap } from "../load-filter";

const findPlayers = vi.mocked(db.player.findMany);
const findCategory = vi.mocked(db.categoryConfig.findUnique);

const PLAYERS = [
  { id: "p1", birthDate: new Date("2010-03-04T00:00:00Z"), ratingNational: 2100, ratingInternational: 2150, sex: "F", klassenstufe: "Kl 5/7" },
  { id: "p2", birthDate: new Date("1960-07-08T00:00:00Z"), ratingNational: 2000, ratingInternational: 0, sex: "M", klassenstufe: null },
  { id: "p3", birthDate: null, ratingNational: 1500, ratingInternational: 1550, sex: "F", klassenstufe: "4b" },
];

const PLAYER_QUERY = {
  // Withdrawn players included: they stay in the overall table (FINDING-14).
  where: { tournamentId: "t1" },
  select: { id: true, birthDate: true, ratingNational: true, ratingInternational: true, sex: true, klassenstufe: true },
};
const CATEGORY_QUERY = (id: string) => ({
  where: { id },
  select: { tournamentId: true, type: true, minValue: true, maxValue: true, genderFilter: true },
});

const ROWS = [
  { playerId: "p2", rank: 1, name: "B" },
  { playerId: "p1", rank: 2, name: "A" },
  { playerId: "p3", rank: 3, name: "C" },
  { playerId: "gone", rank: 4, name: "Unknown" },
];

beforeEach(() => {
  findPlayers.mockReset().mockResolvedValue(PLAYERS as never);
  findCategory.mockReset();
});

describe("loadCategoryPlayerMap", () => {
  it("loads the players, withdrawn ones included, and rates them by the sorting display", async () => {
    const national = await loadCategoryPlayerMap("t1", "NATIONAL_RATING");
    expect(findPlayers).toHaveBeenCalledWith(PLAYER_QUERY);
    expect([...national.keys()]).toEqual(["p1", "p2", "p3"]);
    expect(national.get("p1")).toEqual({ birthDate: PLAYERS[0].birthDate, rating: 2100, sex: "F", klassenstufe: "Kl 5/7" });

    const international = await loadCategoryPlayerMap("t1", "INTERNATIONAL_RATING");
    expect(international.get("p1")?.rating).toBe(2150);
  });
});

describe("filterRowsByCategoryId", () => {
  it("returns the same array without any query when no category id is given", async () => {
    for (const id of [undefined, ""]) {
      const result = await filterRowsByCategoryId(ROWS, "t1", id, "NATIONAL_RATING");
      expect(result).toBe(ROWS);
    }
    expect(findCategory).not.toHaveBeenCalled();
    expect(findPlayers).not.toHaveBeenCalled();
  });

  it("returns the rows unchanged for an unknown category id (no player query)", async () => {
    findCategory.mockResolvedValue(null as never);
    const result = await filterRowsByCategoryId(ROWS, "t1", "nope", "NATIONAL_RATING");
    expect(result).toBe(ROWS);
    expect(findCategory).toHaveBeenCalledWith(CATEGORY_QUERY("nope"));
    expect(findPlayers).not.toHaveBeenCalled();
  });

  it("returns the rows unchanged for a category of another tournament", async () => {
    findCategory.mockResolvedValue({ tournamentId: "other", type: "RATING", minValue: null, maxValue: 3000, genderFilter: null } as never);
    const result = await filterRowsByCategoryId(ROWS, "t1", "c9", "NATIONAL_RATING");
    expect(result).toBe(ROWS);
    expect(findPlayers).not.toHaveBeenCalled();
  });

  it("filters, keeps the row shape and re-ranks 1..n", async () => {
    findCategory.mockResolvedValue({ tournamentId: "t1", type: "RATING", minValue: null, maxValue: 2050, genderFilter: null } as never);
    const result = await filterRowsByCategoryId(ROWS, "t1", "c1", "NATIONAL_RATING");
    expect(findPlayers).toHaveBeenCalledWith(PLAYER_QUERY);
    // p1 (2100) is out; a row without a player of the tournament is dropped.
    expect(result).toEqual([
      { playerId: "p2", rank: 1, name: "B" },
      { playerId: "p3", rank: 2, name: "C" },
    ]);
  });

  it("applies minValue, the gender filter and AGE categories", async () => {
    findCategory.mockResolvedValue({ tournamentId: "t1", type: "RATING", minValue: 1600, maxValue: 2200, genderFilter: "F" } as never);
    expect(
      (await filterRowsByCategoryId(ROWS, "t1", "c2", "NATIONAL_RATING")).map((r) => r.playerId),
    ).toEqual(["p1"]);

    findCategory.mockResolvedValue({ tournamentId: "t1", type: "AGE", minValue: null, maxValue: 2005, genderFilter: null } as never);
    expect(
      (await filterRowsByCategoryId(ROWS, "t1", "c3", "NATIONAL_RATING")).map((r) => r.playerId),
    ).toEqual(["p1"]);
  });

  it("filters a GRADE category by the players' klassenstufe (FINDING-12)", async () => {
    findCategory.mockResolvedValue({ tournamentId: "t1", type: "GRADE", minValue: 3, maxValue: 4, genderFilter: null } as never);
    expect((await filterRowsByCategoryId(ROWS, "t1", "g1", "NATIONAL_RATING")).map((r) => r.playerId)).toEqual(["p3"]);
    findCategory.mockResolvedValue({ tournamentId: "t1", type: "GRADE", minValue: 5, maxValue: 7, genderFilter: null } as never);
    expect(await filterRowsByCategoryId(ROWS, "t1", "g2", "NATIONAL_RATING")).toEqual([{ playerId: "p1", rank: 1, name: "A" }]);
  });

  it("keeps a withdrawn player in the category table, as in the overall table (FINDING-14)", async () => {
    findPlayers.mockResolvedValue([...PLAYERS, { id: "w", birthDate: new Date("2016-05-01T00:00:00Z"), ratingNational: 0, ratingInternational: 0, sex: "M", klassenstufe: null }] as never);
    findCategory.mockResolvedValue({ tournamentId: "t1", type: "AGE", minValue: null, maxValue: 2005, genderFilter: null } as never);
    const rows = [...ROWS, { playerId: "w", rank: 5, name: "Withdrawn", withdrawn: true }];
    const result = await filterRowsByCategoryId(rows, "t1", "c5", "NATIONAL_RATING");
    expect(findPlayers).toHaveBeenCalledWith(PLAYER_QUERY);
    expect(result).toEqual([
      { playerId: "p1", rank: 1, name: "A" },
      { playerId: "w", rank: 2, name: "Withdrawn", withdrawn: true },
    ]);
  });

  it("treats a null maxValue as 0", async () => {
    findCategory.mockResolvedValue({ tournamentId: "t1", type: "RATING", minValue: null, maxValue: null, genderFilter: null } as never);
    expect(await filterRowsByCategoryId(ROWS, "t1", "c4", "NATIONAL_RATING")).toEqual([]);
  });
});

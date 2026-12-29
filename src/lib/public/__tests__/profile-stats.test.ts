/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";

import {
  buildProfileStatTiles,
  formatWinRate,
  isRated,
  mergeCurrentRatings,
  type ProfileActivity,
} from "../profile-stats";

const noActivity: ProfileActivity = { tournaments: 0, games: 0, wins: 0, draws: 0 };

describe("buildProfileStatTiles", () => {
  test("rating-only profile keeps the four rating tiles", () => {
    const tiles = buildProfileStatTiles({
      ratings: { DWZ: 1874 },
      dwzIndex: null,
      activity: noActivity,
    });
    expect(tiles.map((t) => t.id)).toEqual(["dwz", "elo", "rapid", "blitz"]);
  });

  test("the DWZ tile carries the evaluation index", () => {
    const tiles = buildProfileStatTiles({
      ratings: { DWZ: 1874 },
      dwzIndex: 63,
      activity: noActivity,
    });
    expect(tiles.find((t) => t.id === "dwz")?.value).toBe("1874 - 63");
  });

  test("absent ratings render the em-dash placeholder", () => {
    const tiles = buildProfileStatTiles({
      ratings: { DWZ: 1874 },
      dwzIndex: null,
      activity: noActivity,
    });
    expect(tiles.find((t) => t.id === "elo")?.value).toBe("—");
    expect(tiles.find((t) => t.id === "rapid")?.value).toBe("—");
    expect(tiles.find((t) => t.id === "blitz")?.value).toBe("—");
  });

  test("a player with games here gets rating tiles AND activity tiles, ratings first", () => {
    const tiles = buildProfileStatTiles({
      ratings: { DWZ: 1874, FIDE_STANDARD: 1902 },
      dwzIndex: 63,
      activity: { tournaments: 3, games: 21, wins: 10, draws: 4 },
    });
    expect(tiles.map((t) => t.id)).toEqual([
      "dwz",
      "elo",
      "rapid",
      "blitz",
      "tournaments",
      "games",
      "wins",
      "winRate",
    ]);
    expect(tiles.find((t) => t.id === "elo")?.value).toBe(1902);
    expect(tiles.find((t) => t.id === "tournaments")?.value).toBe(3);
    expect(tiles.find((t) => t.id === "games")?.value).toBe(21);
    expect(tiles.find((t) => t.id === "wins")?.value).toBe(10);
    expect(tiles.find((t) => t.id === "winRate")?.value).toBe("57%");
  });

  test("a player with games but no rating-list data gets only the activity tiles", () => {
    const tiles = buildProfileStatTiles({
      ratings: {},
      dwzIndex: null,
      activity: { tournaments: 3, games: 12, wins: 6, draws: 0 },
    });
    expect(tiles.map((t) => t.id)).toEqual(["tournaments", "games", "wins", "winRate"]);
  });

  test("a profile with neither ratings nor games still gets the zeroed activity tiles", () => {
    const tiles = buildProfileStatTiles({
      ratings: {},
      dwzIndex: null,
      activity: noActivity,
    });
    expect(tiles.map((t) => t.id)).toEqual(["tournaments", "games", "wins", "winRate"]);
    expect(tiles.map((t) => t.value)).toEqual([0, 0, 0, "—"]);
  });

  test("tile labels are i18n keys, never translated text", () => {
    const tiles = buildProfileStatTiles({
      ratings: { DWZ: 1874 },
      dwzIndex: null,
      activity: { tournaments: 1, games: 5, wins: 2, draws: 1 },
    });
    expect(tiles.find((t) => t.id === "dwz")).toMatchObject({
      ns: "ratingLookup",
      labelKey: "colDwz",
    });
    expect(tiles.find((t) => t.id === "elo")).toMatchObject({
      ns: "ratingLookup",
      labelKey: "colElo",
    });
    expect(tiles.find((t) => t.id === "rapid")).toMatchObject({
      ns: "ratingLookup",
      labelKey: "colRapid",
    });
    expect(tiles.find((t) => t.id === "blitz")).toMatchObject({
      ns: "ratingLookup",
      labelKey: "colBlitz",
    });
    expect(tiles.find((t) => t.id === "tournaments")).toMatchObject({
      ns: "playerProfile",
      labelKey: "tournaments",
    });
    expect(tiles.find((t) => t.id === "wins")).toMatchObject({
      ns: "playerProfile",
      labelKey: "wins",
    });
    expect(tiles.find((t) => t.id === "winRate")).toMatchObject({
      ns: "playerProfile",
      labelKey: "winRate",
    });
  });
});

describe("formatWinRate", () => {
  test("counts draws as half a point", () => {
    expect(formatWinRate({ tournaments: 1, games: 10, wins: 6, draws: 2 })).toBe("70%");
  });

  test("rounds to a whole percent", () => {
    expect(formatWinRate({ tournaments: 1, games: 3, wins: 1, draws: 0 })).toBe("33%");
  });

  test("em dash without games", () => {
    expect(formatWinRate(noActivity)).toBe("—");
  });
});

describe("mergeCurrentRatings", () => {
  test("prefers the rating-list entry over the last history point", () => {
    const merged = mergeCurrentRatings(
      { ratings: { DWZ: 1900 }, dwzIndex: 64 },
      { ratings: { DWZ: 1874 }, dwzIndex: 63 },
    );
    expect(merged.ratings.DWZ).toBe(1900);
    expect(merged.dwzIndex).toBe(64);
  });

  test("falls back per type to the last history point", () => {
    const merged = mergeCurrentRatings(
      { ratings: { DWZ: 1900 }, dwzIndex: null },
      { ratings: { FIDE_STANDARD: 1902 }, dwzIndex: null },
    );
    expect(merged.ratings.DWZ).toBe(1900);
    expect(merged.ratings.FIDE_STANDARD).toBe(1902);
  });

  test("treats a zero rating as unrated on both sides", () => {
    const merged = mergeCurrentRatings(
      { ratings: { DWZ: 0 }, dwzIndex: null },
      { ratings: { DWZ: 0 }, dwzIndex: null },
    );
    expect(merged.ratings.DWZ).toBeUndefined();
  });

  test("takes dwzIndex from the entry, else from the history point", () => {
    expect(
      mergeCurrentRatings(
        { ratings: { DWZ: 1900 }, dwzIndex: 64 },
        { ratings: {}, dwzIndex: 63 },
      ).dwzIndex,
    ).toBe(64);
    expect(
      mergeCurrentRatings(
        { ratings: { DWZ: 1900 }, dwzIndex: null },
        { ratings: {}, dwzIndex: 63 },
      ).dwzIndex,
    ).toBe(63);
  });

  test("returns the history values when there is no entry", () => {
    const merged = mergeCurrentRatings(null, {
      ratings: { DWZ: 1874, FIDE_RAPID: 1901 },
      dwzIndex: 63,
    });
    expect(merged.ratings).toEqual({ DWZ: 1874, FIDE_RAPID: 1901 });
    expect(merged.dwzIndex).toBe(63);
  });
});

describe("isRated", () => {
  test.each([
    [1874, true],
    [0, false],
    [null, false],
    [undefined, false],
    [NaN, false],
  ])("isRated(%s) → %s", (value, expected) => {
    expect(isRated(value)).toBe(expected);
  });
});

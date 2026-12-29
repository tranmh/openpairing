import { describe, it, expect, afterEach } from "vitest";
import {
  playerMatchesCategory,
  parseGradeLevel,
  categoryHasLowerBound,
  MAX_GRADE,
  type CategoryDef,
  type PlayerCategoryInfo,
} from "../predicate";
import { filterStandingsByCategory } from "../filter";
import { splitPlayersByCategory, SPLIT_OTHER_GROUP, type SplitCategory, type SplitPlayer } from "../split";
import { selectPlayersForFilter, isMissingDwzData, isMissingEloData, buildFilterOptions, type FilterablePlayer } from "../player-filter";

/**
 * Arbiter view of the prize categories: who is in "U12", "Senioren 60+",
 * "under 1800", "Klasse 3/4", "best woman". Expected values follow the
 * category definitions (predicate.ts doc comments, src/lib/CLAUDE.md:
 * AGE = youth, born in or after the stored year; AGE_MIN = seniors, born in
 * or before it; RATING = below maxValue with optional inclusive lower bound;
 * GRADE = grade range inside minValue..maxValue).
 */

const utc = (y: number, m = 1, d = 1) => new Date(Date.UTC(y, m - 1, d));
const player = (over: Partial<PlayerCategoryInfo> = {}): PlayerCategoryInfo => ({
  birthDate: null,
  rating: 0,
  sex: null,
  klassenstufe: null,
  ...over,
});
const cat = (over: Partial<CategoryDef> & Pick<CategoryDef, "type" | "maxValue">): CategoryDef => over;

describe("AGE (youth): born in or after the category's year", () => {
  const u12in2026 = cat({ type: "AGE", maxValue: 2014 });

  it("born 1 January of the boundary year is in", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(2014, 1, 1) }), u12in2026)).toBe(true);
  });
  it("born 31 December of the boundary year is in", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(2014, 12, 31) }), u12in2026)).toBe(true);
  });
  it("born 31 December of the year before is out (one day too old)", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(2013, 12, 31) }), u12in2026)).toBe(false);
  });
  it("a very young player (born this year) is in", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(2026, 3, 3) }), u12in2026)).toBe(true);
  });
  it("missing birth date: in no youth category", () => {
    expect(playerMatchesCategory(player({ birthDate: null, rating: 900 }), u12in2026)).toBe(false);
  });
  it("ignores the rating and minValue entirely", () => {
    expect(
      playerMatchesCategory(player({ birthDate: utc(2015), rating: 2500 }), cat({ type: "AGE", maxValue: 2014, minValue: 3000 })),
    ).toBe(true);
  });
  it("ignores the school grade", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(2015), klassenstufe: "Q1" }), u12in2026)).toBe(true);
  });
});

describe("AGE_MIN (seniors): born in or before the category's year", () => {
  const s65 = cat({ type: "AGE_MIN", maxValue: 1961 });
  it("born 31 December of the boundary year is in", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(1961, 12, 31) }), s65)).toBe(true);
  });
  it("born 1 January of the year after is out", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(1962, 1, 1) }), s65)).toBe(false);
  });
  it("a 100-year-old is in", () => {
    expect(playerMatchesCategory(player({ birthDate: utc(1926, 6, 1) }), s65)).toBe(true);
  });
  it("missing birth date: in no senior category either", () => {
    expect(playerMatchesCategory(player({ birthDate: null }), s65)).toBe(false);
  });
  it("youth and senior categories never both take a player when the years do not overlap", () => {
    const youth = cat({ type: "AGE", maxValue: 2008 });
    for (const y of [1950, 1961, 1962, 2007, 2008, 2015]) {
      const p = player({ birthDate: utc(y, 7, 1) });
      expect(playerMatchesCategory(p, youth) && playerMatchesCategory(p, s65)).toBe(false);
    }
  });
});

describe("year-only birth dates (stored as 1 January UTC) in any time zone", () => {
  const original = process.env.TZ;
  afterEach(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  // Regression: the predicate read the LOCAL year; a browser west of UTC
  // (the dashboard's player table filters client-side) saw a 1 January 2014
  // birthday as 31 December 2013 and dropped the child from "U12 (2014)".
  it.each(["America/New_York", "America/Los_Angeles", "Pacific/Honolulu", "Asia/Tokyo", "Europe/Berlin", "UTC"])(
    "a player born in 2014 (year only) stays in U12 (born ≥ 2014) under TZ=%s",
    (zone) => {
      process.env.TZ = zone;
      expect(playerMatchesCategory(player({ birthDate: new Date("2014-01-01") }), cat({ type: "AGE", maxValue: 2014 }))).toBe(true);
    },
  );

  it("a senior born in 1962 (year only) stays out of 65+ (born ≤ 1961) under TZ=America/New_York", () => {
    process.env.TZ = "America/New_York";
    expect(playerMatchesCategory(player({ birthDate: new Date("1962-01-01") }), cat({ type: "AGE_MIN", maxValue: 1961 }))).toBe(false);
  });

  it("the client-side player filter keeps a year-only 2014 child in U12 under TZ=America/Chicago", () => {
    process.env.TZ = "America/Chicago";
    const players: FilterablePlayer[] = [
      { id: "kid", group: null, birthDate: "2014-01-01T00:00:00.000Z", ratingNational: 800, ratingInternational: 0 },
    ];
    const out = selectPlayersForFilter(players, "cat:u12", [{ id: "u12", type: "AGE", name: "U12", maxValue: 2014 }], "NATIONAL_RATING");
    expect(out.map((p) => p.id)).toEqual(["kid"]);
  });
});

describe("RATING bands", () => {
  it("rating exactly at maxValue is out (strictly below)", () => {
    expect(playerMatchesCategory(player({ rating: 1800 }), cat({ type: "RATING", maxValue: 1800 }))).toBe(false);
  });
  it("one point below maxValue is in", () => {
    expect(playerMatchesCategory(player({ rating: 1799 }), cat({ type: "RATING", maxValue: 1800 }))).toBe(true);
  });
  it("lower bound is inclusive", () => {
    expect(playerMatchesCategory(player({ rating: 1600 }), cat({ type: "RATING", maxValue: 1800, minValue: 1600 }))).toBe(true);
  });
  it("one point below the lower bound is out", () => {
    expect(playerMatchesCategory(player({ rating: 1599 }), cat({ type: "RATING", maxValue: 1800, minValue: 1600 }))).toBe(false);
  });
  it("an unrated player (0) is in an open-below band", () => {
    expect(playerMatchesCategory(player({ rating: 0 }), cat({ type: "RATING", maxValue: 1400 }))).toBe(true);
  });
  it("an unrated player (0) is out of a band with a lower bound", () => {
    expect(playerMatchesCategory(player({ rating: 0 }), cat({ type: "RATING", maxValue: 1400, minValue: 1000 }))).toBe(false);
  });
  it("minValue 0 still admits the unrated (inclusive)", () => {
    expect(playerMatchesCategory(player({ rating: 0 }), cat({ type: "RATING", maxValue: 1400, minValue: 0 }))).toBe(true);
  });
  it("an inverted band (min ≥ max) admits nobody", () => {
    for (const r of [0, 1500, 1999, 2000, 2500]) {
      expect(playerMatchesCategory(player({ rating: r }), cat({ type: "RATING", maxValue: 1500, minValue: 2000 }))).toBe(false);
    }
  });
  it("adjacent bands 1600–1799 / 1800–1999 partition the ratings without overlap or gap", () => {
    const low = cat({ type: "RATING", minValue: 1600, maxValue: 1800 });
    const high = cat({ type: "RATING", minValue: 1800, maxValue: 2000 });
    for (let r = 1600; r < 2000; r += 7) {
      const p = player({ rating: r });
      expect(Number(playerMatchesCategory(p, low)) + Number(playerMatchesCategory(p, high))).toBe(1);
    }
    expect(playerMatchesCategory(player({ rating: 1799 }), low)).toBe(true);
    expect(playerMatchesCategory(player({ rating: 1800 }), high)).toBe(true);
  });
  it("ignores the birth date", () => {
    expect(playerMatchesCategory(player({ rating: 1000, birthDate: null }), cat({ type: "RATING", maxValue: 1200 }))).toBe(true);
  });
});

describe("gender modifier", () => {
  const women = cat({ type: "RATING", maxValue: 9999, genderFilter: "F" });
  it("a woman is in", () => expect(playerMatchesCategory(player({ sex: "F" }), women)).toBe(true));
  it("a man is out", () => expect(playerMatchesCategory(player({ sex: "M" }), women)).toBe(false));
  it("unknown sex is out of a women's prize", () => expect(playerMatchesCategory(player({ sex: null }), women)).toBe(false));
  it("undefined sex is out too", () => expect(playerMatchesCategory({ birthDate: null, rating: 0 }, women)).toBe(false));
  it("lower-case 'f' is not 'F' (exact code)", () => expect(playerMatchesCategory(player({ sex: "f" }), women)).toBe(false));
  it("gender filter composes with the age filter: girl U12 born too early is out", () => {
    const girlsU12 = cat({ type: "AGE", maxValue: 2014, genderFilter: "F" });
    expect(playerMatchesCategory(player({ sex: "F", birthDate: utc(2013, 12, 31) }), girlsU12)).toBe(false);
    expect(playerMatchesCategory(player({ sex: "F", birthDate: utc(2014, 1, 1) }), girlsU12)).toBe(true);
    expect(playerMatchesCategory(player({ sex: "M", birthDate: utc(2014, 1, 1) }), girlsU12)).toBe(false);
  });
  it("no filter (null) lets unknown sex through", () => {
    expect(playerMatchesCategory(player({ sex: null, rating: 10 }), cat({ type: "RATING", maxValue: 100, genderFilter: null }))).toBe(true);
  });
});

describe("parseGradeLevel: what an arbiter types into the grade field", () => {
  it.each([
    ["5", 5, 5],
    ["05", 5, 5],
    ["13", 13, 13],
    ["1", 1, 1],
    ["5a", 5, 5],
    ["10 B", 10, 10],
    ["Kl 5", 5, 5],
    ["Kl. 5", 5, 5],
    ["Klasse5", 5, 5],
    ["KLASSE 7c", 7, 7],
    ["Klassenstufe 8", 8, 8],
    ["Jg 7", 7, 7],
    ["Jgst. 11", 11, 11],
    ["Jahrgangsstufe 12", 12, 12],
    ["Stufe 9", 9, 9],
    ["Grade 4", 4, 4],
    ["class 2", 2, 2],
    ["3/4", 3, 4],
    ["Kl 3/4", 3, 4],
    ["5-7", 5, 7],
    ["5–7", 5, 7],
    ["7-5", 5, 7],
    ["5a/6b", 5, 6],
    ["4/4", 4, 4],
    ["  6  ", 6, 6],
  ])("%j → %i..%i", (text, min, max) => {
    expect(parseGradeLevel(text)).toEqual({ min, max });
  });

  it.each([
    ["", "empty"],
    ["   ", "blank"],
    ["0", "grade 0"],
    ["14", "above MAX_GRADE"],
    ["12/14", "range ending above 13"],
    ["0/2", "range starting at 0"],
    ["Q1", "Oberstufe Q1"],
    ["EF", "Einführungsphase"],
    ["5ab", "two class letters"],
    ["123", "three digits"],
    ["-5", "negative"],
    ["5/", "dangling slash"],
    ["Kindergarten", "free text"],
    ["5,5", "decimal comma"],
  ])("%j is no grade (%s)", (text) => {
    expect(parseGradeLevel(text)).toBeNull();
  });

  it("null and undefined are no grade", () => {
    expect(parseGradeLevel(null)).toBeNull();
    expect(parseGradeLevel(undefined)).toBeNull();
  });

  it("MAX_GRADE is the Abitur grade 13", () => {
    expect(MAX_GRADE).toBe(13);
    expect(parseGradeLevel(String(MAX_GRADE))).toEqual({ min: 13, max: 13 });
  });

  it.each([
    ["5. Klasse", 5, 5],
    ["5.", 5, 5],
    ["5 Klasse", 5, 5],
    ["5. Kl.", 5, 5],
    ["Klasse 5", 5, 5],
    ["5th grade", 5, 5],
    ["1st grade", 1, 1],
    ["12th Grade", 12, 12],
    ["3./4. Klasse", 3, 4],
    ["10b", 10, 10],
  ])("the usual spelling %j is grade %s..%s (decision D5/6)", (text, min, max) => {
    expect(parseGradeLevel(text)).toEqual({ min, max });
  });

  it.each([["Q1"], ["EF"], ["2015"], ["5. Klasse 6"], ["fünfte"], ["0. Klasse"], ["14th grade"]])(
    "%j stays no grade",
    (text) => expect(parseGradeLevel(text)).toBeNull(),
  );
});

describe("GRADE categories", () => {
  const primary = cat({ type: "GRADE", maxValue: 4 });
  const g56 = cat({ type: "GRADE", minValue: 5, maxValue: 6 });
  it("grade 4 in 'up to grade 4' (no lower bound = from grade 1)", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "4" }), primary)).toBe(true);
  });
  it("grade 1 in 'up to grade 4'", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "1" }), primary)).toBe(true);
  });
  it("grade 5 out of 'up to grade 4' (max inclusive, not beyond)", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "5" }), primary)).toBe(false);
  });
  it("a mixed class 4/5 is in no category that does not contain both grades", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "4/5" }), primary)).toBe(false);
    expect(playerMatchesCategory(player({ klassenstufe: "4/5" }), g56)).toBe(false);
  });
  it("a mixed class 5/6 is in 5–6", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "Kl 5/6" }), g56)).toBe(true);
  });
  it("grade 4 out of 5–6 (lower bound inclusive)", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "4" }), g56)).toBe(false);
  });
  it("missing grade: in no GRADE category, whatever the age or rating", () => {
    expect(playerMatchesCategory(player({ klassenstufe: null, birthDate: utc(2016), rating: 0 }), primary)).toBe(false);
  });
  it("unparseable grade: in no GRADE category", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "Q1" }), cat({ type: "GRADE", maxValue: 13 }))).toBe(false);
  });
  it("GRADE ignores birth date and rating", () => {
    expect(playerMatchesCategory(player({ klassenstufe: "3", birthDate: null, rating: 2400 }), primary)).toBe(true);
  });
  it("only RATING and GRADE carry a lower bound", () => {
    expect(["AGE", "AGE_MIN", "RATING", "GRADE"].map((t) => categoryHasLowerBound(t as CategoryDef["type"]))).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });
});

describe("filterStandingsByCategory: the category table of the standings", () => {
  const players = new Map<string, PlayerCategoryInfo>([
    ["a", player({ rating: 2100 })],
    ["b", player({ rating: 1700 })],
    ["c", player({ rating: 1650 })],
    ["d", player({ rating: 1900 })],
    ["e", player({ rating: 1500 })],
  ]);
  const u1800 = cat({ type: "RATING", maxValue: 1800 });

  it("re-ranks the category 1..n in standings order", () => {
    const rows = [
      { playerId: "a", rank: 1 },
      { playerId: "b", rank: 2 },
      { playerId: "d", rank: 3 },
      { playerId: "c", rank: 4 },
      { playerId: "e", rank: 5 },
    ];
    expect(filterStandingsByCategory(rows, u1800, players).map((r) => [r.playerId, r.rank])).toEqual([
      ["b", 1],
      ["c", 2],
      ["e", 3],
    ]);
  });

  it("players sharing a place keep sharing it, the next one gets the competition rank", () => {
    const rows = [
      { playerId: "a", rank: 1 },
      { playerId: "b", rank: 2 },
      { playerId: "c", rank: 2 },
      { playerId: "e", rank: 4 },
    ];
    expect(filterStandingsByCategory(rows, u1800, players).map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it("a tie with a player outside the category does not leak into the category ranks", () => {
    const rows = [
      { playerId: "d", rank: 1 },
      { playerId: "b", rank: 1 },
      { playerId: "e", rank: 3 },
    ];
    expect(filterStandingsByCategory(rows, u1800, players).map((r) => [r.playerId, r.rank])).toEqual([
      ["b", 1],
      ["e", 2],
    ]);
  });

  it("everybody tied: everybody shares place 1", () => {
    const rows = ["b", "c", "e"].map((id) => ({ playerId: id, rank: 1 }));
    expect(filterStandingsByCategory(rows, u1800, players).map((r) => r.rank)).toEqual([1, 1, 1]);
  });

  it("a row whose player is unknown is dropped, not crashed on", () => {
    const rows = [
      { playerId: "ghost", rank: 1 },
      { playerId: "b", rank: 2 },
    ];
    expect(filterStandingsByCategory(rows, u1800, players)).toEqual([{ playerId: "b", rank: 1 }]);
  });

  it("an empty category gives an empty table", () => {
    expect(filterStandingsByCategory([{ playerId: "a", rank: 1 }], u1800, players)).toEqual([]);
  });

  it("keeps the other columns of the row and does not mutate the input", () => {
    const rows = [{ playerId: "b", rank: 2, score: 4.5, name: "Bäcker" }];
    const out = filterStandingsByCategory(rows, u1800, players);
    expect(out).toEqual([{ playerId: "b", rank: 1, score: 4.5, name: "Bäcker" }]);
    expect(rows[0].rank).toBe(2);
  });

  it("a player in several categories appears in each category table", () => {
    const youth = cat({ type: "AGE", maxValue: 2010 });
    const map = new Map([["x", player({ rating: 1200, birthDate: utc(2012) })]]);
    const rows = [{ playerId: "x", rank: 7 }];
    expect(filterStandingsByCategory(rows, youth, map)[0].rank).toBe(1);
    expect(filterStandingsByCategory(rows, u1800, map)[0].rank).toBe(1);
  });
});

describe("splitPlayersByCategory: splitting a field into separate tournaments", () => {
  const sp = (over: Partial<SplitPlayer> & { id: string }): SplitPlayer & { id: string } => ({
    birthDate: null,
    ratingNational: 0,
    ratingInternational: 0,
    sex: null,
    klassenstufe: null,
    ...over,
  });
  const c = (over: Partial<SplitCategory> & Pick<SplitCategory, "type" | "name" | "maxValue">): SplitCategory => ({
    minValue: null,
    genderFilter: null,
    ...over,
  });

  it("a player matching two categories goes only to the first (no double entry)", () => {
    const players = [sp({ id: "p", birthDate: utc(2015), ratingNational: 900 })];
    const groups = splitPlayersByCategory(
      players,
      [c({ type: "AGE", name: "U12", maxValue: 2014 }), c({ type: "RATING", name: "U1000", maxValue: 1000 })],
      "NATIONAL_RATING",
    );
    expect([...groups.keys()]).toEqual(["U12"]);
    expect(groups.get("U12")!.map((p) => p.id)).toEqual(["p"]);
  });

  it("category order decides: reversing the categories moves the player", () => {
    const players = [sp({ id: "p", birthDate: utc(2015), ratingNational: 900 })];
    const groups = splitPlayersByCategory(
      players,
      [c({ type: "RATING", name: "U1000", maxValue: 1000 }), c({ type: "AGE", name: "U12", maxValue: 2014 })],
      "NATIONAL_RATING",
    );
    expect([...groups.keys()]).toEqual(["U1000"]);
  });

  it("players in no category go to Other, placed last", () => {
    const players = [sp({ id: "adult", birthDate: utc(1980), ratingNational: 2000 }), sp({ id: "kid", birthDate: utc(2016) })];
    const groups = splitPlayersByCategory(players, [c({ type: "AGE", name: "U10", maxValue: 2016 })], "NATIONAL_RATING");
    expect([...groups.keys()]).toEqual(["U10", SPLIT_OTHER_GROUP]);
    expect(groups.get(SPLIT_OTHER_GROUP)!.map((p) => p.id)).toEqual(["adult"]);
  });

  it("empty categories are left out", () => {
    const groups = splitPlayersByCategory(
      [sp({ id: "a", ratingNational: 2200 })],
      [c({ type: "RATING", name: "U1200", maxValue: 1200 })],
      "NATIONAL_RATING",
    );
    expect([...groups.keys()]).toEqual([SPLIT_OTHER_GROUP]);
  });

  it("no players: no groups at all", () => {
    expect(splitPlayersByCategory([], [c({ type: "AGE", name: "U10", maxValue: 2016 })], "NATIONAL_RATING").size).toBe(0);
  });

  it("every player lands in exactly one group (invariant over a seeded field)", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const players = Array.from({ length: 60 }, (_, i) =>
      sp({
        id: `p${i}`,
        birthDate: rnd() < 0.15 ? null : utc(1950 + Math.floor(rnd() * 70)),
        ratingNational: Math.floor(rnd() * 2400),
        sex: rnd() < 0.5 ? "F" : rnd() < 0.5 ? "M" : null,
        klassenstufe: rnd() < 0.5 ? String(1 + Math.floor(rnd() * 13)) : null,
      }),
    );
    const groups = splitPlayersByCategory(
      players,
      [
        c({ type: "AGE", name: "U14", maxValue: 2012 }),
        c({ type: "AGE_MIN", name: "S65", maxValue: 1961 }),
        c({ type: "RATING", name: "Women", maxValue: 9999, genderFilter: "F" }),
        c({ type: "GRADE", name: "Kl1-4", maxValue: 4 }),
      ],
      "NATIONAL_RATING",
    );
    const all = [...groups.values()].flat().map((p) => p.id).sort();
    expect(all).toEqual(players.map((p) => p.id).sort());
  });

  it("a gender filter other than F/M is ignored (treated as no filter)", () => {
    const groups = splitPlayersByCategory(
      [sp({ id: "x", ratingNational: 100, sex: null })],
      [c({ type: "RATING", name: "Low", maxValue: 500, genderFilter: "X" })],
      "NATIONAL_RATING",
    );
    expect(groups.get("Low")!.map((p) => p.id)).toEqual(["x"]);
  });

  it("the rating read follows the sorting display: Elo-only player in an Elo band", () => {
    const players = [sp({ id: "elo", ratingNational: 0, ratingInternational: 1750 })];
    const band = [c({ type: "RATING", name: "1700-1799", minValue: 1700, maxValue: 1800 })];
    expect(splitPlayersByCategory(players, band, "NAT_THEN_INT_RATING").has("1700-1799")).toBe(true);
    expect(splitPlayersByCategory(players, band, "NATIONAL_RATING").has("1700-1799")).toBe(false);
  });

  it("a category named 'Other' and the leftover players share the one group", () => {
    const groups = splitPlayersByCategory(
      [sp({ id: "low", ratingNational: 100 }), sp({ id: "high", ratingNational: 2000 })],
      [c({ type: "RATING", name: SPLIT_OTHER_GROUP, maxValue: 500 })],
      "NATIONAL_RATING",
    );
    expect(groups.get(SPLIT_OTHER_GROUP)!.map((p) => p.id)).toEqual(["low", "high"]);
  });
});

describe("player table filters", () => {
  const base: FilterablePlayer = { id: "p", group: null, birthDate: "2000-05-05", federation: "GER", ratingNational: 1500, ratingInternational: 1600 };

  it("missing DWZ data: no birth year", () => expect(isMissingDwzData({ ...base, birthDate: null })).toBe(true));
  it("missing DWZ data: empty federation", () => expect(isMissingDwzData({ ...base, federation: "" })).toBe(true));
  it("complete DWZ data", () => expect(isMissingDwzData(base)).toBe(false));
  it("missing Elo data: no Elo although DWZ data is complete", () => expect(isMissingEloData({ ...base, ratingInternational: 0 })).toBe(true));
  it("missing Elo data inherits a missing federation", () => expect(isMissingEloData({ ...base, federation: null })).toBe(true));

  it("an unknown category id shows the whole list rather than an empty one", () => {
    expect(selectPlayersForFilter([base], "cat:gone", [], "NATIONAL_RATING")).toEqual([base]);
  });
  it("group filter is exact (case-sensitive)", () => {
    const players = [{ ...base, id: "a", group: "U12" }, { ...base, id: "b", group: "u12" }];
    expect(selectPlayersForFilter(players, "grp:U12", [], "NATIONAL_RATING").map((p) => p.id)).toEqual(["a"]);
  });
  it("an unknown missing: kind shows everybody", () => {
    expect(selectPlayersForFilter([base], "missing:fide-id", [], "NATIONAL_RATING")).toHaveLength(1);
  });
  it("filter options: a group named like a category is not offered twice; duplicates collapse", () => {
    const opts = buildFilterOptions(
      [{ id: "1", type: "AGE", name: "U12", maxValue: 2014 }],
      ["U12", "U14", "U14"],
      [{ ...base, group: "U16" }, { ...base, group: "U14" }, { ...base, group: null }],
    );
    expect(opts.groups).toEqual(["U14", "U16"]);
  });
});

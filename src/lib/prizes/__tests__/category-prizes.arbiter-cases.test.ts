/**
 * Category prizes and "no double prizes" (docs/plans/arbiter-case-decisions.md,
 * D6.3), from the arbiter's point of view. Every expected amount is worked
 * out by hand from the rule:
 *
 * - a category prize is never split: the k-th prize goes to the k-th player
 *   of the ranking the category takes (tiebreak order);
 * - NONE (the default): one prize per player, the higher one; on equal
 *   amounts the place prize. Category prizes are handed out from the highest
 *   amount down; a player who takes a category prize over a lower place prize
 *   leaves the place ranking and the place prize passes down;
 * - ALLOWED: every list independently.
 *
 * Who is in a category is the standings' category filter
 * (`playerMatchesCategory`), the same definition the category tables use.
 */
import { describe, it, expect } from "vitest";
import {
  awardPrizes,
  type CategoryPrizeInput,
  type SplitMethod,
  type StandingEntry,
} from "../calculator";
import { playerMatchesCategory, type CategoryDef, type PlayerCategoryInfo } from "@/lib/category/predicate";

interface P extends PlayerCategoryInfo {
  id: string;
  score: number;
  rank?: number;
}

const born = (year: number) => new Date(Date.UTC(year, 0, 1));

/**
 * The open: eight players, all on different points (ranks 1..8).
 *  p1 Anna   F 2000 1990   p5 Eva    F 1600 2009 (U18)
 *  p2 Bernd  M 1900 1985   p6 Fritz  M    0 2011 (U18, unrated)
 *  p3 Clara  F 1700 2010   p7 Gerda  F 1400 1950 (senior)
 *  p4 Dieter M 1500 1955   p8 Hans   M 1800 1970
 */
const OPEN: P[] = [
  { id: "p1", score: 7, sex: "F", rating: 2000, birthDate: born(1990) },
  { id: "p2", score: 6.5, sex: "M", rating: 1900, birthDate: born(1985) },
  { id: "p3", score: 6, sex: "F", rating: 1700, birthDate: born(2010) },
  { id: "p4", score: 5.5, sex: "M", rating: 1500, birthDate: born(1955) },
  { id: "p5", score: 5, sex: "F", rating: 1600, birthDate: born(2009) },
  { id: "p6", score: 4.5, sex: "M", rating: 0, birthDate: born(2011) },
  { id: "p7", score: 4, sex: "F", rating: 1400, birthDate: born(1950) },
  { id: "p8", score: 3.5, sex: "M", rating: 1800, birthDate: born(1970) },
];

const WOMEN: CategoryDef = { type: "RATING", maxValue: 9999, genderFilter: "F" };
const U18: CategoryDef = { type: "AGE", maxValue: 2008 };
const U18_GIRLS: CategoryDef = { type: "AGE", maxValue: 2008, genderFilter: "F" };
const SENIORS: CategoryDef = { type: "AGE_MIN", maxValue: 1966 };
const U1800: CategoryDef = { type: "RATING", maxValue: 1800 };
const U1800_RATED: CategoryDef = { type: "RATING", minValue: 1, maxValue: 1800 };
const U10: CategoryDef = { type: "AGE", maxValue: 2016 };

function ranking(players: P[]): StandingEntry[] {
  return players.map((p, i) => ({ playerId: p.id, rank: p.rank ?? i + 1, score: p.score }));
}

function cat(id: string, def: CategoryDef, amounts: number[], players: P[] = OPEN): CategoryPrizeInput {
  return {
    categoryId: id,
    amounts,
    eligible: new Set(players.filter((p) => playerMatchesCategory(p, def)).map((p) => p.id)),
  };
}

const MAIN = [
  { place: 1, amount: 300 },
  { place: 2, amount: 200 },
  { place: 3, amount: 100 },
];

function run(
  categories: CategoryPrizeInput[],
  opts: {
    players?: P[];
    prizes?: { place: number; amount: number }[];
    method?: SplitMethod;
    doublePrizes?: "NONE" | "ALLOWED";
    rounding?: "CENT" | "WHOLE";
  } = {},
) {
  const result = awardPrizes(
    ranking(opts.players ?? OPEN),
    opts.prizes ?? MAIN,
    opts.method ?? "NO_SPLIT",
    categories,
    { doublePrizes: opts.doublePrizes, rounding: opts.rounding },
  );
  return {
    main: result.main.map((r) => [r.playerId, r.amount]),
    category: result.category.map((r) => [r.categoryId, r.place, r.playerId, r.amount]),
    total: (id: string) =>
      result.main.filter((r) => r.playerId === id).reduce((a, r) => a + r.amount, 0) +
      result.category.filter((r) => r.playerId === id).reduce((a, r) => a + r.amount, 0),
  };
}

describe("the category filter decides who is in a category", () => {
  it.each([
    ["women", WOMEN, ["p1", "p3", "p5", "p7"]],
    ["U18", U18, ["p3", "p5", "p6"]],
    ["U18 girls", U18_GIRLS, ["p3", "p5"]],
    ["seniors (born 1966 or before)", SENIORS, ["p4", "p7"]],
    ["under 1800 (an unrated player rates 0: in)", U1800, ["p3", "p4", "p5", "p6", "p7"]],
    ["1 to 1799 (the band keeps unrated players out)", U1800_RATED, ["p3", "p4", "p5", "p7"]],
    ["U10 (nobody)", U10, []],
  ])("%s", (_name, def, ids) => {
    expect([...cat("c", def, [1]).eligible]).toEqual(ids);
  });
});

describe("main prize and category prize to the same player", () => {
  it("NONE: the winner keeps the higher place prize; the women's prize passes to the next woman", () => {
    // p1 has 300 ≥ 100: skipped; p3 has 100, equal to 100: keeps the place prize; p5 takes it.
    const r = run([cat("women", WOMEN, [100])]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["women", 1, "p5", 100]]);
  });

  it("ALLOWED: the winner gets both", () => {
    const r = run([cat("women", WOMEN, [100])], { doublePrizes: "ALLOWED" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["women", 1, "p1", 100]]);
    expect(r.total("p1")).toBe(400);
  });

  it("NONE: a category prize higher than the place prize is taken and the place prize passes down", () => {
    // p3: 3rd prize 100 < women 150 → takes 150; 3rd prize goes to p4.
    const r = run([cat("women", WOMEN, [150])]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p4", 100]]);
    expect(r.category).toEqual([["women", 1, "p3", 150]]);
  });

  it("NONE: equal amounts → the place prize", () => {
    const r = run([cat("u18", U18, [100])]);
    // p3: 3rd prize 100 = U18 100 → keeps the place prize; p5 takes U18.
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["u18", 1, "p5", 100]]);
  });

  it("NONE: one cent more in the category → the category prize", () => {
    const r = run([cat("u18", U18, [100.01])]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p4", 100]]);
    expect(r.category).toEqual([["u18", 1, "p3", 100.01]]);
  });

  it("the default is NONE", () => {
    const withDefault = awardPrizes(ranking(OPEN), MAIN, "NO_SPLIT", [cat("w", WOMEN, [100])]);
    expect(withDefault.category[0].playerId).toBe("p5");
  });
});

describe("chains: one player eligible for several categories", () => {
  const prizes = [
    { place: 1, amount: 300 },
    { place: 2, amount: 200 },
  ];
  const categories = () => [
    cat("women", WOMEN, [50]),
    cat("u18", U18, [40]),
    cat("seniors", SENIORS, [35]),
    cat("u1800", U1800, [30]),
  ];

  it("NONE: highest category prize first; the U1800 prize passes over three holders", () => {
    // women 50: p1 (300) skipped → p3. U18 40: p3 holds → p5. Seniors 35: p4.
    // U1800 30: p3, p4, p5 hold a prize → p6 (unrated, rating 0 < 1800).
    const r = run(categories(), { prizes });
    expect(r.main).toEqual([["p1", 300], ["p2", 200]]);
    expect(r.category).toEqual([
      ["women", 1, "p3", 50],
      ["u18", 1, "p5", 40],
      ["seniors", 1, "p4", 35],
      ["u1800", 1, "p6", 30],
    ]);
  });

  it("NONE with the rated band 1–1799: the unrated player is out, the prize goes to p7", () => {
    const list = [...categories().slice(0, 3), cat("u1800", U1800_RATED, [30])];
    const r = run(list, { prizes });
    expect(r.category[3]).toEqual(["u1800", 1, "p7", 30]);
  });

  it("ALLOWED: every category to its best player, p3 three times", () => {
    const r = run(categories(), { prizes, doublePrizes: "ALLOWED" });
    expect(r.category).toEqual([
      ["women", 1, "p1", 50],
      ["u18", 1, "p3", 40],
      ["seniors", 1, "p4", 35],
      ["u1800", 1, "p3", 30],
    ]);
    expect(r.total("p3")).toBe(70);
  });

  it("NONE: the order is by amount, not by the list's order", () => {
    // U1800 listed first but worth more: p3 takes U1800 60, the women's 50 goes to p5.
    const list = [cat("u1800", U1800, [60]), cat("women", WOMEN, [50])];
    const r = run(list, { prizes });
    expect(r.category).toEqual([
      ["u1800", 1, "p3", 60],
      ["women", 1, "p5", 50],
    ]);
  });

  it("NONE: equal amounts in two categories → the category listed first", () => {
    const list = [cat("u18", U18, [50]), cat("women", WOMEN, [50])];
    const r = run(list, { prizes });
    // U18 first: p3. Women: p1 has 300 → skipped; p3 holds → p5.
    expect(r.category).toEqual([
      ["u18", 1, "p3", 50],
      ["women", 1, "p5", 50],
    ]);
    const swapped = run([list[1], list[0]], { prizes });
    // Women first: p3. U18: p3 holds → p5.
    expect(swapped.category).toEqual([
      ["women", 1, "p3", 50],
      ["u18", 1, "p5", 50],
    ]);
  });
});

describe("2nd and 3rd prize inside a category", () => {
  it("NONE: women 120/60/30 — p3 swaps her 3rd prize, then the next two women", () => {
    const r = run([cat("women", WOMEN, [120, 60, 30])]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p4", 100]]);
    expect(r.category).toEqual([
      ["women", 1, "p3", 120],
      ["women", 2, "p5", 60],
      ["women", 3, "p7", 30],
    ]);
  });

  it("ALLOWED: women 120/60/30 to the three best women", () => {
    const r = run([cat("women", WOMEN, [120, 60, 30])], { doublePrizes: "ALLOWED" });
    expect(r.category).toEqual([
      ["women", 1, "p1", 120],
      ["women", 2, "p3", 60],
      ["women", 3, "p5", 30],
    ]);
  });

  it("NONE: women 80/60/30 — nobody with a place prize swaps (80 < 100)", () => {
    const r = run([cat("women", WOMEN, [80, 60, 30])]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([
      ["women", 1, "p5", 80],
      ["women", 2, "p7", 60],
      ["women", 3, null, 30],
    ]);
  });
});

describe("more category prizes than eligible players, empty categories", () => {
  it("seniors 50/30/20: two seniors, the 3rd prize stays unawarded", () => {
    const r = run([cat("sen", SENIORS, [50, 30, 20])]);
    expect(r.category).toEqual([
      ["sen", 1, "p4", 50],
      ["sen", 2, "p7", 30],
      ["sen", 3, null, 20],
    ]);
  });

  it("U10 has nobody: its prize is unawarded, the place prizes unchanged", () => {
    const r = run([cat("u10", U10, [25])]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["u10", 1, null, 25]]);
  });

  it("NONE: U18 girls 60/40 — both girls take place prizes 300/200 → nobody left", () => {
    const players: P[] = [OPEN[2], OPEN[4], OPEN[0], OPEN[1]]; // p3, p5, p1, p2
    const r = run([cat("g", U18_GIRLS, [60, 40], players)], { players });
    expect(r.main).toEqual([["p3", 300], ["p5", 200], ["p1", 100]]);
    expect(r.category).toEqual([
      ["g", 1, null, 60],
      ["g", 2, null, 40],
    ]);
  });

  it("ALLOWED: the same girls get both lists", () => {
    const players: P[] = [OPEN[2], OPEN[4], OPEN[0], OPEN[1]];
    const r = run([cat("g", U18_GIRLS, [60, 40], players)], { players, doublePrizes: "ALLOWED" });
    expect(r.category).toEqual([
      ["g", 1, "p3", 60],
      ["g", 2, "p5", 40],
    ]);
  });

  it("no place prizes at all: category prizes by the ranking only", () => {
    const r = run([cat("women", WOMEN, [50, 25]), cat("u18", U18, [40])], { prizes: [] });
    expect(r.main).toEqual([]);
    // women 50: p1; U18 40: p3; women 25: p3 holds → p5.
    expect(r.category).toEqual([
      ["women", 1, "p1", 50],
      ["women", 2, "p5", 25],
      ["u18", 1, "p3", 40],
    ]);
  });

  it("no categories: exactly the place prizes", () => {
    const r = run([]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([]);
  });
});

describe("overlapping categories (U18 girl)", () => {
  const prizes = [{ place: 1, amount: 300 }];

  it("NONE: girls 60 to p3, U18 50 to the next U18 (p5)", () => {
    const r = run([cat("girls", U18_GIRLS, [60]), cat("u18", U18, [50])], { prizes });
    expect(r.category).toEqual([
      ["girls", 1, "p3", 60],
      ["u18", 1, "p5", 50],
    ]);
  });

  it("NONE: U18 worth more (70) → p3 takes U18, the girls' prize to p5", () => {
    const r = run([cat("girls", U18_GIRLS, [60]), cat("u18", U18, [70])], { prizes });
    expect(r.category).toEqual([
      ["girls", 1, "p5", 60],
      ["u18", 1, "p3", 70],
    ]);
  });

  it("ALLOWED: p3 gets both", () => {
    const r = run([cat("girls", U18_GIRLS, [60]), cat("u18", U18, [50])], { prizes, doublePrizes: "ALLOWED" });
    expect(r.category).toEqual([
      ["girls", 1, "p3", 60],
      ["u18", 1, "p3", 50],
    ]);
  });

  it("NONE: three overlapping lists and only two U18 girls — the third list falls to the boy", () => {
    const r = run([cat("girls", U18_GIRLS, [60]), cat("u18", U18, [50]), cat("w", WOMEN, [55])], { prizes });
    // 60 girls → p3; 55 women → p1 has 300 → skip, p3 holds → p5; 50 U18 → p3, p5 hold → p6.
    expect(r.category).toEqual([
      ["girls", 1, "p3", 60],
      ["u18", 1, "p6", 50],
      ["w", 1, "p5", 55],
    ]);
  });
});

describe("ties inside a category: category prizes are not split", () => {
  const tied: P[] = [
    { id: "a", score: 5, sex: "F", rating: 1500, birthDate: born(2010), rank: 1 },
    { id: "b", score: 5, sex: "F", rating: 1500, birthDate: born(2010), rank: 2 },
    { id: "c", score: 4, sex: "F", rating: 1500, birthDate: born(2010), rank: 3 },
  ];

  it("equal points, the tiebreak ranks a before b: 80 / 40, nothing shared", () => {
    const r = run([cat("u18", U18, [80, 40], tied)], { players: tied, prizes: [] });
    expect(r.category).toEqual([
      ["u18", 1, "a", 80],
      ["u18", 2, "b", 40],
    ]);
  });

  it("equal on everything (a shared rank): the ranking's order decides, still not shared", () => {
    const shared = tied.map((p) => ({ ...p, rank: p.id === "c" ? 3 : 1 }));
    const r = run([cat("u18", U18, [80, 40], shared)], { players: shared, prizes: [] });
    expect(r.category).toEqual([
      ["u18", 1, "a", 80],
      ["u18", 2, "b", 40],
    ]);
  });

  it("the place prizes of the same pair are split (EQUAL_SPLIT) while the category prizes are not", () => {
    const r = run([cat("u18", U18, [80, 40], tied)], {
      players: tied,
      prizes: [{ place: 1, amount: 100 }, { place: 2, amount: 60 }],
      method: "EQUAL_SPLIT",
      doublePrizes: "ALLOWED",
    });
    expect(r.main).toEqual([["a", 80], ["b", 80]]);
    expect(r.category).toEqual([
      ["u18", 1, "a", 80],
      ["u18", 2, "b", 40],
    ]);
  });
});

describe("ties across the main-prize boundary × split method", () => {
  // p3 and p4 equal on 6 points on places 3 and 4 (p3 ahead on tiebreak).
  const players: P[] = OPEN.map((p) => (p.id === "p4" ? { ...p, score: 6 } : p));
  const seniors = () => [cat("sen", SENIORS, [50], players)];

  it("HORT, no category: p3 = 100/2 + 100/4 = 75, p4 = 0/2 + 25 = 25", () => {
    const r = run([], { players, method: "HORT" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 75], ["p4", 25]]);
  });

  it("HORT + seniors 50, NONE: p4 swaps 25 for 50; p3 is then alone on 6 points → the full 100", () => {
    const r = run(seniors(), { players, method: "HORT" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["sen", 1, "p4", 50]]);
  });

  it("HORT + seniors 50, ALLOWED: p4 gets 25 + 50", () => {
    const r = run(seniors(), { players, method: "HORT", doublePrizes: "ALLOWED" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 75], ["p4", 25]]);
    expect(r.total("p4")).toBe(75);
  });

  it("EQUAL_SPLIT + seniors 50, NONE: p4's share is 50 = 50 → keeps the share; the seniors' prize to p7", () => {
    const r = run(seniors(), { players, method: "EQUAL_SPLIT" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 50], ["p4", 50]]);
    expect(r.category).toEqual([["sen", 1, "p7", 50]]);
  });

  it("EQUAL_SPLIT + seniors 50.01, NONE: p4 swaps; p3 alone → 100", () => {
    const r = run([cat("sen", SENIORS, [50.01], players)], { players, method: "EQUAL_SPLIT" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["sen", 1, "p4", 50.01]]);
  });

  it("NO_SPLIT + seniors 50, NONE: p4 (4th, no place prize) takes the seniors' prize", () => {
    const r = run(seniors(), { players, method: "NO_SPLIT" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 100]]);
    expect(r.category).toEqual([["sen", 1, "p4", 50]]);
  });

  it("HORT, three on 6 points (p3, p4, p5) on places 3–5 with prizes 100/60/30: 81.67 / 61.67 / 46.66", () => {
    // pool 190, pool/(2·3) = 31.666…; p3 50 + 31.67, p4 30 + 31.67, p5 15 + 31.67.
    // In cents: 8166.6, 6166.6, 4666.6 → floors 8166/6166/4666 = 18998, 2 cents left → 81.67, 61.67, 46.66.
    const three = OPEN.map((p) => (p.id === "p4" || p.id === "p5" ? { ...p, score: 6 } : p));
    const prizes = [...MAIN, { place: 4, amount: 60 }, { place: 5, amount: 30 }];
    const r = run([], { players: three, prizes, method: "HORT" });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 81.67], ["p4", 61.67], ["p5", 46.66]]);
    const whole = run([], { players: three, prizes, method: "HORT", rounding: "WHOLE" });
    // Whole euros: 81/61/46 = 188, 2 euros left → 82, 62, 46.
    expect(whole.main).toEqual([["p1", 300], ["p2", 200], ["p3", 82], ["p4", 62], ["p5", 46]]);
  });

  it("HORT + WHOLE + U18 70, NONE: p5 (46) swaps; p3/p4 share places 3–4 again: 100/2+160/4 = 90, 30+40 = 70", () => {
    const three = OPEN.map((p) => (p.id === "p4" || p.id === "p5" ? { ...p, score: 6 } : p));
    const prizes = [...MAIN, { place: 4, amount: 60 }, { place: 5, amount: 30 }];
    // U18 = p3, p5, p6. p3's share 82 ≥ 70 → keeps; p5's 46 < 70 → takes U18.
    // p6 (4.5 points) moves up to place 5 alone → 30.
    const r = run([cat("u18", U18, [70], three)], { players: three, prizes, method: "HORT", rounding: "WHOLE" });
    expect(r.category).toEqual([["u18", 1, "p5", 70]]);
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p3", 90], ["p4", 70], ["p6", 30]]);
  });
});

describe("a freed place prize can make another player switch back", () => {
  // Places 1..4: 300/200/100/40. p3 a woman on 3rd, p4 a senior on 4th.
  const prizes = [...MAIN, { place: 4, amount: 40 }];

  it("NONE: p3 takes women 150; p4 moves up to 3rd (100) and keeps it over seniors 60", () => {
    const r = run([cat("women", WOMEN, [150]), cat("sen", SENIORS, [60])], { prizes });
    // p5 moves to 4th (40); the seniors' 60 passes to p7.
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p4", 100], ["p5", 40]]);
    expect(r.category).toEqual([
      ["women", 1, "p3", 150],
      ["sen", 1, "p7", 60],
    ]);
  });

  it("NONE: with seniors 120, p4 swaps too and the 4th prize reaches p6", () => {
    const r = run([cat("women", WOMEN, [150]), cat("sen", SENIORS, [120])], { prizes });
    expect(r.main).toEqual([["p1", 300], ["p2", 200], ["p5", 100], ["p6", 40]]);
    expect(r.category).toEqual([
      ["women", 1, "p3", 150],
      ["sen", 1, "p4", 120],
    ]);
  });
});

describe("zero and odd amounts", () => {
  it("a category prize of 0 (a trophy) goes to the best player without a place prize", () => {
    const r = run([cat("women", WOMEN, [0])]);
    // p1 300 ≥ 0, p3 100 ≥ 0 → skipped; p5 has no place prize → the trophy.
    expect(r.category).toEqual([["women", 1, "p5", 0]]);
  });

  it("a place prize of 0 counts as a prize: equal to a 0 category prize → keeps the place", () => {
    const r = run([cat("women", WOMEN, [0])], { prizes: [{ place: 1, amount: 0 }] });
    expect(r.main).toEqual([["p1", 0]]);
    expect(r.category).toEqual([["women", 1, "p3", 0]]);
  });

  it("odd amounts are paid as configured (category prizes are never rounded)", () => {
    const r = run([cat("u18", U18, [33.33, 0.01])], { rounding: "WHOLE" });
    expect(r.category).toEqual([
      ["u18", 1, "p5", 33.33],
      ["u18", 2, "p6", 0.01],
    ]);
  });
});

describe("withdrawn and forfeiting players: the ranking decides (the existing prize rule)", () => {
  it("a player with a row in the ranking is awarded like everybody else", () => {
    // p5 withdrew after round 4 but keeps her row (and points) in the table.
    const r = run([cat("u18", U18, [50])]);
    expect(r.category).toEqual([["u18", 1, "p5", 50]]);
  });

  it("a player left out of the ranking (no row) never receives a prize, even if eligible", () => {
    const players = OPEN.filter((p) => p.id !== "p5");
    const r = run([cat("u18", U18, [50, 25], OPEN)], { players });
    // The eligible set still names p5, but p5 is not in the ranking.
    expect(r.category).toEqual([
      ["u18", 1, "p6", 50],
      ["u18", 2, null, 25],
    ]);
  });
});

describe("large field", () => {
  // 200 players, all on different points; place k (1..10) pays 110 − 10k;
  // the category takes every even-numbered player.
  const players: P[] = Array.from({ length: 200 }, (_, i) => ({
    id: `x${i + 1}`,
    score: 200 - i,
    rating: 1500,
    birthDate: null,
  }));
  const prizes = Array.from({ length: 10 }, (_, i) => ({ place: i + 1, amount: 100 - 10 * i }));
  const even: CategoryPrizeInput = {
    categoryId: "even",
    amounts: [50],
    eligible: new Set(players.filter((_, i) => (i + 1) % 2 === 0).map((p) => p.id)),
  };

  it("NONE: x2 (90), x4 (70), x6 (50 = 50) keep their places; x8 (30) swaps; x9..x11 move up", () => {
    const result = awardPrizes(ranking(players), prizes, "NO_SPLIT", [even]);
    expect(result.category).toEqual([{ categoryId: "even", place: 1, amount: 50, playerId: "x8" }]);
    const amount = new Map(result.main.map((r) => [r.playerId, r.amount]));
    expect(amount.get("x6")).toBe(50);
    expect(amount.has("x8")).toBe(false);
    expect(amount.get("x9")).toBe(30);
    expect(amount.get("x10")).toBe(20);
    expect(amount.get("x11")).toBe(10);
    expect(result.main).toHaveLength(10);
  });

  it("ALLOWED: x2 gets the category prize on top of the 2nd prize", () => {
    const result = awardPrizes(ranking(players), prizes, "NO_SPLIT", [even], { doublePrizes: "ALLOWED" });
    expect(result.category[0].playerId).toBe("x2");
    expect(result.main.find((r) => r.playerId === "x2")?.amount).toBe(90);
  });

  it("NONE: ten categories of 1000 each (every tenth player from x10 on): the ten category winners leave the place list", () => {
    const categories: CategoryPrizeInput[] = Array.from({ length: 10 }, (_, c) => ({
      categoryId: `c${c}`,
      amounts: [1000],
      eligible: new Set([`x${(c + 1) * 10}`]),
    }));
    const result = awardPrizes(ranking(players), prizes, "NO_SPLIT", categories);
    expect(result.category.map((r) => r.playerId)).toEqual(
      Array.from({ length: 10 }, (_, c) => `x${(c + 1) * 10}`),
    );
    // x10 leaves the place list: places 1..10 go to x1..x9 and x11.
    expect(result.main.map((r) => r.playerId)).toEqual(["x1", "x2", "x3", "x4", "x5", "x6", "x7", "x8", "x9", "x11"]);
  });
});

describe("every amount paid once: the sum of the prizes is the sum configured (minus the unawarded)", () => {
  const cases: [string, SplitMethod, "NONE" | "ALLOWED", "CENT" | "WHOLE"][] = [];
  for (const method of ["HORT", "EQUAL_SPLIT", "NO_SPLIT"] as SplitMethod[]) {
    for (const dp of ["NONE", "ALLOWED"] as const) {
      for (const rounding of ["CENT", "WHOLE"] as const) cases.push([`${method} ${dp} ${rounding}`, method, dp, rounding]);
    }
  }
  // A field with ties everywhere: points 6, 6, 5, 5, 5, 4, 4, 3.
  const scores = [6, 6, 5, 5, 5, 4, 4, 3];
  const players = OPEN.map((p, i) => ({ ...p, score: scores[i] }));
  const prizes = [
    { place: 1, amount: 333.33 },
    { place: 2, amount: 222.22 },
    { place: 3, amount: 111.11 },
    { place: 4, amount: 55 },
    { place: 5, amount: 25 },
  ];
  it.each(cases)("%s", (_name, method, doublePrizes, rounding) => {
    const categories = [cat("w", WOMEN, [150, 80], players), cat("u18", U18, [120], players), cat("sen", SENIORS, [60, 30], players)];
    const result = awardPrizes(ranking(players), prizes, method, categories, { doublePrizes, rounding });
    const cents = (x: number) => Math.round(x * 100);
    const mainSum = result.main.reduce((a, r) => a + cents(r.amount), 0);
    // Every place prize is paid exactly (the field is longer than the prize list).
    expect(mainSum).toBe(prizes.reduce((a, p) => a + cents(p.amount), 0));
    if (doublePrizes === "NONE") {
      const winners = [...result.main.map((r) => r.playerId), ...result.category.map((r) => r.playerId).filter(Boolean)];
      expect(new Set(winners).size).toBe(winners.length);
    }
  });
});

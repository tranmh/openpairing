/**
 * "No double prizes" (NONE, docs/plans/arbiter-case-decisions.md D6.3): the
 * arbiter goes down the place list from rank 1; at each player eligible for
 * an open category prize the highest such prize is compared with the place
 * prize as it stands then (players above decided, everyone below still on the
 * list). The higher wins, equal → the place prize; a player who swaps a place
 * prize for a category prize leaves the place list. A decision is never
 * revisited, so the result is always one valid assignment.
 *
 * Every expected value below is worked out by hand; the property test at the
 * end checks the invariants on a few thousand seeded random configurations.
 */
import { describe, it, expect } from "vitest";
import {
  awardPrizes,
  calculatePrizes,
  type AwardResult,
  type CategoryPrizeInput,
  type PrizeInput,
  type PrizeRounding,
  type SplitMethod,
  type StandingEntry,
} from "../calculator";

type Row = [id: string, score: number, rank?: number];

function standings(rows: Row[]): StandingEntry[] {
  return rows.map(([playerId, score, rank], i) => ({ playerId, score, rank: rank ?? i + 1 }));
}

function places(...amounts: (number | null)[]): PrizeInput[] {
  return amounts.flatMap((amount, i) => (amount === null ? [] : [{ place: i + 1, amount }]));
}

function cat(categoryId: string, amounts: number[], eligible: string[]): CategoryPrizeInput {
  return { categoryId, amounts, eligible: new Set(eligible) };
}

/** player → "P <amount>" or "<category>#<place> <amount>"; unawarded prizes listed apart. */
function summary(result: AwardResult) {
  const won: Record<string, string> = {};
  for (const r of result.main) won[r.playerId] = `P ${r.amount}`;
  const unawarded: string[] = [];
  for (const c of result.category) {
    if (c.playerId === null) unawarded.push(`${c.categoryId}#${c.place}`);
    else won[c.playerId] = `${c.categoryId}#${c.place} ${c.amount}`;
  }
  return { won, unawarded };
}

function none(
  rows: Row[],
  prizes: PrizeInput[],
  method: SplitMethod,
  categories: CategoryPrizeInput[],
  rounding: PrizeRounding = "CENT",
) {
  return summary(awardPrizes(standings(rows), prizes, method, categories, { doublePrizes: "NONE", rounding }));
}

// The review's reproduction: p0..p2 on 10 points, Hort, place prizes 80/20/10.
const REVIEW_ROWS: Row[] = [
  ["p0", 10], ["p1", 10], ["p2", 10], ["p3", 9.5], ["p4", 9], ["p5", 8.5],
];
const REVIEW_CATS = [cat("c0", [60, 30], ["p0"]), cat("c1", [60], ["p0", "p1", "p2", "p5"])];

describe("the review's cycle: one valid answer, the one written by hand", () => {
  it("HORT/CENT: p0 (58.34) takes c0 60; p1 (now 65 with p2) keeps; p2 (35) takes c1 60; p1 alone → 80", () => {
    // p0..p2 share places 1-3 (pool 110): p0 = 40 + 18.33 = 58.33 (+1 cent) = 58.34 < 60 → c0#1.
    // Without p0: p1, p2 share places 1-2 (pool 100): p1 = 40 + 25 = 65 ≥ 60 → keeps.
    // p2 = 10 + 25 = 35 < 60 → c1#1. Final list p1, p3, p4: 80, 20, 10.
    expect(none(REVIEW_ROWS, places(80, 20, 10), "HORT", REVIEW_CATS)).toEqual({
      won: { p0: "c0#1 60", p1: "P 80", p2: "c1#1 60", p3: "P 20", p4: "P 10" },
      unawarded: ["c0#2"],
    });
  });

  it("nobody is paid twice and the place prizes sum to 110", () => {
    const r = awardPrizes(standings(REVIEW_ROWS), places(80, 20, 10), "HORT", REVIEW_CATS);
    const winners = new Set(r.category.flatMap((c) => (c.playerId ? [c.playerId] : [])));
    expect(r.main.some((m) => winners.has(m.playerId))).toBe(false);
    expect(r.main.reduce((s, m) => s + m.amount, 0)).toBeCloseTo(110, 10);
  });

  it("HORT/WHOLE: p0's share 59 < 60, the same answer", () => {
    // Floors 58/28/23 = 109, the left unit to p0 → 59.
    expect(none(REVIEW_ROWS, places(80, 20, 10), "HORT", REVIEW_CATS, "WHOLE")).toEqual({
      won: { p0: "c0#1 60", p1: "P 80", p2: "c1#1 60", p3: "P 20", p4: "P 10" },
      unawarded: ["c0#2"],
    });
  });

  it("EQUAL_SPLIT: p0 (36.67) and p1 (50 with p2) both swap; p2 alone on 10 points → 80", () => {
    expect(none(REVIEW_ROWS, places(80, 20, 10), "EQUAL_SPLIT", REVIEW_CATS)).toEqual({
      won: { p0: "c0#1 60", p1: "c1#1 60", p2: "P 80", p3: "P 20", p4: "P 10" },
      unawarded: ["c0#2"],
    });
  });

  it("NO_SPLIT: p0 keeps 80; p1 swaps 20 for 60; p2 moves up to 20, p3 to 10", () => {
    expect(none(REVIEW_ROWS, places(80, 20, 10), "NO_SPLIT", REVIEW_CATS)).toEqual({
      won: { p0: "P 80", p1: "c1#1 60", p2: "P 20", p3: "P 10" },
      unawarded: ["c0#1", "c0#2"],
    });
  });
});

const ABCDEF: Row[] = [["a", 10], ["b", 9], ["c", 8], ["d", 7], ["e", 6], ["f", 5]];

describe("chains worked out by hand", () => {
  it("1. b swaps 50 for 60; c (also eligible) gets nothing more; the 2nd prize to c", () => {
    expect(none(ABCDEF.slice(0, 4), places(100, 50, 20), "NO_SPLIT", [cat("X", [60], ["b", "c"])])).toEqual({
      won: { a: "P 100", b: "X#1 60", c: "P 50", d: "P 20" },
      unawarded: [],
    });
  });

  it("2. equal amounts: b keeps 50 = 50; c swaps 20 for 50", () => {
    expect(none(ABCDEF.slice(0, 4), places(100, 50, 20), "NO_SPLIT", [cat("X", [50], ["b", "c"])])).toEqual({
      won: { a: "P 100", b: "P 50", c: "X#1 50", d: "P 20" },
      unawarded: [],
    });
  });

  it("3. the place prize passes down twice: b → X 90, c (now 2nd, 80) → Y 85", () => {
    expect(
      none(ABCDEF, places(100, 80, 60, 40), "NO_SPLIT", [cat("X", [90], ["b"]), cat("Y", [85], ["c"])]),
    ).toEqual({
      won: { a: "P 100", b: "X#1 90", c: "Y#1 85", d: "P 80", e: "P 60", f: "P 40" },
      unawarded: [],
    });
  });

  it("4. the moved-up place prize (80) beats Y 70: c keeps it, Y unawarded", () => {
    expect(
      none(ABCDEF, places(100, 80, 60, 40), "NO_SPLIT", [cat("X", [90], ["b"]), cat("Y", [70], ["c"])]),
    ).toEqual({
      won: { a: "P 100", b: "X#1 90", c: "P 80", d: "P 60", e: "P 40" },
      unawarded: ["Y#1"],
    });
  });

  it("5. Y 70 then passes to d (3rd after b left, 60)", () => {
    expect(
      none(ABCDEF, places(100, 80, 60, 40), "NO_SPLIT", [cat("X", [90], ["b"]), cat("Y", [70], ["c", "d"])]),
    ).toEqual({
      won: { a: "P 100", b: "X#1 90", c: "P 80", d: "Y#1 70", e: "P 60", f: "P 40" },
      unawarded: [],
    });
  });

  it("6. a player in two categories takes the higher one; the other has nobody left", () => {
    expect(
      none(ABCDEF.slice(0, 3), places(100, 50), "NO_SPLIT", [cat("X", [60], ["b"]), cat("Y", [70], ["b", "c"])]),
    ).toEqual({
      won: { a: "P 100", b: "Y#1 70", c: "P 50" },
      unawarded: ["X#1"],
    });
  });

  it("7. equal amounts in two categories: the category listed first; c takes the other", () => {
    expect(
      none(ABCDEF.slice(0, 4), places(100, 50), "NO_SPLIT", [cat("X", [70], ["b"]), cat("Y", [70], ["b", "c"])]),
    ).toEqual({
      won: { a: "P 100", b: "X#1 70", c: "Y#1 70", d: "P 50" },
      unawarded: [],
    });
  });

  it("8. 1st and 2nd prize of one category: b takes 60; c (now 50) keeps; d (now 30) takes 40", () => {
    expect(none(ABCDEF.slice(0, 5), places(100, 50, 30), "NO_SPLIT", [cat("X", [60, 40], ["b", "c", "d"])])).toEqual({
      won: { a: "P 100", b: "X#1 60", c: "P 50", d: "X#2 40", e: "P 30" },
      unawarded: [],
    });
  });

  it("9. a player on a place without a prize takes the category prize and keeps the place (c stays 3rd)", () => {
    expect(none(ABCDEF.slice(0, 4), places(100, null, 50), "NO_SPLIT", [cat("X", [10], ["b"])])).toEqual({
      won: { a: "P 100", b: "X#1 10", c: "P 50" },
      unawarded: [],
    });
  });

  it("10. a place prize of 0 against a category prize of 0: the place prize; the trophy to c", () => {
    expect(none(ABCDEF.slice(0, 3), places(100, 0), "NO_SPLIT", [cat("X", [0], ["b", "c"])])).toEqual({
      won: { a: "P 100", b: "P 0", c: "X#1 0" },
      unawarded: [],
    });
  });

  const TIE: Row[] = [["a", 10], ["b", 9], ["c", 9], ["d", 8]];

  it("11. HORT tie b/c (42.5 / 27.5): c swaps for 30; b alone on 9 points → the full 50", () => {
    expect(none(TIE, places(100, 50, 20), "HORT", [cat("X", [30], ["c"])])).toEqual({
      won: { a: "P 100", b: "P 50", c: "X#1 30", d: "P 20" },
      unawarded: [],
    });
  });

  it("12. HORT tie: b swaps 42.5 for 45; c alone → 50", () => {
    expect(none(TIE, places(100, 50, 20), "HORT", [cat("X", [45], ["b"])])).toEqual({
      won: { a: "P 100", b: "X#1 45", c: "P 50", d: "P 20" },
      unawarded: [],
    });
  });

  it("13. b's 42.5 = X 42.5 → keeps the place; c's swap later raises b to 50 (not revisited, b is paid 50)", () => {
    expect(none(TIE, places(100, 50, 20), "HORT", [cat("X", [42.5], ["b"]), cat("Y", [30], ["c"])])).toEqual({
      won: { a: "P 100", b: "P 50", c: "Y#1 30", d: "P 20" },
      unawarded: ["X#1"],
    });
  });

  it("14. a shared rank (equal on everything): a and b 80 each; a swaps for 81, b alone → 100", () => {
    const rows: Row[] = [["a", 10, 1], ["b", 10, 1], ["c", 9, 3]];
    expect(none(rows, places(100, 60), "HORT", [cat("X", [80], ["b"]), cat("Y", [81], ["a"])])).toEqual({
      won: { a: "Y#1 81", b: "P 100", c: "P 60" },
      unawarded: ["X#1"],
    });
  });

  it("15. three overlapping lists, two eligible players without place prizes: the lowest list stays open", () => {
    expect(
      none(ABCDEF.slice(0, 4), places(100, 50), "NO_SPLIT", [
        cat("X", [40], ["c", "d"]),
        cat("Y", [45], ["c"]),
        cat("Z", [42], ["c", "d"]),
      ]),
    ).toEqual({
      won: { a: "P 100", b: "P 50", c: "Y#1 45", d: "Z#1 42" },
      unawarded: ["X#1"],
    });
  });

  it("16. b takes X 30 (its best); c then moves up to 20 and takes Y 50", () => {
    expect(
      none(ABCDEF.slice(0, 5), places(100, 20, 10), "NO_SPLIT", [cat("X", [30], ["b", "c"]), cat("Y", [50], ["c"])]),
    ).toEqual({
      won: { a: "P 100", b: "X#1 30", c: "Y#1 50", d: "P 20", e: "P 10" },
      unawarded: [],
    });
  });

  const WHOLE_TIE: Row[] = [["a", 10], ["b", 9], ["c", 9], ["d", 8]];

  it("17. CENT: b's Hort share 38.25 < 38.50 → swaps; c alone → 51; d 3rd → 0", () => {
    expect(none(WHOLE_TIE, places(100, 51, 0), "HORT", [cat("X", [38.5], ["b"])])).toEqual({
      won: { a: "P 100", b: "X#1 38.5", c: "P 51", d: "P 0" },
      unawarded: [],
    });
  });

  it("18. WHOLE: the same share rounds to 39 ≥ 38.50 → b keeps it (c 12)", () => {
    // Floors 38 / 12 = 50, the left unit to b → 39.
    expect(none(WHOLE_TIE, places(100, 51, 0), "HORT", [cat("X", [38.5], ["b"])], "WHOLE")).toEqual({
      won: { a: "P 100", b: "P 39", c: "P 12" },
      unawarded: ["X#1"],
    });
  });

  it("19. more category prizes than eligible players: the 3rd stays unawarded", () => {
    expect(none(ABCDEF.slice(0, 3), places(100), "NO_SPLIT", [cat("X", [50, 30, 20], ["b", "c"])])).toEqual({
      won: { a: "P 100", b: "X#1 50", c: "X#2 30" },
      unawarded: ["X#3"],
    });
  });

  it("20. an eligible player without a row in the ranking never wins", () => {
    expect(none(ABCDEF.slice(0, 2), places(100), "NO_SPLIT", [cat("X", [10], ["z"])])).toEqual({
      won: { a: "P 100" },
      unawarded: ["X#1"],
    });
  });

  it("21. the winner swaps too: a's 100 < X 150; b moves up to 100 and keeps it over Y 60", () => {
    expect(
      none(ABCDEF.slice(0, 4), places(100, 50, 20), "NO_SPLIT", [cat("X", [150], ["a"]), cat("Y", [60], ["b"])]),
    ).toEqual({
      won: { a: "X#1 150", b: "P 100", c: "P 50", d: "P 20" },
      unawarded: ["Y#1"],
    });
  });

  it("22. EQUAL_SPLIT three-way tie on places 1-3 (60 each): a swaps for 61; b, c then share 1-2 (75 each)", () => {
    const rows: Row[] = [["a", 10], ["b", 10], ["c", 10], ["d", 9]];
    expect(none(rows, places(100, 50, 30), "EQUAL_SPLIT", [cat("X", [61], ["a", "b", "c"])])).toEqual({
      won: { a: "X#1 61", b: "P 75", c: "P 75", d: "P 30" },
      unawarded: [],
    });
  });

  it("23. X 61/61: a takes the 1st; b and c then share 1-2 (75 ≥ 61) and keep; the 2nd stays unawarded", () => {
    const rows: Row[] = [["a", 10], ["b", 10], ["c", 10], ["d", 9]];
    expect(none(rows, places(100, 50, 30), "EQUAL_SPLIT", [cat("X", [61, 61], ["a", "b", "c"])])).toEqual({
      won: { a: "X#1 61", b: "P 75", c: "P 75", d: "P 30" },
      unawarded: ["X#2"],
    });
  });

  it("24. ALLOWED is unchanged by NONE's procedure: everyone gets every list", () => {
    const r = summary(
      awardPrizes(standings(REVIEW_ROWS), places(80, 20, 10), "HORT", REVIEW_CATS, { doublePrizes: "ALLOWED" }),
    );
    // c0's 2nd prize: c0 takes only p0, who already has its 1st.
    expect(r.unawarded).toEqual(["c0#2"]);
    expect(r.won.p2).toBe("P 23.33");
  });
});

// ---------------------------------------------------------------------------
// Property test: seeded random configurations, invariants of a valid result.
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Config {
  rows: StandingEntry[];
  prizes: PrizeInput[];
  categories: CategoryPrizeInput[];
}

function randomConfig(rnd: () => number): Config {
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const n = int(1, 9);
  const rows: StandingEntry[] = [];
  let score = 10;
  for (let i = 0; i < n; i++) {
    if (i > 0 && rnd() < 0.55) score -= 0.5; // ties about half the time
    const prev = rows[i - 1];
    const sharedRank = prev && prev.score === score && rnd() < 0.25;
    rows.push({ playerId: `p${i}`, score, rank: sharedRank ? prev.rank : i + 1 });
  }
  const pool = [0, 10, 20, 25, 30, 35, 40, 50, 60, 65, 80, 100, 33.33, 12.5, 58.34];
  const amount = () => (rnd() < 0.7 ? pool[int(0, pool.length - 1)] : int(0, 15000) / 100);
  const prizes: PrizeInput[] = [];
  const placeCount = int(0, 6);
  for (let place = 1; place <= placeCount; place++) {
    if (rnd() < 0.15) continue; // a gap
    prizes.push({ place, amount: amount() });
  }
  const categories: CategoryPrizeInput[] = [];
  const catCount = int(0, 4);
  for (let c = 0; c < catCount; c++) {
    const amounts = Array.from({ length: int(1, 3) }, amount).sort((x, y) => y - x);
    const eligible = new Set(rows.filter(() => rnd() < 0.5).map((r) => r.playerId));
    if (rnd() < 0.1) eligible.add("outsider");
    categories.push({ categoryId: `c${c}`, amounts, eligible });
  }
  return { rows, prizes, categories };
}

function sameMain(a: readonly { playerId: string; amount: number; place: number }[], b: typeof a) {
  return a.length === b.length && a.every((x, i) => x.playerId === b[i].playerId && x.amount === b[i].amount && x.place === b[i].place);
}

describe("property: NONE always returns one valid, deterministic assignment", () => {
  const METHODS: SplitMethod[] = ["HORT", "EQUAL_SPLIT", "NO_SPLIT"];
  const ROUNDINGS: PrizeRounding[] = ["CENT", "WHOLE"];
  const rnd = mulberry32(20261215);
  const configs = Array.from({ length: 700 }, () => randomConfig(rnd));

  it("4200 runs (700 configs × 3 methods × 2 roundings)", () => {
    let runs = 0;
    for (const cfg of configs) {
      for (const method of METHODS) {
        for (const rounding of ROUNDINGS) {
          runs++;
          const ctx = JSON.stringify({ cfg: { ...cfg, categories: cfg.categories.map((c) => ({ ...c, eligible: [...c.eligible] })) }, method, rounding });
          const opts = { doublePrizes: "NONE" as const, rounding };
          const result = awardPrizes(cfg.rows, cfg.prizes, method, cfg.categories, opts);

          // Deterministic.
          expect(awardPrizes(cfg.rows, cfg.prizes, method, cfg.categories, opts), ctx).toEqual(result);

          // Every configured category prize appears once, in order, with its amount.
          const configured = cfg.categories.flatMap((c) => c.amounts.map((amount, k) => ({ categoryId: c.categoryId, place: k + 1, amount })));
          expect(result.category.map(({ categoryId, place, amount }) => ({ categoryId, place, amount })), ctx).toEqual(configured);

          // Winners are eligible, ranked and distinct.
          const rankedIds = new Set(cfg.rows.map((r) => r.playerId));
          const winners = new Map<string, number>();
          result.category.forEach((c, idx) => {
            if (c.playerId === null) return;
            const def = cfg.categories.find((x) => x.categoryId === c.categoryId)!;
            expect(def.eligible.has(c.playerId) && rankedIds.has(c.playerId), ctx).toBe(true);
            expect(winners.has(c.playerId), ctx).toBe(false);
            winners.set(c.playerId, idx);
          });

          // Nobody holds a place prize and a category prize.
          for (const m of result.main) expect(winners.has(m.playerId), ctx).toBe(false);
          const mainIds = new Set(result.main.map((m) => m.playerId));
          expect(mainIds.size, ctx).toBe(result.main.length);

          // The place prizes are exactly calculatePrizes of the list without
          // some of the category winners (amounts = configured prizes or
          // shares of them; every tie group paid the sum of its prizes).
          const w = [...winners.keys()];
          let found = false;
          for (let mask = 0; mask < 1 << w.length && !found; mask++) {
            const out = new Set(w.filter((_, i) => mask & (1 << i)));
            const expected = calculatePrizes(cfg.rows.filter((r) => !out.has(r.playerId)), cfg.prizes, method, { rounding });
            found = sameMain(result.main, expected);
          }
          expect(found, ctx).toBe(true);

          // Award order key (highest first, then category, then place).
          const catIndex = (id: string) => cfg.categories.findIndex((c) => c.categoryId === id);
          const before = (x: (typeof result.category)[number], y: typeof x) =>
            x.amount > y.amount ||
            (x.amount === y.amount && (catIndex(x.categoryId) < catIndex(y.categoryId) || (x.categoryId === y.categoryId && x.place < y.place)));

          result.category.forEach((award) => {
            const def = cfg.categories.find((x) => x.categoryId === award.categoryId)!;
            const winnerPos = award.playerId === null ? Infinity : cfg.rows.findIndex((r) => r.playerId === award.playerId);
            // Every eligible player ranked above the winner (all of them if
            // unawarded) holds a place prize or a category prize handed out
            // before this one.
            cfg.rows.forEach((r, pos) => {
              if (pos >= winnerPos || !def.eligible.has(r.playerId)) return;
              const held = winners.get(r.playerId);
              const ok = mainIds.has(r.playerId) || (held !== undefined && before(result.category[held], award));
              expect(ok, ctx).toBe(true);
            });
          });
        }
      }
    }
    expect(runs).toBe(4200);
  });
});

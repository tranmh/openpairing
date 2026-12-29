/**
 * Prize shares rounded to whole currency units (D6.2,
 * `Tournament.prizeRounding` WHOLE) next to the cent rule (CENT, the default
 * and the behaviour before the setting). Expected amounts by hand:
 *
 * - every share is rounded down to the unit (a cent, or a whole euro);
 * - the units left over go one each to the higher-placed players of the group;
 * - a prize sum that is not whole (100.50) under WHOLE: the cents beyond the
 *   last whole euro go to the highest-placed player of the group;
 * - a prize nobody shares is paid as configured.
 */
import { describe, it, expect } from "vitest";
import { calculatePrizes, type SplitMethod, type StandingEntry } from "../calculator";

/** `n` players tied on points from place `from` on, then one player per place below. */
function field(groups: number[]): StandingEntry[] {
  const rows: StandingEntry[] = [];
  let score = 100;
  for (const size of groups) {
    for (let k = 0; k < size; k++) rows.push({ playerId: `p${rows.length + 1}`, rank: rows.length + 1, score });
    score -= 1;
  }
  return rows;
}

const amounts = (rows: StandingEntry[], prizes: number[], method: SplitMethod, rounding?: "CENT" | "WHOLE") =>
  calculatePrizes(
    rows,
    prizes.map((amount, i) => ({ place: i + 1, amount })),
    method,
    rounding ? { rounding } : {},
  ).map((r) => r.amount);

describe("hand-worked cases", () => {
  it.each([
    // [title, groups, prizes, method, CENT, WHOLE]
    ["2 tied, 100/50 equal split: 75 each", [2], [100, 50], "EQUAL_SPLIT", [75, 75], [75, 75]],
    ["3 tied, 100/50/25 equal split: 58.33…", [3], [100, 50, 25], "EQUAL_SPLIT", [58.34, 58.33, 58.33], [59, 58, 58]],
    ["3 tied, 100/50/20 equal split: 56.66…", [3], [100, 50, 20], "EQUAL_SPLIT", [56.67, 56.67, 56.66], [57, 57, 56]],
    ["2 tied, 500/300 Hort: 250+200, 150+200", [2], [500, 300], "HORT", [450, 350], [450, 350]],
    ["3 tied, 100/50/25 Hort", [3], [100, 50, 25], "HORT", [79.17, 54.17, 41.66], [80, 54, 41]],
    ["4 tied on a 2-prize list (100/50) equal split: 37.50", [4], [100, 50], "EQUAL_SPLIT", [37.5, 37.5, 37.5, 37.5], [38, 38, 37, 37]],
    ["7 tied, 100 equal split: 14.28…", [7], [100], "EQUAL_SPLIT", [14.29, 14.29, 14.29, 14.29, 14.28, 14.28, 14.28], [15, 15, 14, 14, 14, 14, 14]],
    ["3 tied, 10 equal split: 3.33…", [3], [10], "EQUAL_SPLIT", [3.34, 3.33, 3.33], [4, 3, 3]],
    ["2 tied, 1 equal split: 0.50", [2], [1], "EQUAL_SPLIT", [0.5, 0.5], [1, 0]],
    ["3 tied, 1 equal split", [3], [1], "EQUAL_SPLIT", [0.34, 0.33, 0.33], [1, 0, 0]],
    ["2 tied, 0/0", [2], [0, 0], "EQUAL_SPLIT", [0, 0], [0, 0]],
    ["sum not whole: 2 tied, 100.50/50 equal split", [2], [100.5, 50], "EQUAL_SPLIT", [75.25, 75.25], [75.5, 75]],
    ["sum not whole: 3 tied, 100.99", [3], [100.99], "EQUAL_SPLIT", [33.67, 33.66, 33.66], [34.99, 33, 33]],
    ["sum not whole, Hort: 2 tied 100.50/50.25", [2], [100.5, 50.25], "HORT", [87.94, 62.81], [88.75, 62]],
    ["not shared: 1st alone 99.99", [1, 1], [99.99, 50], "EQUAL_SPLIT", [99.99, 50], [99.99, 50]],
    ["not shared, Hort: alone 33.33", [1], [33.33], "HORT", [33.33], [33.33]],
    ["NO_SPLIT is never rounded", [3], [100.5, 50.25, 0.01], "NO_SPLIT", [100.5, 50.25, 0.01], [100.5, 50.25, 0.01]],
    ["2 groups: 2 tied on 1–2 (300/200), 3 tied on 3–5 (100/50/25)", [2, 3], [300, 200, 100, 50, 25], "EQUAL_SPLIT", [250, 250, 58.34, 58.33, 58.33], [250, 250, 59, 58, 58]],
    ["2 groups Hort", [2, 3], [300, 200, 100, 50, 25], "HORT", [275, 225, 79.17, 54.17, 41.66], [275, 225, 80, 54, 41]],
  ] as const)("%s", (_t, groups, prizes, method, cent, whole) => {
    const rows = field([...groups]);
    expect(amounts(rows, [...prizes], method)).toEqual(cent);
    expect(amounts(rows, [...prizes], method, "CENT")).toEqual(cent);
    expect(amounts(rows, [...prizes], method, "WHOLE")).toEqual(whole);
  });
});

/**
 * The equal split of a whole sum S among n players, by hand: q = ⌊S/n⌋ euros
 * each, the r = S − q·n euros left over one each to the first r players.
 */
function handWhole(sum: number, n: number): number[] {
  const q = Math.floor(sum / n);
  const r = sum - q * n;
  return Array.from({ length: n }, (_, i) => q + (i < r ? 1 : 0));
}

/** The same one level down: in cents. */
function handCent(sum: number, n: number): number[] {
  return handWhole(Math.round(sum * 100), n).map((c) => c / 100);
}

describe("equal split of one prize among n tied players (WHOLE and CENT)", () => {
  const sums = [1, 7, 10, 99, 100, 101, 250, 333, 999, 1000, 1234];
  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  for (const sum of sums) {
    for (const n of sizes) {
      it(`${sum} among ${n}`, () => {
        const rows = field([n]);
        expect(amounts(rows, [sum], "EQUAL_SPLIT", "WHOLE")).toEqual(n === 1 ? [sum] : handWhole(sum, n));
        expect(amounts(rows, [sum], "EQUAL_SPLIT", "CENT")).toEqual(handCent(sum, n));
        const paid = amounts(rows, [sum], "EQUAL_SPLIT", "WHOLE").reduce((a, b) => a + b, 0);
        expect(paid).toBe(sum);
      });
    }
  }
});

describe("Hort, 2 tied players on places 1–2, whole prizes a ≥ b", () => {
  // Shares: a/2 + (a+b)/4 and b/2 + (a+b)/4. In whole euros: both rounded
  // down, the euro left over (when a+b is odd… or the quarters add up) to the 1st.
  const pairs: [number, number][] = [
    [500, 300], [500, 301], [501, 300], [100, 1], [101, 0], [3, 2], [1, 1], [1, 0], [999, 998], [250, 125],
  ];
  it.each(pairs)("%i / %i", (a, b) => {
    const first = a / 2 + (a + b) / 4;
    const second = b / 2 + (a + b) / 4;
    const f = Math.floor(first);
    const s = Math.floor(second);
    const left = a + b - f - s;
    const expected = [f + (left >= 1 ? 1 : 0), s + (left >= 2 ? 1 : 0)];
    expect(amounts(field([2]), [a, b], "HORT", "WHOLE")).toEqual(expected);
    expect(expected[0] + expected[1]).toBe(a + b);
  });
});

describe("the whole-euro rule never pays a group more or less than its prizes", () => {
  const prizeLists = [
    [300, 200, 100],
    [1000, 500, 250, 125, 60],
    [77, 55, 33, 11],
    [100.5, 50.25, 25.1],
    [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  ];
  const layouts = [[1, 1, 1], [2, 2], [3, 1], [1, 4], [5], [2, 3, 2], [10], [1, 2, 3, 4]];
  for (const method of ["HORT", "EQUAL_SPLIT"] as const) {
    for (const prizes of prizeLists) {
      for (const groups of layouts) {
        it(`${method} ${prizes.join("/")} groups ${groups.join("+")}`, () => {
          const rows = field([...groups, 1, 1]);
          const whole = amounts(rows, prizes, method, "WHOLE");
          const cent = amounts(rows, prizes, method, "CENT");
          const cents = (xs: number[]) => xs.reduce((a, x) => a + Math.round(x * 100), 0);
          const configured = prizes.slice(0, Math.min(prizes.length, rows.length)).reduce((a, x) => a + Math.round(x * 100), 0);
          expect(cents(whole)).toBe(configured);
          expect(cents(cent)).toBe(configured);
          // In a group every share is whole except (sum not whole) the first one's.
          if (prizes.every(Number.isInteger)) for (const x of whole) expect(Number.isInteger(x)).toBe(true);
          // Higher place never gets less than a lower place within one tied group (equal split).
          if (method === "EQUAL_SPLIT") {
            let start = 0;
            for (const size of groups) {
              const g = whole.slice(start, start + size);
              for (let k = 1; k < g.length; k++) expect(g[k - 1]).toBeGreaterThanOrEqual(g[k]);
              start += size;
            }
          }
        });
      }
    }
  }
});

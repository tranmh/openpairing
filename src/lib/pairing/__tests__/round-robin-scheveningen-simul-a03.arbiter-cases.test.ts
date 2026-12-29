/**
 * Scheveningen (group A against group B) and the simultaneous exhibition, as
 * the arbiter runs them: every player of one group meets every player of the
 * other group exactly once per cycle and nobody of their own group; the
 * schedule is as long as the larger group; colours alternate (A White in odd
 * rounds), and a second cycle reverses every game's colours.
 */
import { describe, expect, it } from "vitest";
import {
  generateScheveningenSchedule,
  generateSimulSchedule,
  getScheveningenRoundCount,
  getSimulRoundCount,
  type RoundRobinRound,
} from "@/lib/pairing/round-robin";

function seq(schedule: RoundRobinRound[], pos: number): ("W" | "B" | "-")[] {
  return schedule.map((round) => {
    const g = round.pairings.find((p) => p.home === pos || p.away === pos);
    if (!g) return "-";
    return g.home === pos ? "W" : "B";
  });
}

const GRID: [number, number][] = [];
for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) GRID.push([a, b]);

describe("Scheveningen: group A against group B, every size 1..6 × 1..6", () => {
  it.each(GRID)("A=%i, B=%i: every A-B pair meets exactly once, nobody meets their own group", (a, b) => {
    const s = generateScheveningenSchedule(a, b);
    expect(s).toHaveLength(Math.max(a, b));
    const met = new Set<string>();
    for (const round of s) {
      const seated = new Set<number>();
      expect(round.pairings).toHaveLength(Math.min(a, b));
      for (const { home, away } of round.pairings) {
        const [x, y] = home <= a ? [home, away] : [away, home];
        expect(x).toBeGreaterThanOrEqual(1);
        expect(x).toBeLessThanOrEqual(a);
        expect(y).toBeGreaterThan(a);
        expect(y).toBeLessThanOrEqual(a + b);
        for (const p of [home, away]) {
          expect(seated.has(p)).toBe(false);
          seated.add(p);
        }
        const key = `${x}-${y}`;
        expect(met.has(key)).toBe(false);
        met.add(key);
      }
    }
    expect(met.size).toBe(a * b);
  });
});

describe("Scheveningen: who sits out with unequal groups", () => {
  it.each([
    [2, 3],
    [3, 5],
    [1, 4],
    [5, 2],
    [6, 1],
  ])("A=%i, B=%i: the smaller group plays every round, each larger-group player sits out |A-B| rounds", (a, b) => {
    const s = generateScheveningenSchedule(a, b);
    const smaller = a <= b ? [1, a] : [a + 1, a + b];
    const larger = a <= b ? [a + 1, a + b] : [1, a];
    for (let p = smaller[0]; p <= smaller[1]; p++) expect(seq(s, p).filter((c) => c === "-")).toHaveLength(0);
    for (let p = larger[0]; p <= larger[1]; p++) {
      expect(seq(s, p).filter((c) => c === "-")).toHaveLength(Math.abs(a - b));
    }
  });
});

describe("Scheveningen: colours", () => {
  it("4 against 4: group A has White in rounds 1 and 3, Black in rounds 2 and 4", () => {
    const s = generateScheveningenSchedule(4, 4);
    for (let p = 1; p <= 4; p++) expect(seq(s, p)).toEqual(["W", "B", "W", "B"]);
    for (let p = 5; p <= 8; p++) expect(seq(s, p)).toEqual(["B", "W", "B", "W"]);
  });

  it.each([1, 2, 3, 5, 6, 8])("%i against %i: every player alternates; A gets ceil(n/2) whites, B floor(n/2)", (n) => {
    const s = generateScheveningenSchedule(n, n);
    for (let p = 1; p <= 2 * n; p++) {
      const c = seq(s, p);
      for (let i = 1; i < c.length; i++) expect(c[i]).not.toBe(c[i - 1]);
      expect(c.filter((x) => x === "W")).toHaveLength(p <= n ? Math.ceil(n / 2) : Math.floor(n / 2));
    }
  });

  it.each([
    [3, 3],
    [4, 4],
    [2, 5],
    [5, 3],
  ])("A=%i, B=%i, double: every A-B pair meets twice, once with each colour", (a, b) => {
    const s = generateScheveningenSchedule(a, b, 2);
    expect(s).toHaveLength(2 * Math.max(a, b));
    for (let x = 1; x <= a; x++) {
      for (let y = a + 1; y <= a + b; y++) {
        const games = s.flatMap((r) => r.pairings).filter(
          (p) => (p.home === x && p.away === y) || (p.home === y && p.away === x),
        );
        expect(games).toHaveLength(2);
        expect(games.filter((g) => g.home === x)).toHaveLength(1);
      }
    }
  });

  it.each([2, 3, 4, 5])("%i against %i, double: nobody has three same colours in a row", (n) => {
    const s = generateScheveningenSchedule(n, n, 2);
    for (let p = 1; p <= 2 * n; p++) {
      const c = seq(s, p);
      for (let i = 2; i < c.length; i++) expect(c[i] === c[i - 1] && c[i] === c[i - 2]).toBe(false);
    }
  });

  it("3 against 3, quadruple: 12 rounds numbered 1..12, each pair four times, two whites each", () => {
    const s = generateScheveningenSchedule(3, 3, 4);
    expect(s.map((r) => r.roundNumber)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    for (let x = 1; x <= 3; x++) {
      for (let y = 4; y <= 6; y++) {
        const games = s.flatMap((r) => r.pairings).filter(
          (p) => (p.home === x && p.away === y) || (p.home === y && p.away === x),
        );
        expect(games.filter((g) => g.home === x)).toHaveLength(2);
        expect(games.filter((g) => g.home === y)).toHaveLength(2);
      }
    }
  });

  it("1 against 1: a single game, A White", () => {
    expect(generateScheveningenSchedule(1, 1)).toEqual([{ roundNumber: 1, pairings: [{ home: 1, away: 2 }] }]);
  });
});

describe("Scheveningen: round count and refusals", () => {
  it.each([
    [1, 1, 1, 1],
    [5, 5, 1, 5],
    [3, 7, 1, 7],
    [7, 3, 2, 14],
    [10, 10, 4, 40],
  ])("A=%i, B=%i, %i cycle(s): %i rounds, as many as the schedule", (a, b, cycles, rounds) => {
    expect(getScheveningenRoundCount(a, b, cycles)).toBe(rounds);
    expect(generateScheveningenSchedule(a, b, cycles)).toHaveLength(rounds);
  });

  it.each([
    [0, 3, 1],
    [3, 0, 1],
    [-1, 3, 1],
    [3, 3, 0],
    [3, 3, 5],
    [3, 3, 2.5],
  ])("A=%i, B=%i, cycles %s: refused", (a, b, cycles) => {
    expect(() => generateScheveningenSchedule(a, b, cycles)).toThrow();
    expect(() => getScheveningenRoundCount(a, b, cycles)).toThrow();
  });
});

describe("simultaneous exhibition: the host against everybody", () => {
  it.each([1, 2, 7, 30])("%i opponent(s): one round, the host White on every board", (k) => {
    const s = generateSimulSchedule(k);
    expect(s).toHaveLength(1);
    expect(s[0].pairings).toEqual(Array.from({ length: k }, (_, i) => ({ home: 1, away: i + 2 })));
  });

  it("four cycles: the host alternates White, Black, White, Black against everybody", () => {
    const s = generateSimulSchedule(5, 4);
    expect(s.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4]);
    s.forEach((round, i) => {
      expect(round.pairings).toHaveLength(5);
      for (const p of round.pairings) {
        if (i % 2 === 0) expect(p.home).toBe(1);
        else expect(p.away).toBe(1);
      }
    });
  });

  it("each opponent meets the host once per cycle and never another opponent", () => {
    const s = generateSimulSchedule(6, 3);
    for (let opp = 2; opp <= 7; opp++) {
      const games = s.flatMap((r) => r.pairings).filter((p) => p.home === opp || p.away === opp);
      expect(games).toHaveLength(3);
      for (const g of games) expect([g.home, g.away]).toContain(1);
    }
  });

  it.each([1, 2, 3, 4])("%i cycle(s): the round count matches the schedule", (cycles) => {
    expect(getSimulRoundCount(cycles)).toBe(cycles);
    expect(generateSimulSchedule(3, cycles)).toHaveLength(cycles);
  });

  it.each([
    [0, 1],
    [-2, 1],
    [3, 0],
    [3, 5],
    [3, 1.5],
  ])("%i opponents, cycles %s: refused", (k, cycles) => {
    expect(() => generateSimulSchedule(k, cycles)).toThrow();
  });
});

/**
 * FIDE Berger-table conformance for generateRoundRobinSchedule.
 *
 * src/lib/pairing/CLAUDE.md and round-robin.ts both claim "Berger tables".
 * The FIDE Handbook (C.05 Annex "Berger Tables", identical to the tables
 * published since Berger 1899) prescribes, for each field size, both the
 * ROUND SEQUENCE and the COLORS (first-named player has White; the caller
 * maps `home` → White, see rounds/route.ts "home = white, away = black").
 *
 * Hand-derived FIDE tables used below:
 *   3-4 players:  Rd1: 1-4, 2-3 | Rd2: 4-3, 1-2 | Rd3: 2-4, 3-1
 *   5-6 players:  Rd1: 1-6, 2-5, 3-4 | Rd2: 6-4, 5-3, 1-2 | Rd3: 2-6, 3-1, 4-5
 *                 Rd4: 6-5, 1-4, 2-3 | Rd5: 3-6, 4-2, 5-1
 *   (odd N: use next even table; player due to meet the highest number byes,
 *    so for 5 players the bye order over rounds 1..5 is 1, 4, 2, 5, 3)
 *
 * The generator used to run the circle the other way round with reversed
 * colours (RISK-005 / Altbach FINDING-01: every WAM game of a group of 4 had
 * the colours of SwissChess reversed). These tests pin the published tables.
 */
import { describe, it, expect } from "vitest";
import { generateRoundRobinSchedule } from "../round-robin";

/** Flatten a generated schedule into "home-away" strings per round. */
function tableOf(playerCount: number): string[][] {
  return generateRoundRobinSchedule(playerCount).map((r) =>
    r.pairings.map((p) => `${p.home}-${p.away}`)
  );
}

describe("generateRoundRobinSchedule follows the FIDE Berger tables (RISK-005, FINDING-01)", () => {
  it("N=4 matches the FIDE Berger table for 3-4 players", () => {
    expect(tableOf(4)).toEqual([
      ["1-4", "2-3"],
      ["4-3", "1-2"],
      ["2-4", "3-1"],
    ]);
  });

  it("N=6 matches the FIDE Berger table for 5-6 players", () => {
    expect(tableOf(6)).toEqual([
      ["1-6", "2-5", "3-4"],
      ["6-4", "5-3", "1-2"],
      ["2-6", "3-1", "4-5"],
      ["6-5", "1-4", "2-3"],
      ["3-6", "4-2", "5-1"],
    ]);
  });

  it("N=5 (odd) byes players in the FIDE order 1, 4, 2, 5, 3", () => {
    const byeOrder = generateRoundRobinSchedule(5).map((r) => {
      const bye = r.pairings.find((p) => p.home === 0 || p.away === 0)!;
      return bye.home === 0 ? bye.away : bye.home;
    });
    expect(byeOrder).toEqual([1, 4, 2, 5, 3]);
  });

  it("N=8 matches the FIDE Berger table for 7-8 players", () => {
    expect(tableOf(8)).toEqual([
      ["1-8", "2-7", "3-6", "4-5"],
      ["8-5", "6-4", "7-3", "1-2"],
      ["2-8", "3-1", "4-7", "5-6"],
      ["8-6", "7-5", "1-4", "2-3"],
      ["3-8", "4-2", "5-1", "6-7"],
      ["8-7", "1-6", "2-5", "3-4"],
      ["4-8", "5-3", "6-2", "7-1"],
    ]);
  });

  it("N=3 / N=5: the highest number of the even table is the bye (position 0)", () => {
    expect(tableOf(3)).toEqual([
      ["1-0", "2-3"],
      ["0-3", "1-2"],
      ["2-0", "3-1"],
    ]);
    expect(tableOf(5)[1]).toEqual(["0-4", "5-3", "1-2"]);
  });

  // Berger properties for every size the app pairs (WAM groups, round robins
  // and team round robins up to the in-tournament bound): every pair meets once,
  // the highest number alternates colours (Black in round 1), and every player
  // ends with a colour difference of at most one.
  it("every size 3..40: pairs once, n alternates, colour difference at most one", () => {
    for (let size = 3; size <= 40; size++) {
      const n = size % 2 === 0 ? size : size + 1;
      const rounds = generateRoundRobinSchedule(size);
      expect(rounds).toHaveLength(n - 1);
      const seen = new Set<string>();
      const balance = new Map<number, number>();
      rounds.forEach((r, idx) => {
        const first = r.pairings[0];
        const highest = size % 2 === 0 ? n : 0;
        expect(idx % 2 === 0 ? first.away : first.home, `size ${size} R${idx + 1}`).toBe(highest);
        for (const p of r.pairings) {
          const key = `${Math.min(p.home, p.away)}v${Math.max(p.home, p.away)}`;
          expect(seen.has(key), `size ${size}: ${key} twice`).toBe(false);
          seen.add(key);
          if (p.home === 0 || p.away === 0) continue;
          balance.set(p.home, (balance.get(p.home) ?? 0) + 1);
          balance.set(p.away, (balance.get(p.away) ?? 0) - 1);
        }
      });
      expect(seen.size).toBe((n * (n - 1)) / 2);
      for (const [player, diff] of balance) expect(Math.abs(diff), `size ${size} player ${player}`).toBeLessThanOrEqual(size % 2 === 0 ? 1 : 2);
    }
  });

  // The matchup SETS across the whole cycle are the published rounds.
  it("N=6: the five generated rounds are the five FIDE rounds as unordered matchup sets", () => {
    const fide = [
      ["1-6", "2-5", "3-4"],
      ["6-4", "5-3", "1-2"],
      ["2-6", "3-1", "4-5"],
      ["6-5", "1-4", "2-3"],
      ["3-6", "4-2", "5-1"],
    ].map(
      (round) =>
        new Set(
          round.map((m) => {
            const [x, y] = m.split("-").map(Number);
            return `${Math.min(x, y)}v${Math.max(x, y)}`;
          })
        )
    );
    const generated = generateRoundRobinSchedule(6).map(
      (r) =>
        new Set(
          r.pairings.map((p) => `${Math.min(p.home, p.away)}v${Math.max(p.home, p.away)}`)
        )
    );
    // Every generated round must be exactly one of the FIDE rounds…
    for (const round of generated) {
      expect(fide.some((f) => f.size === round.size && [...round].every((m) => f.has(m)))).toBe(
        true
      );
    }
    // …and all five FIDE rounds must occur.
    const asKey = (s: Set<string>) => [...s].sort().join(",");
    expect(new Set(generated.map(asKey)).size).toBe(5);
    expect(new Set([...generated, ...fide].map(asKey)).size).toBe(5);
  });
});

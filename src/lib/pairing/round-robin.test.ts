import { describe, it, expect } from "vitest";
import {
  generateRoundRobinSchedule,
  hasScheduleOptions,
  scheduleOptionsOf,
  getRoundRobinRoundCount,
  getScheveningenRoundCount,
  generateScheveningenSchedule,
  getSimulRoundCount,
  generateSimulSchedule,
} from "./round-robin";

describe("generateRoundRobinSchedule", () => {
  it("generates correct number of rounds for even player count", () => {
    const rounds = generateRoundRobinSchedule(4);
    expect(rounds).toHaveLength(3); // n-1 = 3
  });

  it("generates correct number of rounds for odd player count", () => {
    const rounds = generateRoundRobinSchedule(5);
    expect(rounds).toHaveLength(5); // n rounds (bye player added -> 6 players -> 5 rounds)
  });

  it("each round has correct number of pairings for even count", () => {
    const rounds = generateRoundRobinSchedule(6);
    for (const round of rounds) {
      expect(round.pairings).toHaveLength(3); // n/2 = 3
    }
  });

  it("each round has correct number of pairings for odd count (includes bye)", () => {
    const rounds = generateRoundRobinSchedule(5);
    for (const round of rounds) {
      expect(round.pairings).toHaveLength(3); // (n+1)/2 = 3
    }
  });

  it("every pair of players meets exactly once", () => {
    const n = 6;
    const rounds = generateRoundRobinSchedule(n);
    const seen = new Set<string>();

    for (const round of rounds) {
      for (const p of round.pairings) {
        const key = [Math.min(p.home, p.away), Math.max(p.home, p.away)].join("-");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }

    // Total pairings should be n*(n-1)/2
    expect(seen.size).toBe((n * (n - 1)) / 2);
  });

  it("each player appears exactly once per round (even count)", () => {
    const n = 8;
    const rounds = generateRoundRobinSchedule(n);

    for (const round of rounds) {
      const players = new Set<number>();
      for (const p of round.pairings) {
        players.add(p.home);
        players.add(p.away);
      }
      expect(players.size).toBe(n);
    }
  });

  it("odd count: exactly one bye per round", () => {
    const n = 7;
    const rounds = generateRoundRobinSchedule(n);

    for (const round of rounds) {
      const byes = round.pairings.filter((p) => p.home === 0 || p.away === 0);
      expect(byes).toHaveLength(1);
    }
  });

  it("odd count: each player gets exactly one bye across the tournament", () => {
    const n = 5;
    const rounds = generateRoundRobinSchedule(n);
    const byeCounts = new Map<number, number>();

    for (const round of rounds) {
      for (const p of round.pairings) {
        if (p.home === 0) {
          byeCounts.set(p.away, (byeCounts.get(p.away) ?? 0) + 1);
        }
        if (p.away === 0) {
          byeCounts.set(p.home, (byeCounts.get(p.home) ?? 0) + 1);
        }
      }
    }

    for (let i = 1; i <= n; i++) {
      expect(byeCounts.get(i)).toBe(1);
    }
  });

  it("round numbers are sequential starting from 1", () => {
    const rounds = generateRoundRobinSchedule(4);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });

  it("positions are 1-based (no position 0 for even count)", () => {
    const rounds = generateRoundRobinSchedule(4);
    for (const round of rounds) {
      for (const p of round.pairings) {
        expect(p.home).toBeGreaterThanOrEqual(1);
        expect(p.away).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("rejects fewer than 3 players", () => {
    expect(() => generateRoundRobinSchedule(2)).toThrow();
    expect(() => generateRoundRobinSchedule(1)).toThrow();
    expect(() => generateRoundRobinSchedule(0)).toThrow();
  });

  it("handles 3 players (minimum valid)", () => {
    const rounds = generateRoundRobinSchedule(3);
    expect(rounds).toHaveLength(3); // odd: 3 rounds
  });
});

describe("getRoundRobinRoundCount with cycles", () => {
  it("returns single-cycle count when cycles is 1", () => {
    expect(getRoundRobinRoundCount(6)).toBe(5);
    expect(getRoundRobinRoundCount(6, 1)).toBe(5);
  });

  it("returns double count for 2 cycles", () => {
    expect(getRoundRobinRoundCount(6, 2)).toBe(10);
    expect(getRoundRobinRoundCount(5, 2)).toBe(10);
  });

  it("returns triple count for 3 cycles", () => {
    expect(getRoundRobinRoundCount(4, 3)).toBe(9);
  });

  it("rejects invalid cycles values", () => {
    expect(() => getRoundRobinRoundCount(4, 0)).toThrow();
    expect(() => getRoundRobinRoundCount(4, -1)).toThrow();
    expect(() => getRoundRobinRoundCount(4, 1.5)).toThrow();
  });

  it("returns quadruple count for 4 cycles", () => {
    expect(getRoundRobinRoundCount(4, 4)).toBe(12);
  });
});

describe("generateRoundRobinSchedule with cycles", () => {
  it("default cycles=1 produces same output as before", () => {
    const single = generateRoundRobinSchedule(6);
    const explicit = generateRoundRobinSchedule(6, 1);
    expect(explicit).toEqual(single);
  });

  it("double RR generates 2x rounds", () => {
    const rounds = generateRoundRobinSchedule(6, 2);
    expect(rounds).toHaveLength(10); // 2 * 5
  });

  it("triple RR generates 3x rounds", () => {
    const rounds = generateRoundRobinSchedule(4, 3);
    expect(rounds).toHaveLength(9); // 3 * 3
  });

  it("round numbers are continuous across cycles", () => {
    const rounds = generateRoundRobinSchedule(4, 2);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("every pair meets exactly N times in N-cycle RR", () => {
    const n = 6;
    const cycles = 2;
    const rounds = generateRoundRobinSchedule(n, cycles);
    const counts = new Map<string, number>();

    for (const round of rounds) {
      for (const p of round.pairings) {
        const key = [Math.min(p.home, p.away), Math.max(p.home, p.away)].join("-");
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }

    // Each pair should meet exactly `cycles` times
    for (const [, count] of counts) {
      expect(count).toBe(cycles);
    }
    // Total unique pairs: n*(n-1)/2
    expect(counts.size).toBe((n * (n - 1)) / 2);
  });

  it("colors are mirrored in even cycles", () => {
    const n = 6;
    const rounds = generateRoundRobinSchedule(n, 2);
    // Cycle 2 mirrors the Berger rounds in their original order (cycle 1
    // plays its last two rounds reversed, FIDE C.05 recommendation).
    const base = generateRoundRobinSchedule(n, 1);
    const singleCycleLen = 5; // n - 1

    for (let i = 0; i < singleCycleLen; i++) {
      const cycle1Round = base[i];
      const cycle2Round = rounds[i + singleCycleLen];

      for (let j = 0; j < cycle1Round.pairings.length; j++) {
        const p1 = cycle1Round.pairings[j];
        const p2 = cycle2Round.pairings[j];
        // In cycle 2, home and away should be swapped
        expect(p2.home).toBe(p1.away);
        expect(p2.away).toBe(p1.home);
      }
    }
  });

  it("ten cycles: every pair ten times, colours swapped with each cycle", () => {
    const rounds = generateRoundRobinSchedule(4, 10);
    expect(rounds).toHaveLength(30);
    const games = rounds.flatMap((r) => r.pairings).filter((p) => [p.home, p.away].sort().join() === "1,2");
    expect(games).toHaveLength(10);
    games.forEach((g, i) => expect(g.home).toBe(i % 2 === 0 ? games[0].home : games[0].away));
  });

  it("rejects invalid cycles values", () => {
    expect(() => generateRoundRobinSchedule(4, 0)).toThrow();
    expect(() => generateRoundRobinSchedule(4, -1)).toThrow();
    expect(() => generateRoundRobinSchedule(4, 1.5)).toThrow();
  });

  it("colors are original in odd cycles (cycle 3)", () => {
    const n = 4;
    const rounds = generateRoundRobinSchedule(n, 3);
    const singleCycleLen = 3; // n - 1

    // 4 players: every odd cycle plays the Berger order with its last two
    // rounds reversed (decision D8), so cycle 3 repeats cycle 1 round by round.
    for (let i = 0; i < singleCycleLen; i++) {
      const cycle1Round = rounds[i];
      const cycle3Round = rounds[i + 2 * singleCycleLen];

      for (let j = 0; j < cycle1Round.pairings.length; j++) {
        const p1 = cycle1Round.pairings[j];
        const p3 = cycle3Round.pairings[j];
        // Cycle 3 (odd) should match cycle 1 colors
        expect(p3.home).toBe(p1.home);
        expect(p3.away).toBe(p1.away);
      }
    }
  });

  it("each player appears exactly once per round in multi-cycle", () => {
    const n = 6;
    const rounds = generateRoundRobinSchedule(n, 2);

    for (const round of rounds) {
      const players = new Set<number>();
      for (const p of round.pairings) {
        players.add(p.home);
        players.add(p.away);
      }
      expect(players.size).toBe(n);
    }
  });

  it("bye handling preserved in multi-cycle odd player count", () => {
    const n = 5;
    const rounds = generateRoundRobinSchedule(n, 2);
    expect(rounds).toHaveLength(10); // 2 * 5

    for (const round of rounds) {
      const byes = round.pairings.filter((p) => p.home === 0 || p.away === 0);
      expect(byes).toHaveLength(1);
    }

    // Each player gets exactly 2 byes (one per cycle)
    const byeCounts = new Map<number, number>();
    for (const round of rounds) {
      for (const p of round.pairings) {
        if (p.home === 0) byeCounts.set(p.away, (byeCounts.get(p.away) ?? 0) + 1);
        if (p.away === 0) byeCounts.set(p.home, (byeCounts.get(p.home) ?? 0) + 1);
      }
    }
    for (let i = 1; i <= n; i++) {
      expect(byeCounts.get(i)).toBe(2);
    }
  });
});

describe("getScheveningenRoundCount", () => {
  it("returns n for equal groups of size n", () => {
    expect(getScheveningenRoundCount(4, 4)).toBe(4);
    expect(getScheveningenRoundCount(3, 3)).toBe(3);
  });

  it("returns max(a, b) for unequal groups", () => {
    expect(getScheveningenRoundCount(3, 5)).toBe(5);
    expect(getScheveningenRoundCount(2, 4)).toBe(4);
  });

  it("multiplies by cycles", () => {
    expect(getScheveningenRoundCount(4, 4, 2)).toBe(8);
    expect(getScheveningenRoundCount(3, 5, 3)).toBe(15);
  });

  it("rejects invalid inputs", () => {
    expect(() => getScheveningenRoundCount(0, 3)).toThrow();
    expect(() => getScheveningenRoundCount(3, 0)).toThrow();
    expect(() => getScheveningenRoundCount(3, 3, 1.5)).toThrow();
    expect(() => getScheveningenRoundCount(3, 3, 0)).toThrow();
  });
});

describe("generateScheveningenSchedule", () => {
  it("generates correct number of rounds for equal groups", () => {
    const rounds = generateScheveningenSchedule(3, 3);
    expect(rounds).toHaveLength(3);
  });

  it("generates correct number of rounds for unequal groups", () => {
    const rounds = generateScheveningenSchedule(2, 4);
    expect(rounds).toHaveLength(4);
  });

  it("equal groups: each round has n pairings", () => {
    const rounds = generateScheveningenSchedule(4, 4);
    for (const round of rounds) {
      expect(round.pairings).toHaveLength(4);
    }
  });

  it("unequal groups: each round has min(a,b) pairings", () => {
    const rounds = generateScheveningenSchedule(2, 4);
    for (const round of rounds) {
      expect(round.pairings).toHaveLength(2);
    }
  });

  it("no intra-group pairings (positions 1..a vs a+1..a+b only)", () => {
    const a = 3, b = 3;
    const rounds = generateScheveningenSchedule(a, b);
    for (const round of rounds) {
      for (const p of round.pairings) {
        const homeIsA = p.home >= 1 && p.home <= a;
        const homeIsB = p.home >= a + 1 && p.home <= a + b;
        const awayIsA = p.away >= 1 && p.away <= a;
        const awayIsB = p.away >= a + 1 && p.away <= a + b;
        expect((homeIsA && awayIsB) || (homeIsB && awayIsA)).toBe(true);
      }
    }
  });

  it("every A-B pair meets exactly once", () => {
    const a = 4, b = 4;
    const rounds = generateScheveningenSchedule(a, b);
    const seen = new Set<string>();

    for (const round of rounds) {
      for (const p of round.pairings) {
        const key = [Math.min(p.home, p.away), Math.max(p.home, p.away)].join("-");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    expect(seen.size).toBe(a * b);
  });

  it("round numbers are sequential starting from 1", () => {
    const rounds = generateScheveningenSchedule(3, 3);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
  });

  it("group A larger than B: every A-B pair meets exactly once", () => {
    const a = 5, b = 3;
    const rounds = generateScheveningenSchedule(a, b);
    expect(rounds).toHaveLength(a);

    const seen = new Set<string>();
    for (const round of rounds) {
      expect(round.pairings).toHaveLength(b);
      for (const p of round.pairings) {
        const key = [Math.min(p.home, p.away), Math.max(p.home, p.away)].join("-");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    expect(seen.size).toBe(a * b);
  });

  it("group A larger than B: every player plays the other group's size in games", () => {
    const a = 5, b = 3;
    const rounds = generateScheveningenSchedule(a, b);

    const gamesPerPlayer = new Map<number, number>();
    for (const round of rounds) {
      for (const p of round.pairings) {
        for (const pos of [p.home, p.away]) {
          gamesPerPlayer.set(pos, (gamesPerPlayer.get(pos) ?? 0) + 1);
        }
      }
    }
    for (let aPos = 1; aPos <= a; aPos++) {
      expect(gamesPerPlayer.get(aPos) ?? 0).toBe(b);
    }
    for (let bPos = a + 1; bPos <= a + b; bPos++) {
      expect(gamesPerPlayer.get(bPos) ?? 0).toBe(a);
    }
  });

  it("group A larger than B: color alternation preserved (A home in odd rounds)", () => {
    const a = 4, b = 2;
    const rounds = generateScheveningenSchedule(a, b);
    for (const p of rounds[0].pairings) {
      expect(p.home).toBeLessThanOrEqual(a);
      expect(p.away).toBeGreaterThan(a);
    }
    for (const p of rounds[1].pairings) {
      expect(p.home).toBeGreaterThan(a);
      expect(p.away).toBeLessThanOrEqual(a);
    }
  });

  it("group B larger than A: every A-B pair meets exactly once (regression guard)", () => {
    const a = 3, b = 5;
    const rounds = generateScheveningenSchedule(a, b);
    expect(rounds).toHaveLength(b);

    const seen = new Set<string>();
    for (const round of rounds) {
      expect(round.pairings).toHaveLength(a);
      for (const p of round.pairings) {
        const key = [Math.min(p.home, p.away), Math.max(p.home, p.away)].join("-");
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    expect(seen.size).toBe(a * b);
  });

  it("color alternation: A players get White in odd rounds", () => {
    const a = 3, b = 3;
    const rounds = generateScheveningenSchedule(a, b);
    // Round 1 (odd): home should be group A positions (1..a)
    for (const p of rounds[0].pairings) {
      expect(p.home).toBeGreaterThanOrEqual(1);
      expect(p.home).toBeLessThanOrEqual(a);
    }
    // Round 2 (even): home should be group B positions (a+1..a+b)
    for (const p of rounds[1].pairings) {
      expect(p.home).toBeGreaterThanOrEqual(a + 1);
      expect(p.home).toBeLessThanOrEqual(a + b);
    }
  });

  it("multi-cycle doubles the rounds with color mirroring", () => {
    const a = 3, b = 3;
    const rounds = generateScheveningenSchedule(a, b, 2);
    expect(rounds).toHaveLength(6);

    // Cycle 2 should have mirrored colors vs cycle 1
    for (let i = 0; i < 3; i++) {
      const c1 = rounds[i];
      const c2 = rounds[i + 3];
      for (let j = 0; j < c1.pairings.length; j++) {
        expect(c2.pairings[j].home).toBe(c1.pairings[j].away);
        expect(c2.pairings[j].away).toBe(c1.pairings[j].home);
      }
    }
  });

  it("rejects invalid inputs", () => {
    expect(() => generateScheveningenSchedule(0, 3)).toThrow();
    expect(() => generateScheveningenSchedule(3, 0)).toThrow();
    expect(() => generateScheveningenSchedule(3, 3, 1.5)).toThrow();
  });
});

describe("getSimulRoundCount", () => {
  it("returns 1 for single cycle", () => {
    expect(getSimulRoundCount()).toBe(1);
    expect(getSimulRoundCount(1)).toBe(1);
  });

  it("multiplies by cycles", () => {
    expect(getSimulRoundCount(2)).toBe(2);
    expect(getSimulRoundCount(4)).toBe(4);
  });

  it("rejects invalid cycles", () => {
    expect(() => getSimulRoundCount(0)).toThrow();
    expect(() => getSimulRoundCount(1.5)).toThrow();
  });
});

describe("generateSimulSchedule", () => {
  it("generates 1 round for single cycle", () => {
    const rounds = generateSimulSchedule(5);
    expect(rounds).toHaveLength(1);
  });

  it("each round has opponentCount pairings", () => {
    const rounds = generateSimulSchedule(7);
    expect(rounds[0].pairings).toHaveLength(7);
  });

  it("host (position 1) is home in every pairing of round 1", () => {
    const rounds = generateSimulSchedule(5);
    for (const p of rounds[0].pairings) {
      expect(p.home).toBe(1);
    }
  });

  it("opponents are positions 2..N+1", () => {
    const n = 4;
    const rounds = generateSimulSchedule(n);
    const awayPositions = rounds[0].pairings.map((p) => p.away).sort((a, b) => a - b);
    expect(awayPositions).toEqual([2, 3, 4, 5]);
  });

  it("multi-cycle: cycle 2 mirrors colors (host is away)", () => {
    const rounds = generateSimulSchedule(3, 2);
    expect(rounds).toHaveLength(2);

    // Cycle 1: host is home
    for (const p of rounds[0].pairings) {
      expect(p.home).toBe(1);
    }
    // Cycle 2: host is away (mirrored)
    for (const p of rounds[1].pairings) {
      expect(p.away).toBe(1);
    }
  });

  it("rejects invalid inputs", () => {
    expect(() => generateSimulSchedule(0)).toThrow();
    expect(() => generateSimulSchedule(3, 1.5)).toThrow();
  });
});

// Team leagues, Phase 3 (findings P3): the schedule options of a division.
describe("generateRoundRobinSchedule with league schedule options", () => {
  const pairs = (rounds: ReturnType<typeof generateRoundRobinSchedule>) =>
    rounds.map((r) => r.pairings.map((p) => `${p.home}-${p.away}`).join(" "));

  it("all options off = FIDE C.05 exactly", () => {
    for (const n of [4, 5, 8]) {
      for (const cycles of [1, 2]) {
        expect(
          generateRoundRobinSchedule(n, cycles, { swapHomeAway: false, lastRounds: "standard", returnLeg: "fide" }),
        ).toEqual(generateRoundRobinSchedule(n, cycles));
      }
    }
    expect(hasScheduleOptions({})).toBe(false);
    expect(hasScheduleOptions(scheduleOptionsOf({ scheduleSwapHomeAway: false, scheduleLastRounds: "x", scheduleReturnLeg: null }))).toBe(false);
  });

  it("swapHomeAway turns every match", () => {
    const base = generateRoundRobinSchedule(6);
    const swapped = generateRoundRobinSchedule(6, 1, { swapHomeAway: true });
    swapped.forEach((r, i) => r.pairings.forEach((p, k) => expect(p).toEqual({ home: base[i].pairings[k].away, away: base[i].pairings[k].home })));
  });

  it("lastRounds swapped plays the last two rounds in reverse order", () => {
    const base = pairs(generateRoundRobinSchedule(6));
    const swapped = pairs(generateRoundRobinSchedule(6, 1, { lastRounds: "swapped" }));
    expect(swapped).toEqual([...base.slice(0, -2), base[4], base[3]]);
  });

  it("a mirrored return leg is the first leg backwards, home and away reversed", () => {
    const rounds = generateRoundRobinSchedule(6, 2, { returnLeg: "mirrored" });
    expect(rounds).toHaveLength(10);
    const first = rounds.slice(0, 5);
    const second = rounds.slice(5);
    second.forEach((r, i) => {
      const mirror = first[4 - i];
      expect(r.pairings.map((p) => `${p.away}-${p.home}`).sort()).toEqual(mirror.pairings.map((p) => `${p.home}-${p.away}`).sort());
    });
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(() => generateRoundRobinSchedule(6, 1, { returnLeg: "mirrored" })).toThrow();
  });

  it("every team meets every other team once per cycle under every option", () => {
    for (const lastRounds of ["standard", "swapped", "central"] as const) {
      for (const n of [5, 6, 9, 10]) {
        const rounds = generateRoundRobinSchedule(n, 1, { lastRounds, swapHomeAway: true });
        const met = new Set<string>();
        for (const r of rounds) for (const p of r.pairings) if (p.home && p.away) met.add([p.home, p.away].sort().join("-"));
        expect(met.size).toBe((n * (n - 1)) / 2);
      }
    }
  });
});

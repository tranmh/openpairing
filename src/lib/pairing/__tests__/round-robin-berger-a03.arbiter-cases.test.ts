/**
 * Round robin from the arbiter's chair: the Berger tables of FIDE Handbook
 * C.05 (Annex 1) for every field size an arbiter meets, odd fields with the
 * bye, double / triple / quadruple round robins with colour reversal.
 *
 * Expected values come from the published tables and their structure, not
 * from the generator:
 * - the table for N players (N even; an odd field adds the bye as N) has
 *   N - 1 rounds; round 1 is 1-N, 2-(N-1), …, N/2-(N/2+1);
 * - player N meets (r + 1) / 2 with Black in odd rounds and N/2 + r/2 with
 *   White in even rounds (so for an odd field the byes run 1, N/2+1, 2, …);
 * - round 2 always ends with 1-2, the last round always starts with N/2-N
 *   and ends with (N-1)-1;
 * - players 1..N/2 get N/2 whites, N/2+1..N get N/2 - 1;
 * - "In a double round robin it is recommended to reverse the order of the
 *   last two rounds of the first cycle" (avoids three same colours in a row).
 */
import { describe, expect, it } from "vitest";
import {
  generateRoundRobinSchedule,
  getRoundRobinRoundCount,
  type RoundRobinRound,
} from "@/lib/pairing/round-robin";

type Colour = "W" | "B" | "-";

/** The colour sequence of player `pos` (1-based), "-" for the bye. */
function colours(schedule: RoundRobinRound[], pos: number): Colour[] {
  return schedule.map((round) => {
    const game = round.pairings.find((p) => p.home === pos || p.away === pos);
    if (!game) throw new Error(`player ${pos} missing in round ${round.roundNumber}`);
    if (game.home === 0 || game.away === 0) return "-";
    return game.home === pos ? "W" : "B";
  });
}

function longestRun(seq: Colour[]): number {
  const played = seq.filter((c) => c !== "-");
  let best = played.length > 0 ? 1 : 0;
  let run = 1;
  for (let i = 1; i < played.length; i++) {
    run = played[i] === played[i - 1] ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

const fmt = (round: RoundRobinRound) => round.pairings.map((p) => `${p.home}-${p.away}`);

const SIZES = Array.from({ length: 28 }, (_, i) => i + 3); // 3..30
const EVEN_SIZES = SIZES.filter((n) => n % 2 === 0);
const ODD_SIZES = SIZES.filter((n) => n % 2 === 1);
const tableSize = (n: number) => (n % 2 === 0 ? n : n + 1);

describe("Berger tables: the published FIDE tables, board by board", () => {
  it("9-10 players: all nine rounds", () => {
    expect(generateRoundRobinSchedule(10).map(fmt)).toEqual([
      ["1-10", "2-9", "3-8", "4-7", "5-6"],
      ["10-6", "7-5", "8-4", "9-3", "1-2"],
      ["2-10", "3-1", "4-9", "5-8", "6-7"],
      ["10-7", "8-6", "9-5", "1-4", "2-3"],
      ["3-10", "4-2", "5-1", "6-9", "7-8"],
      ["10-8", "9-7", "1-6", "2-5", "3-4"],
      ["4-10", "5-3", "6-2", "7-1", "8-9"],
      ["10-9", "1-8", "2-7", "3-6", "4-5"],
      ["5-10", "6-4", "7-3", "8-2", "9-1"],
    ]);
  });

  it("11-12 players: rounds 1 to 3", () => {
    const s = generateRoundRobinSchedule(12).map(fmt);
    expect(s[0]).toEqual(["1-12", "2-11", "3-10", "4-9", "5-8", "6-7"]);
    expect(s[1]).toEqual(["12-7", "8-6", "9-5", "10-4", "11-3", "1-2"]);
    expect(s[2]).toEqual(["2-12", "3-1", "4-11", "5-10", "6-9", "7-8"]);
  });

  it("13-14 players: rounds 1 to 3 and the last round", () => {
    const s = generateRoundRobinSchedule(14).map(fmt);
    expect(s).toHaveLength(13);
    expect(s[0]).toEqual(["1-14", "2-13", "3-12", "4-11", "5-10", "6-9", "7-8"]);
    expect(s[1]).toEqual(["14-8", "9-7", "10-6", "11-5", "12-4", "13-3", "1-2"]);
    expect(s[2]).toEqual(["2-14", "3-1", "4-13", "5-12", "6-11", "7-10", "8-9"]);
    expect(s[12]).toEqual(["7-14", "8-6", "9-5", "10-4", "11-3", "12-2", "13-1"]);
  });

  it("9 players: the 10-table with player 10 as the bye (position 0)", () => {
    const s = generateRoundRobinSchedule(9).map(fmt);
    expect(s[0]).toEqual(["1-0", "2-9", "3-8", "4-7", "5-6"]);
    expect(s[1]).toEqual(["0-6", "7-5", "8-4", "9-3", "1-2"]);
    expect(s[8]).toEqual(["5-0", "6-4", "7-3", "8-2", "9-1"]);
  });

  it("3 players: the 4-table, one game and one bye per round", () => {
    expect(generateRoundRobinSchedule(3).map(fmt)).toEqual([
      ["1-0", "2-3"],
      ["0-3", "1-2"],
      ["2-0", "3-1"],
    ]);
  });
});

describe("Berger tables: structural rules of the FIDE tables, sizes 3..30", () => {
  it.each(SIZES)("%i players: round 1 is 1-N, 2-(N-1), … down the field", (n) => {
    const N = tableSize(n);
    const bye = (p: number) => (p === N && n !== N ? 0 : p);
    const expected = Array.from({ length: N / 2 }, (_, k) => `${k + 1}-${bye(N - k)}`);
    expect(fmt(generateRoundRobinSchedule(n)[0])).toEqual(expected);
  });

  it.each(SIZES)("%i players: player N alternates — Black vs (r+1)/2 in odd rounds, White vs N/2 + r/2 in even rounds", (n) => {
    const N = tableSize(n);
    const top = n === N ? N : 0;
    const s = generateRoundRobinSchedule(n);
    s.forEach((round, i) => {
      const r = i + 1;
      const board1 = round.pairings[0];
      if (r % 2 === 1) expect(board1).toEqual({ home: (r + 1) / 2, away: top });
      else expect(board1).toEqual({ home: top, away: N / 2 + r / 2 });
    });
  });

  it.each(SIZES)("%i players: round 2 ends with 1-2, the last round starts with N/2-N and ends with (N-1)-1", (n) => {
    const N = tableSize(n);
    const s = generateRoundRobinSchedule(n);
    const r2 = s[1].pairings;
    expect(r2[r2.length - 1]).toEqual({ home: 1, away: 2 });
    const last = s[s.length - 1].pairings;
    expect(last[0]).toEqual({ home: N / 2, away: n === N ? N : 0 });
    expect(last[last.length - 1]).toEqual({ home: N - 1, away: 1 });
  });

  it.each(SIZES)("%i players: everybody meets everybody exactly once, nobody twice in a round", (n) => {
    const s = generateRoundRobinSchedule(n);
    expect(s).toHaveLength(tableSize(n) - 1);
    const seen = new Map<string, number>();
    for (const round of s) {
      const inRound = new Set<number>();
      for (const { home, away } of round.pairings) {
        for (const p of [home, away]) {
          if (p === 0) continue;
          expect(inRound.has(p)).toBe(false);
          inRound.add(p);
        }
        if (home === 0 || away === 0) continue;
        expect(home).not.toBe(away);
        const key = `${Math.min(home, away)}-${Math.max(home, away)}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      expect(inRound.size).toBe(n); // every real player seated, the one with the bye included
    }
    expect(seen.size).toBe((n * (n - 1)) / 2);
    expect([...seen.values()].every((c) => c === 1)).toBe(true);
  });

  it.each(EVEN_SIZES)("%i players: 1..N/2 get N/2 whites, N/2+1..N get N/2 - 1", (n) => {
    const s = generateRoundRobinSchedule(n);
    for (let p = 1; p <= n; p++) {
      const whites = colours(s, p).filter((c) => c === "W").length;
      expect(whites).toBe(p <= n / 2 ? n / 2 : n / 2 - 1);
    }
  });

  it.each(ODD_SIZES)("%i players: every player gets exactly (n-1)/2 whites and (n-1)/2 blacks", (n) => {
    const s = generateRoundRobinSchedule(n);
    for (let p = 1; p <= n; p++) {
      const seq = colours(s, p);
      expect(seq.filter((c) => c === "W").length).toBe((n - 1) / 2);
      expect(seq.filter((c) => c === "B").length).toBe((n - 1) / 2);
    }
  });

  it.each(ODD_SIZES)("%i players: one bye per round, each player exactly once, in the order 1, N/2+1, 2, N/2+2, …", (n) => {
    const N = n + 1;
    const s = generateRoundRobinSchedule(n);
    const byes = s.map((round) => {
      const b = round.pairings.filter((p) => p.home === 0 || p.away === 0);
      expect(b).toHaveLength(1);
      return b[0].home === 0 ? b[0].away : b[0].home;
    });
    const expected = s.map((_, i) => (i % 2 === 0 ? (i + 2) / 2 : N / 2 + (i + 1) / 2));
    expect(byes).toEqual(expected);
    expect(new Set(byes).size).toBe(n);
  });

  it.each(ODD_SIZES)("%i players: colours strictly alternate over the games played (the bye skipped)", (n) => {
    const s = generateRoundRobinSchedule(n);
    for (let p = 1; p <= n; p++) expect(longestRun(colours(s, p))).toBe(1);
  });

  it.each(EVEN_SIZES)("%i players: players N/2 and N alternate, nobody repeats a colour more than once", (n) => {
    // Published 5-6 table: 3 = W B W B W and 6 = B W B W B; 1 = W W B W B.
    const s = generateRoundRobinSchedule(n);
    expect(longestRun(colours(s, n))).toBe(1);
    expect(longestRun(colours(s, n / 2))).toBe(1);
    for (let p = 1; p < n; p++) {
      const seq = colours(s, p);
      let repeats = 0;
      for (let i = 1; i < seq.length; i++) if (seq[i] === seq[i - 1]) repeats++;
      expect(repeats).toBeLessThanOrEqual(1);
    }
  });

  it.each(SIZES)("%i players: N/2 boards per round, home = White never the bye on a game board", (n) => {
    const s = generateRoundRobinSchedule(n);
    for (const round of s) {
      expect(round.pairings).toHaveLength(tableSize(n) / 2);
      // Only board 1 (the N board) carries the bye.
      round.pairings.slice(1).forEach((p) => {
        expect(p.home).toBeGreaterThan(0);
        expect(p.away).toBeGreaterThan(0);
      });
    }
  });
});

describe("double / multi round robin: colour reversal and the FIDE order of the last two rounds", () => {
  it("6 players, double: cycle 1 plays the last two Berger rounds in reverse order", () => {
    const single = generateRoundRobinSchedule(6).map(fmt);
    const double = generateRoundRobinSchedule(6, 2).map(fmt);
    expect(double.slice(0, 3)).toEqual(single.slice(0, 3));
    expect(double[3]).toEqual(single[4]);
    expect(double[4]).toEqual(single[3]);
  });

  it("6 players, double: cycle 2 is the original Berger order with colours reversed", () => {
    const single = generateRoundRobinSchedule(6);
    const double = generateRoundRobinSchedule(6, 2);
    single.forEach((round, i) => {
      expect(double[5 + i].pairings).toEqual(round.pairings.map((p) => ({ home: p.away, away: p.home })));
    });
  });

  it("4 players, double: the published table 1-4 2-3 | 4-3 1-2 | 2-4 3-1, last two swapped, then mirrored", () => {
    expect(generateRoundRobinSchedule(4, 2).map(fmt)).toEqual([
      ["1-4", "2-3"],
      ["2-4", "3-1"],
      ["4-3", "1-2"],
      ["4-1", "3-2"],
      ["3-4", "2-1"],
      ["4-2", "1-3"],
    ]);
  });

  it.each(SIZES)("%i players, double: nobody has the same colour three games in a row (FIDE C.05 reason for the swap)", (n) => {
    const s = generateRoundRobinSchedule(n, 2);
    for (let p = 1; p <= n; p++) expect(longestRun(colours(s, p))).toBeLessThanOrEqual(2);
  });

  it.each(SIZES)("%i players, double: every pair meets twice, once with each colour", (n) => {
    const s = generateRoundRobinSchedule(n, 2);
    const whites = new Map<string, number>();
    for (const round of s) {
      for (const { home, away } of round.pairings) {
        if (home === 0 || away === 0) continue;
        whites.set(`${home}>${away}`, (whites.get(`${home}>${away}`) ?? 0) + 1);
      }
    }
    for (let a = 1; a <= n; a++) {
      for (let b = a + 1; b <= n; b++) {
        expect(whites.get(`${a}>${b}`)).toBe(1);
        expect(whites.get(`${b}>${a}`)).toBe(1);
      }
    }
  });

  it.each(SIZES)("%i players, double: every player has as many whites as blacks", (n) => {
    const s = generateRoundRobinSchedule(n, 2);
    for (let p = 1; p <= n; p++) {
      const seq = colours(s, p);
      expect(seq.filter((c) => c === "W").length).toBe(n - 1);
      expect(seq.filter((c) => c === "B").length).toBe(n - 1);
    }
  });

  it.each(ODD_SIZES)("%i players, double: two byes per player, never in consecutive rounds", (n) => {
    const s = generateRoundRobinSchedule(n, 2);
    for (let p = 1; p <= n; p++) {
      const seq = colours(s, p);
      const byeRounds = seq.flatMap((c, i) => (c === "-" ? [i] : []));
      expect(byeRounds).toHaveLength(2);
      expect(byeRounds[1] - byeRounds[0]).toBeGreaterThan(1);
    }
  });

  it.each([3, 4, 7, 10])("%i players, triple: every pair meets three times, colours split 2-1", (n) => {
    const s = generateRoundRobinSchedule(n, 3);
    expect(s).toHaveLength(3 * (tableSize(n) - 1));
    for (let a = 1; a <= n; a++) {
      for (let b = a + 1; b <= n; b++) {
        const games = s.flatMap((r) => r.pairings).filter(
          (p) => (p.home === a && p.away === b) || (p.home === b && p.away === a),
        );
        expect(games).toHaveLength(3);
        const aWhite = games.filter((g) => g.home === a).length;
        expect([1, 2]).toContain(aWhite);
      }
    }
  });

  it.each([3, 5, 6, 8])("%i players, quadruple: every pair meets four times, two whites each", (n) => {
    const s = generateRoundRobinSchedule(n, 4);
    expect(s.map((r) => r.roundNumber)).toEqual(Array.from({ length: 4 * (tableSize(n) - 1) }, (_, i) => i + 1));
    for (let a = 1; a <= n; a++) {
      for (let b = a + 1; b <= n; b++) {
        const games = s.flatMap((r) => r.pairings).filter(
          (p) => (p.home === a && p.away === b) || (p.home === b && p.away === a),
        );
        expect(games.filter((g) => g.home === a)).toHaveLength(2);
        expect(games.filter((g) => g.home === b)).toHaveLength(2);
      }
    }
  });

  it.each([5, 9])("%i players, quadruple: every player gets exactly four byes, one per cycle", (n) => {
    const s = generateRoundRobinSchedule(n, 4);
    const per = n; // rounds per cycle (n + 1 - 1)
    for (let p = 1; p <= n; p++) {
      const seq = colours(s, p);
      for (let c = 0; c < 4; c++) {
        expect(seq.slice(c * per, (c + 1) * per).filter((x) => x === "-")).toHaveLength(1);
      }
    }
  });

  it("single cycle is unchanged by the double-round-robin swap", () => {
    const s = generateRoundRobinSchedule(8, 1).map(fmt);
    // The FIDE 7-8 table, rounds 6 and 7, in their published order.
    expect(s[5]).toEqual(["8-7", "1-6", "2-5", "3-4"]);
    expect(s[6]).toEqual(["4-8", "5-3", "6-2", "7-1"]);
  });

  // Decision D8 (3): the FIDE remedy for a double round robin (reverse the
  // last two rounds of cycle 1) applied to every cycle but the last; for 4
  // players to the odd cycles. Exhaustive over 3..30 players and 1..4 cycles.
  it.each(SIZES.flatMap((n) => [1, 2, 3, 4].map((c) => [n, c] as const)))(
    "%i players, %i cycle(s): nobody has the same colour three times in a row (byes skipped)",
    (n, cycles) => {
      const s = generateRoundRobinSchedule(n, cycles);
      for (let pos = 1; pos <= n; pos++) expect(longestRun(colours(s, pos))).toBeLessThanOrEqual(2);
    },
  );

  it.each(SIZES.flatMap((n) => [3, 4].map((c) => [n, c] as const)))(
    "%i players, %i cycles: every cycle is a complete round robin, colours mirrored in even cycles",
    (n, cycles) => {
      const s = generateRoundRobinSchedule(n, cycles);
      const per = n % 2 === 0 ? n - 1 : n;
      expect(s).toHaveLength(per * cycles);
      expect(s.map((r) => r.roundNumber)).toEqual(Array.from({ length: per * cycles }, (_, i) => i + 1));
      const single = generateRoundRobinSchedule(n, 1).flatMap((r) => r.pairings.filter((p) => p.home && p.away));
      for (let c = 0; c < cycles; c++) {
        const games = s.slice(c * per, (c + 1) * per).flatMap((r) => r.pairings.filter((p) => p.home && p.away));
        const expected = single.map((p) => (c % 2 === 1 ? `${p.away}-${p.home}` : `${p.home}-${p.away}`)).sort();
        expect(games.map((p) => `${p.home}-${p.away}`).sort()).toEqual(expected);
      }
    },
  );

  it("a double round robin is unchanged: cycle 1 reversed at its end, cycle 2 the mirrored Berger order", () => {
    const s = generateRoundRobinSchedule(6, 2).map(fmt);
    const base = generateRoundRobinSchedule(6, 1).map(fmt);
    expect(s.slice(0, 3)).toEqual(base.slice(0, 3));
    expect(s[3]).toEqual(base[4]);
    expect(s[4]).toEqual(base[3]);
    const mirrored = generateRoundRobinSchedule(6, 1).map((r) => r.pairings.map((p) => `${p.away}-${p.home}`));
    expect(s.slice(5)).toEqual(mirrored);
  });

  it("6 players, triple: cycle 2 ends with its last two rounds reversed, cycle 3 is the plain Berger order", () => {
    const s = generateRoundRobinSchedule(6, 3).map(fmt);
    const base = generateRoundRobinSchedule(6, 1).map(fmt);
    const mirrored = generateRoundRobinSchedule(6, 1).map((r) => r.pairings.map((p) => `${p.away}-${p.home}`));
    expect(s.slice(5, 8)).toEqual(mirrored.slice(0, 3));
    expect(s[8]).toEqual(mirrored[4]);
    expect(s[9]).toEqual(mirrored[3]);
    expect(s.slice(10)).toEqual(base);
  });
});

describe("round counts and input checks an arbiter can hit", () => {
  it.each([
    [3, 1, 3],
    [4, 1, 3],
    [5, 1, 5],
    [10, 1, 9],
    [11, 1, 11],
    [30, 1, 29],
    [10, 2, 18],
    [9, 2, 18],
    [6, 3, 15],
    [7, 4, 28],
  ])("%i players, %i cycle(s): %i rounds, as many as the schedule has", (n, cycles, rounds) => {
    expect(getRoundRobinRoundCount(n, cycles)).toBe(rounds);
    expect(generateRoundRobinSchedule(n, cycles)).toHaveLength(rounds);
  });

  it.each([0, 1, 2, -4])("%i players: refused (a round robin needs 3)", (n) => {
    expect(() => generateRoundRobinSchedule(n)).toThrow();
  });

  it.each([0, 5, -1, 1.5, Number.NaN])("cycles %s: refused", (cycles) => {
    expect(() => generateRoundRobinSchedule(6, cycles)).toThrow();
    expect(() => getRoundRobinRoundCount(6, cycles)).toThrow();
  });

  it.each([3.5, Number.NaN, Number.POSITIVE_INFINITY])("player count %s: refused instead of an empty or broken schedule", (n) => {
    expect(() => generateRoundRobinSchedule(n)).toThrow();
  });

  it("the schedule is the same on every call (a re-generation pairs the same games)", () => {
    expect(generateRoundRobinSchedule(13, 2)).toEqual(generateRoundRobinSchedule(13, 2));
  });

  it("a large field (100 players) still pairs everybody once with 50 boards a round", () => {
    const s = generateRoundRobinSchedule(100);
    expect(s).toHaveLength(99);
    const pairs = new Set<string>();
    for (const round of s) {
      expect(round.pairings).toHaveLength(50);
      for (const { home, away } of round.pairings) pairs.add(`${Math.min(home, away)}-${Math.max(home, away)}`);
    }
    expect(pairs.size).toBe(4950);
  });
});

/**
 * Schedule invariants of a team round robin (docs/plans/team-leagues.md,
 * Phase 1): the fixture list each league published and OpenPairing's own
 * Berger schedule for the same team count (`generateRoundRobinSchedule`, as
 * `round-generation/rr-team.ts` uses it) are held to the same invariants —
 * every pair meets exactly once per cycle, a team plays at most once per
 * round, a team's home and away matches differ by at most one.
 *
 * Leagues hand-tune their schedules, so how the published list relates to a
 * Berger table (`compareWithBerger`) is informational: the outcome is pinned
 * in the producer's `expectations.json` (`schedule`) and written up in
 * docs/plans/team-leagues-diff-findings.md, not a failure of either side.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateRoundRobinSchedule } from "@/lib/pairing/round-robin";
import { loadFixture, type LeagueFixture } from "./league-fixture";

interface ScheduleRound {
  round: number;
  /** away null: a bye. */
  matches: { home: string; away: string | null }[];
}

interface ScheduleExpectation {
  file: string;
  schedule: {
    /** Pairs missing from the published list (a withdrawn team's struck matches), sorted ids. */
    missingPairs: [string, string][];
    /** The published rounds are a Berger table with the teams renumbered (round numbers kept). */
    bergerPairs: boolean;
    /** … and with Berger's home / away on every match. */
    bergerHomeAway: boolean;
    /** The pairings are a Berger table in some round order (`bergerInAnyRoundOrder`). */
    bergerAnyRoundOrder: boolean;
  };
}

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Every broken invariant, in words. `missing` pairs are expected not to meet. */
function invariantViolations(
  teams: readonly string[],
  rounds: readonly ScheduleRound[],
  cycles = 1,
  missing: readonly [string, string][] = [],
): string[] {
  const out: string[] = [];
  const met = new Map<string, number>();
  const home = new Map<string, number>(teams.map((t) => [t, 0]));
  const away = new Map<string, number>(teams.map((t) => [t, 0]));
  for (const r of rounds) {
    const seen = new Set<string>();
    for (const m of r.matches) {
      for (const t of m.away === null ? [m.home] : [m.home, m.away]) {
        if (seen.has(t)) out.push(`round ${r.round}: ${t} plays twice`);
        seen.add(t);
      }
      if (m.away === null) continue;
      met.set(key(m.home, m.away), (met.get(key(m.home, m.away)) ?? 0) + 1);
      home.set(m.home, (home.get(m.home) ?? 0) + 1);
      away.set(m.away, (away.get(m.away) ?? 0) + 1);
    }
  }
  const skip = new Set(missing.map(([a, b]) => key(a, b)));
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) {
      const k = key(teams[i], teams[j]);
      const want = skip.has(k) ? 0 : cycles;
      if ((met.get(k) ?? 0) !== want) out.push(`${k} meets ${met.get(k) ?? 0}× (expected ${want})`);
    }
  }
  for (const t of teams) {
    // A team short of struck matches may be off by their number.
    const slack = missing.filter(([a, b]) => a === t || b === t).length;
    const diff = Math.abs((home.get(t) ?? 0) - (away.get(t) ?? 0));
    if (diff > 1 + slack) out.push(`${t}: ${home.get(t)} home, ${away.get(t)} away`);
  }
  return out;
}

/** OpenPairing's Berger schedule for `count` teams named "1".."count" (a bye: away null). */
function bergerSchedule(count: number, cycles = 1): ScheduleRound[] {
  return generateRoundRobinSchedule(count, cycles).map((r) => ({
    round: r.roundNumber,
    matches: r.pairings.map((p) =>
      p.home === 0 || p.away === 0
        ? { home: String(p.home === 0 ? p.away : p.home), away: null }
        : { home: String(p.home), away: String(p.away) },
    ),
  }));
}

function publishedSchedule(f: LeagueFixture): ScheduleRound[] {
  return f.rounds.map((r) => ({ round: r.round, matches: r.matches.map((m) => ({ home: m.home, away: m.away })) }));
}

/**
 * Whether the published rounds are a Berger table with the teams renumbered.
 * In a Berger table the highest number n (the bye of an odd field) meets
 * every other number once, one per round; so choosing which team is n fixes
 * every other number through its round against n. Each choice is tried.
 */
function compareWithBerger(f: LeagueFixture): { bergerPairs: boolean; bergerHomeAway: boolean } {
  const published = publishedSchedule(f);
  const count = f.teams.length;
  const odd = count % 2 === 1;
  const n = odd ? count + 1 : count;
  const berger = bergerSchedule(count);
  if (berger.length !== published.length) return { bergerPairs: false, bergerHomeAway: false };
  // The opponent of n per round (in an odd field: the team with the bye).
  const opponentOfN = (r: ScheduleRound, nTeam: string | null): string | undefined => {
    for (const m of r.matches) {
      if (nTeam === null && m.away === null) return m.home;
      if (nTeam !== null && m.home === nTeam) return m.away ?? undefined;
      if (nTeam !== null && m.away === nTeam) return m.home;
    }
    return undefined;
  };
  const bergerOpponentOfN = (r: ScheduleRound) => opponentOfN(r, odd ? null : String(n));
  let best = { bergerPairs: false, bergerHomeAway: false };
  for (const candidate of odd ? [null] : f.teams.map((t) => t.id)) {
    const toNumber = new Map<string, string>();
    if (candidate !== null) toNumber.set(candidate, String(n));
    let ok = true;
    published.forEach((r, i) => {
      const team = opponentOfN(r, candidate);
      const num = bergerOpponentOfN(berger[i]);
      if (team === undefined || num === undefined || toNumber.has(team)) ok = false;
      else toNumber.set(team, num);
    });
    if (!ok || toNumber.size !== count) continue;
    const pairsOf = (rs: ScheduleRound[], map: (t: string) => string) =>
      rs.map((r) =>
        r.matches
          .filter((m) => m.away !== null)
          .map((m) => `${map(m.home)}>${map(m.away as string)}`)
          .sort(),
      );
    const mapped = pairsOf(published, (t) => toNumber.get(t) as string);
    const ref = pairsOf(berger, (t) => t);
    const unordered = (rs: string[][]) => rs.map((r) => r.map((p) => p.split(">").sort().join("-")).sort());
    const bergerPairs = JSON.stringify(unordered(mapped)) === JSON.stringify(unordered(ref));
    const bergerHomeAway = bergerPairs && JSON.stringify(mapped) === JSON.stringify(ref);
    if (bergerHomeAway) return { bergerPairs, bergerHomeAway };
    if (bergerPairs) best = { bergerPairs, bergerHomeAway };
  }
  return best;
}

/**
 * Whether the published pairings form a Berger (circle-method) table in any
 * round order: some team N (an odd field: the bye) and numbers π(t) in
 * 0..n−2 for the others such that in every round every pair {x, y} without N
 * has π(x) + π(y) ≡ 2·π(N's opponent) (mod n − 1) — round r of a Berger
 * table pairs a_r + k with a_r − k around N's opponent a_r. The condition is
 * kept by π → u·π + t (u a unit), so π(first opponent) = 0 is fixed and the
 * second opponent's number tried; the rest follows by propagation.
 */
function bergerInAnyRoundOrder(f: LeagueFixture): boolean {
  const rounds = publishedSchedule(f).map((r) => r.matches);
  const count = f.teams.length;
  const odd = count % 2 === 1;
  const m = odd ? count : count - 1;
  const candidates: (string | null)[] = odd ? [null] : f.teams.map((t) => t.id);
  for (const nTeam of candidates) {
    const centre = rounds.map((ms) => {
      const own = ms.find((x) => (nTeam === null ? x.away === null : x.home === nTeam || x.away === nTeam));
      if (!own) return undefined;
      return nTeam === null || own.away === null ? own.home : own.home === nTeam ? own.away! : own.home;
    });
    if (centre.some((c) => c === undefined) || rounds.length < 2) continue;
    const pairs = rounds.map((ms) =>
      ms.filter((x) => x.away !== null && x.home !== nTeam && x.away !== nTeam).map((x) => [x.home, x.away!] as const),
    );
    for (let v = 1; v < m; v++) {
      const pi = new Map<string, number>([[centre[0]!, 0], [centre[1]!, v]]);
      let ok = true;
      for (let changed = true; changed && ok; ) {
        changed = false;
        pairs.forEach((ps, i) => {
          const c = pi.get(centre[i]!);
          if (c === undefined) return;
          for (const [x, y] of ps) {
            for (const [a, b] of [[x, y], [y, x]] as const) {
              const pa = pi.get(a);
              if (pa === undefined) continue;
              const want = (((2 * c - pa) % m) + m) % m;
              const pb = pi.get(b);
              if (pb === undefined) {
                pi.set(b, want);
                changed = true;
              } else if (pb !== want) ok = false;
            }
          }
        });
      }
      if (ok && pi.size === m && new Set(pi.values()).size === m) return true;
    }
  }
  return false;
}

const REAL = join(__dirname, "fixtures/real");

describe("bergerInAnyRoundOrder", () => {
  const fixtureOf = (count: number, rounds: ScheduleRound[]): LeagueFixture => ({
    producer: "crafted",
    id: "berger",
    title: "berger",
    boards: 4,
    teams: Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: String(i + 1) })),
    rounds: rounds.map((r) => ({
      round: r.round,
      matches: r.matches.map((x) => ({ home: x.home, away: x.away, score: null, boards: [] })),
    })),
    table: [],
  });

  it.each([4, 5, 8, 9, 16])("finds OpenPairing's own Berger table of %i teams with its rounds shuffled", (count) => {
    const rounds = bergerSchedule(count);
    const shuffled = [...rounds.slice(2), ...rounds.slice(0, 2).reverse()];
    expect(bergerInAnyRoundOrder(fixtureOf(count, shuffled))).toBe(true);
  });

  it("rejects a round robin that is no circle-method table (8 teams, round d pairs x with x XOR d)", () => {
    // Two rounds of this factorization always form two 4-cycles; a Berger
    // table of 8 has two rounds forming one 8-cycle, so no relabelling or
    // round order turns one into the other.
    const rounds: ScheduleRound[] = [1, 2, 3, 4, 5, 6, 7].map((d) => ({
      round: d,
      matches: [0, 1, 2, 3, 4, 5, 6, 7]
        .filter((x) => x < (x ^ d))
        .map((x) => ({ home: String(x + 1), away: String((x ^ d) + 1) })),
    }));
    const teams = ["1", "2", "3", "4", "5", "6", "7", "8"];
    expect(invariantViolations(teams, rounds).filter((v) => !v.includes("home"))).toEqual([]);
    expect(bergerInAnyRoundOrder(fixtureOf(8, rounds))).toBe(false);
  });
});

describe("OpenPairing's Berger team schedule keeps the league schedule invariants", () => {
  it.each([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16])("%i teams, one and two cycles", (count) => {
    const teams = Array.from({ length: count }, (_, i) => String(i + 1));
    expect(invariantViolations(teams, bergerSchedule(count, 1), 1)).toEqual([]);
    expect(invariantViolations(teams, bergerSchedule(count, 2), 2)).toEqual([]);
  });
});

for (const producer of ["schachbundesliga", "nuliga"] as const) {
  const { fixtures } = JSON.parse(readFileSync(join(REAL, producer, "expectations.json"), "utf8")) as {
    fixtures: ScheduleExpectation[];
  };
  describe(`published schedules: ${producer}`, () => {
    describe.each(fixtures)("$file", (exp) => {
      const fixture = loadFixture(join(REAL, producer, exp.file));
      const teams = fixture.teams.map((t) => t.id);

      it("keeps the invariants (every pair once, one match per round, home / away balanced)", () => {
        expect(invariantViolations(teams, publishedSchedule(fixture), 1, exp.schedule.missingPairs)).toEqual([]);
      });

      it("OpenPairing's Berger schedule for the same team count keeps them too", () => {
        const numbers = teams.map((_, i) => String(i + 1));
        expect(invariantViolations(numbers, bergerSchedule(teams.length), 1)).toEqual([]);
      });

      it("relates to a Berger table as recorded (informational)", () => {
        const { bergerPairs, bergerHomeAway, bergerAnyRoundOrder } = exp.schedule;
        expect({ ...compareWithBerger(fixture), bergerAnyRoundOrder: bergerInAnyRoundOrder(fixture) }).toEqual({
          bergerPairs,
          bergerHomeAway,
          bergerAnyRoundOrder,
        });
      });
    });
  });
}

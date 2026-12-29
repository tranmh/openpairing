/**
 * Portal64's pairing tables (pairing.php, recorded by
 * scripts/portal64-oracle/run.ts into `fixtures/real/portal64/schedules.json`)
 * against OpenPairing's Berger schedule (`generateRoundRobinSchedule`, as
 * `round-generation/rr-team.ts` uses it). Both number the teams by draw
 * number, so they are compared without relabelling.
 *
 * Underscore prefix: a helper module, vitest-free.
 */
import { generateRoundRobinSchedule, type RoundRobinScheduleOptions } from "../round-robin";

/** away null: a bye. */
export type Match = { home: number; away: number | null };
export type Schedule = Match[][];

export interface ScheduleCase {
  id: string;
  input: { teams: number; mode: number };
  output: { numberOfRounds: number; doubleRound: boolean; rounds: (string[] | null)[] };
}

/** Portal64's "a-b" pairs (draw numbers; a number above the team count is the bye). */
export function portal64Schedule(c: ScheduleCase): Schedule {
  const n = c.input.teams;
  return c.output.rounds.map((r) =>
    (r ?? []).map((s) => {
      const [a, b] = s.split("-").map(Number);
      if (a > n) return { home: b, away: null };
      if (b > n) return { home: a, away: null };
      return { home: a, away: b };
    }),
  );
}

/**
 * The options of OpenPairing's schedule that are pairing.php's mode bits
 * (Phase 3, findings P3): 1 swap home, 2 last two rounds swapped, 4 double
 * round robin, 32 mirrored return leg (double only), 64 central last round.
 * Bit 16 (rounds 6/7 swapped) has no option: OpenPairing ignores it. The
 * modes that read a table written out in pairing.php are not recorded
 * (final review B4: `PAIRING_COMPUTED_BITS` in scripts/portal64-oracle/generate.ts).
 */
export function openPairingOptions(mode: number): { cycles: number; options: RoundRobinScheduleOptions } {
  const cycles = mode & 4 ? 2 : 1;
  return {
    cycles,
    options: {
      swapHomeAway: (mode & 1) !== 0,
      lastRounds: mode & 64 ? "central" : mode & 2 ? "swapped" : "standard",
      returnLeg: mode & 32 && cycles === 2 ? "mirrored" : "fide",
    },
  };
}

/** OpenPairing's schedule for the same team count under the options of the mode's bits (`openPairingOptions`). */
export function openPairingSchedule(teams: number, mode: number): Schedule {
  const { cycles, options } = openPairingOptions(mode);
  return generateRoundRobinSchedule(teams, cycles, options).map((r) =>
    r.pairings.map((p) =>
      p.home === 0 ? { home: p.away, away: null } : p.away === 0 ? { home: p.home, away: null } : { home: p.home, away: p.away },
    ),
  );
}

const ordered = (r: Match[]) =>
  r
    .filter((m) => m.away !== null)
    .map((m) => `${m.home}>${m.away}`)
    .sort()
    .join(",");
const unordered = (r: Match[]) =>
  r
    .filter((m) => m.away !== null)
    .map((m) => [m.home, m.away as number].sort((a, b) => a - b).join("-"))
    .sort()
    .join(",");
const multiset = (s: Schedule, f: (r: Match[]) => string) => s.map(f).sort().join("|");

export type ScheduleClass =
  | "identical"
  | "same rounds, home/away differs"
  | "same rounds and home/away, other round order"
  | "same rounds, other round order, home/away differs"
  | "structurally different";

/**
 * How Portal64's table relates to OpenPairing's: round by round equal
 * (home / away too, or only the pairs), the same rounds in another order
 * (with or without OpenPairing's home / away), or other rounds altogether.
 */
export function classify(p64: Schedule, op: Schedule): ScheduleClass {
  if (p64.length === op.length && p64.every((r, i) => ordered(r) === ordered(op[i]))) return "identical";
  if (p64.length === op.length && p64.every((r, i) => unordered(r) === unordered(op[i]))) return "same rounds, home/away differs";
  if (multiset(p64, ordered) === multiset(op, ordered)) return "same rounds and home/away, other round order";
  if (multiset(p64, unordered) === multiset(op, unordered)) return "same rounds, other round order, home/away differs";
  return "structurally different";
}

/**
 * The broken invariants of a round robin of `teams` over `cycles` cycles:
 * a team twice in a round, a pair not meeting exactly `cycles` times, home
 * and away of a team more than `cycles` apart (one per cycle), and in a
 * double round robin a pair with both matches at the same home.
 */
export function invariantViolations(s: Schedule, teams: number, cycles: number): string[] {
  const out: string[] = [];
  const met = new Map<string, Match[]>();
  const home = new Map<number, number>();
  const away = new Map<number, number>();
  s.forEach((r, i) => {
    const seen = new Set<number>();
    for (const m of r) {
      for (const t of m.away === null ? [m.home] : [m.home, m.away]) {
        if (seen.has(t)) out.push(`round ${i + 1}: team ${t} twice`);
        seen.add(t);
      }
      if (m.away === null) continue;
      const k = [m.home, m.away].sort((a, b) => a - b).join("-");
      met.set(k, [...(met.get(k) ?? []), m]);
      home.set(m.home, (home.get(m.home) ?? 0) + 1);
      away.set(m.away, (away.get(m.away) ?? 0) + 1);
    }
  });
  for (let a = 1; a <= teams; a++) {
    for (let b = a + 1; b <= teams; b++) {
      const ms = met.get(`${a}-${b}`) ?? [];
      if (ms.length !== cycles) out.push(`${a}-${b} meet ${ms.length}×`);
      else if (cycles === 2 && ms[0].home === ms[1].home) out.push(`${a}-${b}: both at ${ms[0].home}`);
    }
    if (Math.abs((home.get(a) ?? 0) - (away.get(a) ?? 0)) > cycles) out.push(`team ${a}: ${home.get(a) ?? 0} home, ${away.get(a) ?? 0} away`);
  }
  return out;
}

/** The longest run of home (or of away) matches of any team; a bye neither breaks nor extends it. */
export function longestHomeAwayRun(s: Schedule, teams: number): number {
  let worst = 0;
  for (let t = 1; t <= teams; t++) {
    let run = 0;
    let last = "";
    for (const r of s) {
      const m = r.find((x) => x.home === t || x.away === t);
      if (!m || m.away === null) continue;
      const side = m.home === t ? "H" : "A";
      run = side === last ? run + 1 : 1;
      last = side;
      worst = Math.max(worst, run);
    }
  }
  return worst;
}

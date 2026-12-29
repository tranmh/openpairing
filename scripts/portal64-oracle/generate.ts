/**
 * The inputs of the Portal64 oracle (scripts/portal64-oracle/README.md):
 * deterministic, seeded (Mulberry32), so a re-run of `run.ts` produces the
 * same cases and the recorded goldens can be checked for staleness.
 *
 *   - pairingCases: team counts 3..20 × Portal64's computed pairing-mode bit
 *     flags (no mode that reads a table written out in pairing.php)
 *   - seasons: random league seasons + the seven Phase 1 fixtures
 *   - standingsConfigs: the sort configurations both sides support
 *   - markerCases: final tables (shared places) × promotion / relegation counts
 *   - lineupCases: crafted lineups, one or two rules violated each; some with
 *     a club's one squad list across teams I–III (team numbers) fielded by
 *     team I, II or III, and the per-team Kader Portal64 is given for it; since
 *     the league WTO port (phase 8) also guests per match (Gastspieler rows of
 *     other clubs / seasons, stored twice) and forfeits per player (other
 *     outcomes, today's opponent), crafted and seeded
 *   - squadCases / windowCases / relegationCases / deductionCases (league WTO
 *     port, phase 8; the parity families of `feat/league-seasons`'
 *     scripts/portal64-parity, re-generated here): team lists, the late-entry
 *     window, relegation counts, SVW WTO § 15 (6) deductions
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generateRoundRobinSchedule } from "../../src/lib/pairing/round-robin";
import { mulberry32 } from "../../src/lib/pairing/__tests__/_simulation-helpers";
import type { OracleSeason, BoardCode } from "../../src/lib/tiebreak/__tests__/_portal64-standings";
import type { LeagueFixture } from "../../src/lib/tiebreak/__tests__/league-fixture";
import type { LineupCase } from "../../src/lib/team/__tests__/_portal64-lineup";
import type { RelegationCase, RelegationLeague, SquadCase, WindowCase } from "../../src/lib/league/__tests__/_portal64-league";

const ROOT = join(__dirname, "..", "..");

/** The golden each oracle records (`run.ts` writes them, the differential tests read them). */
export const GOLDENS = {
  pairing: join(ROOT, "src/lib/pairing/__tests__/fixtures/real/portal64/schedules.json"),
  marker: join(ROOT, "src/lib/tiebreak/__tests__/fixtures/real/portal64/zones.json"),
  standings: join(ROOT, "src/lib/tiebreak/__tests__/fixtures/real/portal64/standings.json"),
  lineup: join(ROOT, "src/lib/team/__tests__/fixtures/real/portal64/lineups.json"),
  squad: join(ROOT, "src/lib/league/__tests__/fixtures/real/portal64/squads.json"),
  window: join(ROOT, "src/lib/league/__tests__/fixtures/real/portal64/windows.json"),
  relegation: join(ROOT, "src/lib/league/__tests__/fixtures/real/portal64/relegation.json"),
  deduction: join(ROOT, "src/lib/league/__tests__/fixtures/real/portal64/deductions.json"),
} as const;
export type OracleName = keyof typeof GOLDENS;

// ------------------------------------------------------------------ pairing

/**
 * pairing.php's mode bit flags (FLAG_* constants) the oracle covers: only
 * modes pairing.php computes. The modes that read a table written out in
 * pairing.php (8, the Bundesliga table; 1048576, the Nuber table) are left
 * out on purpose: their answer is that table itself, which would put
 * Portal64's data into the golden (final review B4). So is 65536 (a league's
 * own table, read from the database). `PAIRING_COMPUTED_BITS` is the bits
 * allowed.
 */
export const PAIRING_COMPUTED_BITS = 1 | 2 | 4 | 16 | 32 | 64;

export const PAIRING_MODES: { mode: number; name: string; teams?: number[] }[] = [
  { mode: 0, name: "standard" },
  { mode: 1, name: "swap home" },
  { mode: 2, name: "last two rounds swapped" },
  { mode: 3, name: "swap home + last two swapped" },
  { mode: 4, name: "double" },
  { mode: 5, name: "double, swap home" },
  { mode: 6, name: "double, last two swapped" },
  { mode: 7, name: "double, swap home + last two swapped" },
  { mode: 36, name: "double, mirrored return leg" },
  { mode: 38, name: "double, mirrored return leg, last two swapped" },
  { mode: 64, name: "central last round" },
  { mode: 65, name: "central last round, swap home" },
  { mode: 16, name: "rounds 6 and 7 swapped", teams: range(7, 20) },
];

export interface PairingCase {
  id: string;
  teams: number;
  mode: number;
}

export function pairingCases(): PairingCase[] {
  const out: PairingCase[] = [];
  for (const m of PAIRING_MODES) {
    for (const teams of m.teams ?? range(3, 20)) out.push({ id: `n${teams}-m${m.mode}`, teams, mode: m.mode });
  }
  return out;
}

// ---------------------------------------------------------------- standings

export interface StandingsConfig {
  name: string;
  /** Portal64's Turnier.Extra for the table. */
  extra: Record<string, string>;
}

const andere = (...keys: string[]): Record<string, string> => {
  const extra: Record<string, string> = {
    tabellenberechnung: "andere",
    mpSieg: "2",
    mpRemis: "1",
    mpVerlust: "0",
    mpVerlustKL: "0",
  };
  keys.forEach((k, i) => {
    extra[`sort${i + 1}`] = k;
    extra[`sortOrder${i + 1}`] = "-1";
  });
  return extra;
};

/** The sort configurations of the comparison (`tabellenberechnung` "andere" = sort1..5; "svw1" = the SVW preset). */
export const STANDINGS_CONFIGS: StandingsConfig[] = [
  { name: "mp-bp", extra: andere("MP", "BP") },
  { name: "mp-bp-bw", extra: andere("MP", "BP", "BW") },
  { name: "mp-bp-dv-bw", extra: andere("MP", "BP", "DV", "BW") },
  { name: "mp-bp-so", extra: andere("MP", "BP", "So") },
  { name: "svw1", extra: { tabellenberechnung: "svw1" } },
];

export const RANDOM_SEASON_COUNT = 240;
const SEASON_SEED = 0x5eed64;

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/**
 * A random season: 4–12 teams, 4 / 6 / 8 boards, single or double round
 * robin (OpenPairing's Berger schedule), board results drawn from the two
 * teams' strengths; some forfeited boards, empty seats, double forfeits,
 * matches a team did not come to, a team withdrawn (its later matches lost
 * by forfeit, or every match of it struck), match / board point penalties,
 * promotion / relegation counts. Some seasons are draw-heavy so ties on
 * match and board points are frequent.
 */
export function randomSeason(index: number): OracleSeason {
  const rng = mulberry32(SEASON_SEED + index * 7919);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  const teams = 4 + Math.floor(rng() * 9);
  const boards = pick([4, 6, 8] as const);
  const cycles = teams <= 8 && rng() < 0.3 ? 2 : 1;
  const drawish = rng() < 0.35;
  const strength = range(1, teams).map(() => (drawish ? rng() * 0.3 : rng()));
  const forfeitRate = rng() < 0.5 ? 0.04 : 0.005;
  const schedule = generateRoundRobinSchedule(teams, cycles);

  let withdrawn: { team: number; after: number; struck: boolean } | null = null;
  const w = rng();
  if (w < 0.22) withdrawn = { team: 1 + Math.floor(rng() * teams), after: 1 + Math.floor(rng() * (schedule.length - 1)), struck: false };
  else if (w < 0.3) withdrawn = { team: 1 + Math.floor(rng() * teams), after: 0, struck: true };

  const penalties: OracleSeason["penalties"] = [];
  if (rng() < 0.12) {
    const team = 1 + Math.floor(rng() * teams);
    penalties.push(rng() < 0.5 ? { team, mp: 2, bp: 0 } : { team, mp: 0, bp: pick([0.5, 1, 2]) });
  }

  const boardResult = (home: number, away: number): BoardCode => {
    const r = rng();
    if (r < forfeitRate) return pick(["+", "-", ">", "<", "x"] as const);
    const diff = strength[home - 1] - strength[away - 1];
    const drawP = drawish ? 0.55 : 0.3;
    const homeP = (1 - drawP) * (0.5 + diff / 2);
    const s = rng();
    if (s < drawP) return "=";
    return s < drawP + homeP ? "1" : "0";
  };

  const rounds = schedule.map((r) => ({
    round: r.roundNumber,
    matches: r.pairings.map((p) => {
      if (p.home === 0 || p.away === 0) return { home: p.home || p.away, away: null, boards: null };
      const { home, away } = p;
      if (withdrawn && (home === withdrawn.team || away === withdrawn.team)) {
        if (withdrawn.struck) return { home, away, boards: null };
        if (r.roundNumber > withdrawn.after) {
          return { home, away, boards: (home === withdrawn.team ? "<" : ">").repeat(boards) };
        }
      }
      const noShow = rng();
      if (noShow < 0.025) return { home, away, boards: ">".repeat(boards) };
      if (noShow < 0.05) return { home, away, boards: "<".repeat(boards) };
      let codes = "";
      for (let b = 0; b < boards; b++) codes += boardResult(home, away);
      return { home, away, boards: codes };
    }),
  }));

  const up = pick([0, 1, 1, 2]);
  const down = pick([0, 1, 2, 2, 3]);
  return {
    id: `random-${String(index + 1).padStart(3, "0")}`,
    teams,
    boards,
    cycles,
    withdrawn: withdrawn ? [withdrawn.team] : [],
    penalties,
    up,
    down,
    rounds,
  };
}

/** The Phase 1 fixtures (real seasons + crafted ones) as oracle seasons; teams numbered in fixture order. */
export function fixtureSeasons(): OracleSeason[] {
  const base = join(ROOT, "src/lib/tiebreak/__tests__/fixtures");
  const sets = ["real/schachbundesliga", "real/nuliga", "crafted"];
  const out: OracleSeason[] = [];
  for (const dir of sets) {
    const { fixtures } = JSON.parse(readFileSync(join(base, dir, "expectations.json"), "utf8")) as {
      fixtures: { file: string; withdrawn?: string[] }[];
    };
    for (const exp of fixtures) {
      const f = JSON.parse(readFileSync(join(base, dir, exp.file), "utf8")) as LeagueFixture;
      const num = new Map(f.teams.map((t, i) => [t.id, i + 1]));
      const n = (id: string) => num.get(id) as number;
      out.push({
        id: `fixture-${f.id}`,
        teams: f.teams.length,
        boards: f.boards,
        cycles: 1,
        withdrawn: (exp.withdrawn ?? []).map(n),
        penalties: [],
        up: 0,
        down: 0,
        rounds: f.rounds.map((r) => ({
          round: r.round,
          matches: r.matches.map((m) => {
            if (m.away === null) return { home: n(m.home), away: null, boards: null };
            if (m.boards.length === 0) return { home: n(m.home), away: n(m.away), boards: null };
            const byBoard = [...m.boards].sort((a, b) => a.board - b.board);
            if (byBoard.some((b, i) => b.board !== i + 1)) throw new Error(`${f.id}: boards not numbered 1..n`);
            return { home: n(m.home), away: n(m.away), boards: byBoard.map(fixtureCode).join("") };
          }),
        })),
      });
    }
  }
  return out;
}

function fixtureCode(b: LeagueFixture["rounds"][number]["matches"][number]["boards"][number]): BoardCode {
  const both = b.home !== null && b.away !== null;
  switch (b.result) {
    case "1:0":
      return "1";
    case "0:1":
      return "0";
    case "½:½":
      return "=";
    case "+:-":
      return both ? "+" : ">";
    case "-:+":
      return both ? "-" : "<";
    case "-:-":
      return both ? "x" : "_";
  }
}

export function seasons(): OracleSeason[] {
  return [...fixtureSeasons(), ...range(0, RANDOM_SEASON_COUNT - 1).map(randomSeason)];
}

// ------------------------------------------------------------------- marker

export interface MarkerCase {
  id: string;
  /** Sizes of the groups of teams sharing a place, top to bottom. */
  groups: number[];
  up: number;
  down: number;
}

/**
 * Final tables of 4–16 teams with shared places in random spots (and always
 * one at the promotion and one at the relegation border), × up / down
 * counts including fractional ones (Portal64 divides a promotion place
 * shared between sibling leagues: getAnzAufsteiger).
 */
export function markerCases(): MarkerCase[] {
  const rng = mulberry32(0x3a7c);
  const counts = [0, 0.5, 1, 1.5, 2, 2.5, 3];
  const out: MarkerCase[] = [];
  for (let n = 4; n <= 16; n++) {
    const tables: number[][] = [Array(n).fill(1)];
    for (let k = 0; k < 3; k++) {
      const groups: number[] = [];
      let left = n;
      while (left > 0) {
        const size = Math.min(left, rng() < 0.3 ? 2 + Math.floor(rng() * 2) : 1);
        groups.push(size);
        left -= size;
      }
      tables.push(groups);
    }
    // A tie across the promotion border (places 1–3) and the relegation border (last three).
    tables.push(n >= 7 ? [1, 3, ...Array(n - 7).fill(1), 3] : [2, ...Array(n - 4).fill(1), 2]);
    for (const [t, groups] of tables.entries()) {
      if (groups.reduce((a, b) => a + b, 0) !== n) continue;
      for (const up of counts) {
        for (const down of counts) {
          if (up + down > n) continue;
          const border = t === tables.length - 1 && [1, 1.5, 2].includes(up) && [1, 2, 2.5].includes(down);
          if (!border && rng() < 0.75) continue;
          out.push({ id: `n${n}-t${t}-u${up}-d${down}`, groups, up, down });
        }
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------- lineup

/** Board outcome ids of Portal64's ErgebnisAnzeige: 1 ½:½, 2 1:0, 3 0:1, 4 +:-, 5 -:+, 6 -:-. */
const R = { draw: 1, home: 2, away: 3, homeForfeit: 4, awayForfeit: 5, bothForfeit: 6 } as const;

function squad(base: number, size: number, guests: number[] = []): LineupCase["squads"]["home"] {
  return range(1, size).map((rank) => ({ person: base + rank, rank, guest: guests.includes(rank) }));
}

/**
 * A club's one squad list across its teams: entry i (rank i + 1) is a
 * regular of `layout[i]` (null = a substitute); persons base + rank.
 */
function clubList(base: number, layout: (number | null)[], guests: number[] = []): LineupCase["squads"]["home"] {
  return layout.map((teamNumber, i) => ({ person: base + i + 1, rank: i + 1, guest: guests.includes(i + 1), teamNumber }));
}

const regulars = (team: number, n = 8): number[] => Array(n).fill(team);
const subs = (n: number): null[] => Array(n).fill(null);
/** Teams I–III with eight regulars each (ranks 1–8, 9–16, 17–24), then four substitutes (25–28). */
const CLUB_LAYOUT = [...regulars(1), ...regulars(2), ...regulars(3), ...subs(4)];
/** A substitute ranked between team I and team II (rank 9): team II's regulars are 10–17, team III's 18–25. */
const CLUB_SUB_LAYOUT = [...regulars(1), null, ...regulars(2), ...regulars(3), ...subs(3)];

/**
 * The fielding team's Portal64 `Kader`. Portal64 keeps one squad per team
 * (`Kader.MFTID`, `Brettnr` 1..regulars + substitutes: `getKaderMitNamen`,
 * verbandsspezifisch/svw/mannschaft.php), not one per club. A club list
 * with team numbers becomes the team's Kader as the club would register
 * it: the entries that may play for team N — its own regulars, the
 * regulars of lower teams, the substitutes — in club-rank order, numbered
 * from 1. A regular of a higher team may not play for a lower one and is
 * not in it (`__getRang` then has no rank for him). Written here from that
 * rule, not from OpenPairing's `teamListPosition`, so the comparison checks
 * the latter.
 */
export function portal64Kader(list: LineupCase["squads"]["home"], team: number | null): { person: number; brettnr: number }[] {
  if (team === null) return list.map((s) => ({ person: s.person, brettnr: s.rank }));
  return list
    .filter((s) => s.teamNumber == null || s.teamNumber >= team)
    .sort((a, b) => a.rank - b.rank)
    .map((s, i) => ({ person: s.person, brettnr: i + 1 }));
}

/** Boards from two rank lists (null = seat empty) and results. */
function boardsOf(home: (number | null)[], away: (number | null)[], results: LineupCase["boards"][number]["result"][]): LineupCase["boards"] {
  return results.map((result, i) => ({
    home: home[i] === null ? null : 1000 + (home[i] as number),
    away: away[i] === null ? null : 2000 + (away[i] as number),
    result,
  }));
}

/** Crafted reports: each targets one rule (or its boundary); squad persons are 1000 + rank (home), 2000 + rank (away). */
export function lineupCases(): LineupCase[] {
  const H = squad(1000, 12);
  const A = squad(2000, 12);
  const ok8 = [1, 2, 3, 4, 5, 6, 7, 8];
  const played8 = [R.home, R.draw, R.away, R.home, R.draw, R.away, R.home, R.draw];
  const c = (id: string, note: string, boards: LineupCase["boards"], extra: Partial<LineupCase> = {}): LineupCase => ({
    id,
    note,
    squads: { home: H, away: A },
    boards,
    ...extra,
  });
  /** A case with club lists: `teams` = the fielding teams' numbers (null = the plain list H / A). */
  const club = (
    id: string,
    note: string,
    teams: { home: number | null; away: number | null },
    squads: LineupCase["squads"],
    boards: LineupCase["boards"],
    extra: Partial<LineupCase> = {},
  ): LineupCase => ({
    id,
    note,
    squads,
    teams,
    kader: { home: portal64Kader(squads.home, teams.home), away: portal64Kader(squads.away, teams.away) },
    boards,
    ...extra,
  });
  const CH = clubList(1000, CLUB_LAYOUT);
  const CA = clubList(2000, CLUB_LAYOUT);
  const CHS = clubList(1000, CLUB_SUB_LAYOUT);
  const empty = (set: number[]): LineupCase["boards"][number]["result"][] =>
    played8.map((r, i) => (set.includes(i + 1) ? R.awayForfeit : r));
  return [
    c("clean", "both teams in squad order, every board played", boardsOf(ok8, ok8, played8)),
    c("gaps-in-ranks", "ranks 1,2,4,5,7,9,10,11: ascending with gaps", boardsOf([1, 2, 4, 5, 7, 9, 10, 11], ok8, played8)),
    c("order-swapped-home", "home boards 2 and 3 swapped (ranks 1,3,2,…)", boardsOf([1, 3, 2, 4, 5, 6, 7, 8], ok8, played8)),
    c("order-swapped-away", "away boards 7 and 8 swapped", boardsOf(ok8, [1, 2, 3, 4, 5, 6, 8, 7], played8)),
    c("order-last-first", "home rank 8 on board 1, the rest moved down", boardsOf([8, 1, 2, 3, 4, 5, 6, 7], ok8, played8)),
    c("rank1-on-board2", "home rank 1 on board 2 (rank 2 on board 1)", boardsOf([2, 1, 3, 4, 5, 6, 7, 8], ok8, played8)),
    c("rank1-on-board3", "home rank 1 on board 3", boardsOf([2, 3, 1, 4, 5, 6, 7, 8], ok8, played8)),
    c("rank2-on-board8", "home rank 2 on board 8, ranks 3..9 above it", boardsOf([1, 3, 4, 5, 6, 7, 8, 2], ok8, played8)),
    c("substitutes-at-bottom", "home ranks 9 and 10 (substitutes) on boards 7 and 8", boardsOf([1, 2, 3, 4, 5, 6, 9, 10], ok8, played8)),
    c("not-in-squad", "home board 4 fielded a player missing from the squad", boardsOf([1, 2, 3, 99, 5, 6, 7, 8], ok8, played8)),
    c("empty-last", "home board 8 left empty, lost by forfeit", boardsOf([1, 2, 3, 4, 5, 6, 7, null], ok8, [...played8.slice(0, 7), R.awayForfeit])),
    c("empty-middle", "home board 4 left empty (forfeit), boards 5–8 staffed", boardsOf([1, 2, 3, null, 5, 6, 7, 8], ok8, [R.home, R.draw, R.away, R.awayForfeit, R.draw, R.away, R.home, R.draw])),
    c("empty-board1", "home board 1 left empty (forfeit), boards 2–8 staffed", boardsOf([null, 2, 3, 4, 5, 6, 7, 8], ok8, [R.awayForfeit, R.draw, R.away, R.home, R.draw, R.away, R.home, R.draw])),
    c("empty-away-middle", "away board 2 left empty (forfeit), boards 3–8 staffed", boardsOf(ok8, [1, null, 3, 4, 5, 6, 7, 8], [R.home, R.homeForfeit, R.away, R.home, R.draw, R.away, R.home, R.draw])),
    c("empty-not-forfeit", "home board 8 empty but scored as a played game (1:0)", boardsOf([1, 2, 3, 4, 5, 6, 7, null], ok8, played8)),
    c("empty-double-forfeit", "both seats of board 8 empty, -:-", boardsOf([1, 2, 3, 4, 5, 6, 7, null], [1, 2, 3, 4, 5, 6, 7, null], [...played8.slice(0, 7), R.bothForfeit])),
    c("named-forfeit", "both players named on board 5, home lost by forfeit (-:+)", boardsOf(ok8, ok8, [R.home, R.draw, R.away, R.home, R.awayForfeit, R.away, R.home, R.draw])),
    c("duplicate-home", "home rank 3 on boards 3 and 6", boardsOf([1, 2, 3, 4, 5, 3, 7, 8], ok8, played8)),
    c("duplicate-away", "away rank 5 on boards 5 and 8", boardsOf(ok8, [1, 2, 3, 4, 5, 6, 7, 5], played8)),
    c("guests-at-quota", "home fields its two guest players, quota 2", boardsOf(ok8, ok8, played8), {
      squads: { home: squad(1000, 12, [4, 6]), away: A },
      guestQuota: 2,
    }),
    c("guests-over-quota", "home fields three guest players, quota 2", boardsOf(ok8, ok8, played8), {
      squads: { home: squad(1000, 12, [4, 6, 8]), away: A },
      guestQuota: 2,
    }),
    c("guests-over-quota-away", "away fields two guest players, quota 1", boardsOf(ok8, ok8, played8), {
      squads: { home: H, away: squad(2000, 12, [1, 2]) },
      guestQuota: 1,
    }),
    c("guest-unused", "home has three guests in its squad, fields one, quota 1", boardsOf([1, 2, 3, 4, 5, 6, 7, 9], ok8, played8), {
      squads: { home: squad(1000, 12, [4, 10, 11]), away: A },
      guestQuota: 1,
    }),
    c("forfeits-below-cap", "home rank 2 forfeited twice before, cap 2, plays now", boardsOf(ok8, ok8, played8), {
      forfeitCap: 2,
      earlierForfeits: [{ side: "home", person: 1002, count: 2 }],
    }),
    c("forfeits-at-cap", "home rank 2 forfeited twice before, cap 2, forfeits again now", boardsOf(ok8, ok8, [R.home, R.awayForfeit, R.away, R.home, R.draw, R.away, R.home, R.draw]), {
      forfeitCap: 2,
      earlierForfeits: [{ side: "home", person: 1002, count: 2 }],
    }),
    c("forfeits-over-cap", "away rank 7 forfeited three times before, cap 2", boardsOf(ok8, ok8, played8), {
      forfeitCap: 2,
      earlierForfeits: [{ side: "away", person: 2007, count: 3 }],
    }),
    c("four-boards-clean", "4 boards, both teams in squad order", boardsOf([1, 2, 3, 4], [1, 2, 3, 4], [R.home, R.draw, R.away, R.draw])),
    c("four-boards-two-rules", "4 boards: home ranks 1,4,2 and board 4 empty but scored 1:0", boardsOf([1, 4, 2, null], [1, 2, 3, 4], [R.home, R.draw, R.away, R.home])),

    // Empty boards by position: which staffed boards follow the first gap.
    c("empty-two-gaps", "home boards 3 and 6 left empty (forfeits)", boardsOf([1, 2, null, 4, 5, null, 7, 8], ok8, empty([3, 6]))),
    c("empty-board2", "home board 2 left empty (forfeit), boards 3–8 staffed", boardsOf([1, null, 3, 4, 5, 6, 7, 8], ok8, empty([2]))),
    c("empty-middle-and-tail", "home boards 4, 7 and 8 left empty (forfeits)", boardsOf([1, 2, 3, null, 5, 6, null, null], ok8, empty([4, 7, 8]))),
    c("empty-board1-and-5", "home boards 1 and 5 left empty (forfeits)", boardsOf([null, 2, 3, 4, null, 6, 7, 8], ok8, empty([1, 5]))),

    // Guest players by count.
    c("guests-over-quota-by-two", "home fields four guest players, quota 2", boardsOf(ok8, ok8, played8), {
      squads: { home: squad(1000, 12, [2, 4, 6, 8]), away: A },
      guestQuota: 2,
    }),
    c("guest-on-two-boards", "home guest rank 4 on boards 4 and 6, guest rank 8 on board 8, quota 2", boardsOf([1, 2, 3, 4, 5, 4, 7, 8], ok8, played8), {
      squads: { home: squad(1000, 12, [4, 8]), away: A },
      guestQuota: 2,
    }),

    // Club lists with team numbers: the fielding team's list (Portal64: its Kader).
    club("team2-clean", "home = club team II, its regulars (club ranks 9–16) in order", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 10, 11, 12, 13, 14, 15, 16], ok8, played8)),
    club("team2-lower-regulars", "team II: regulars on boards 1–6, team III regulars (club ranks 17, 18) on 7–8", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 10, 11, 12, 13, 14, 17, 18], ok8, played8)),
    club("team2-substitutes-bottom", "team II: regulars on boards 1–6, substitutes (club ranks 25, 26) on 7–8", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 10, 11, 12, 13, 14, 25, 26], ok8, played8)),
    club("team2-one-below", "team II: club ranks 9,11,10,…: team-list place 2 on board 3 (one below)", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 11, 10, 12, 13, 14, 15, 16], ok8, played8)),
    club("team2-two-below", "team II: club ranks 9,11,12,10,…: team-list place 2 on board 4 (club rank 10 is not above board 4)", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 11, 12, 10, 13, 14, 15, 16], ok8, played8)),
    club("team2-place2-on-board8", "team II: club rank 10 (team-list place 2) on board 8, ranks 11–16 above it", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 11, 12, 13, 14, 15, 16, 10], ok8, played8)),
    club("team2-lower-regular-first", "team II: team III regular (club rank 17, team-list place 9) on board 1, ranks 9–15 below", { home: 2, away: null }, { home: CH, away: A }, boardsOf([17, 9, 10, 11, 12, 13, 14, 15], ok8, played8)),
    club("team3-too-high", "team III: club ranks 18,19,17,…: team-list place 1 on board 3", { home: 3, away: null }, { home: CH, away: A }, boardsOf([18, 19, 17, 20, 21, 22, 23, 24], ok8, played8)),
    club("team1-fields-lower", "team I: ranks 1–6, a team II regular (club rank 9) and a substitute (25) on 7–8", { home: 1, away: null }, { home: CH, away: A }, boardsOf([1, 2, 3, 4, 5, 6, 9, 25], ok8, played8)),
    club("team2-substitute-above-clean", "substitute at club rank 9 above team II's regulars (10–17); team II fields 10–17", { home: 2, away: null }, { home: CHS, away: A }, boardsOf([10, 11, 12, 13, 14, 15, 16, 17], ok8, played8)),
    club("team2-substitute-above-on-board8", "substitute at club rank 9 (team-list place 1) on board 8 of team II, 10–16 above", { home: 2, away: null }, { home: CHS, away: A }, boardsOf([10, 11, 12, 13, 14, 15, 16, 9], ok8, played8)),
    club("team2-higher-regular-board1", "team II fields a team I regular (club rank 3) on board 1, its regulars 9–15 below", { home: 2, away: null }, { home: CH, away: A }, boardsOf([3, 9, 10, 11, 12, 13, 14, 15], ok8, played8)),
    club("team2-higher-regular-board6", "team II fields a team I regular (club rank 2) on board 6", { home: 2, away: null }, { home: CH, away: A }, boardsOf([9, 10, 11, 12, 13, 2, 14, 15], ok8, played8)),
    club("team3-higher-regular", "team III fields a team II regular (club rank 16) on board 8", { home: 3, away: null }, { home: CH, away: A }, boardsOf([17, 18, 19, 20, 21, 22, 23, 16], ok8, played8)),
    club("away-team2-too-high", "away = club team II: club rank 11 (team-list place 3) on board 8", { home: null, away: 2 }, { home: H, away: CA }, boardsOf(ok8, [9, 10, 12, 13, 14, 15, 16, 11], played8)),
    club("both-club-teams-clean", "home = team III in order, away = team II with a substitute on board 8", { home: 3, away: 2 }, { home: CH, away: CA }, boardsOf([17, 18, 19, 20, 21, 22, 23, 24], [9, 10, 11, 12, 13, 14, 15, 25], played8)),
    club("team2-guests", "team II fields two guest players (club ranks 10, 12), quota 1", { home: 2, away: null }, { home: clubList(1000, CLUB_LAYOUT, [10, 12]), away: A }, boardsOf([9, 10, 11, 12, 13, 14, 15, 16], ok8, played8), {
      guestQuota: 1,
    }),
    ...guestLineupCases(H, A, ok8, played8),
    ...forfeitLineupCases(c, ok8, played8),
  ];
}

type Guests = NonNullable<LineupCase["guestRows"]>;

/**
 * Guests per match (`anzahlGastspieler`; league WTO port, phase 8 — the guest
 * family of feat/league-seasons, in this harness's shape): the Gastspieler
 * rows given one by one. A squad entry is a guest for OpenPairing exactly when
 * an own, current row names it (`withGuestRows`); the boards stay in squad
 * order so that only the guest rule speaks.
 */
function guestLineupCases(H: LineupCase["squads"]["home"], A: LineupCase["squads"]["away"], ok8: number[], played8: LineupCase["boards"][number]["result"][]): LineupCase[] {
  const own = (side: "home" | "away", person: number): Guests[number] => ({ side, person, club: "own", season: "current" });
  const g = (id: string, note: string, rows: Guests, quota: number, home: number[] = ok8, away: number[] = ok8): LineupCase =>
    withGuestRows({ id, note, squads: { home: H, away: A }, boards: boardsOf(home, away, played8), guestQuota: quota, guestRows: rows });
  const cases: LineupCase[] = [
    g("guests-row-other-club", "home: a guest row of another club (rank 4) and an own one (rank 6), quota 1", [
      { side: "home", person: 1004, club: "other", season: "current" },
      own("home", 1006),
    ], 1),
    g("guests-row-last-season", "home: last season's guest rows (ranks 2, 3) and an own current one (rank 5), quota 1", [
      { side: "home", person: 1002, club: "own", season: "previous" },
      { side: "home", person: 1003, club: "own", season: "previous" },
      own("home", 1005),
    ], 1),
    g("guests-row-twice", "home: one guest (rank 4) whose Gastspieler row is stored twice, quota 1", [own("home", 1004), own("home", 1004)], 1),
    g("guests-unseated", "home: guests on ranks 10 and 11, not fielded, quota 0", [own("home", 1010), own("home", 1011)], 0),
    g("guests-quota-zero", "home fields one guest (rank 3), quota 0", [own("home", 1003)], 0),
    g("guests-both-sides", "home fields two guests, away three, quota 2", [own("home", 1001), own("home", 1008), own("away", 2002), own("away", 2004), own("away", 2007)], 2),
  ];
  const rng = mulberry32(0x6a57);
  for (let n = 1; n <= 30; n++) {
    const rows: Guests = [];
    for (const side of ["home", "away"] as const) {
      const base = side === "home" ? 1000 : 2000;
      for (let rank = 1; rank <= 12; rank++) {
        const r = rng();
        if (r < 0.2) rows.push(own(side, base + rank));
        else if (r < 0.25) rows.push({ side, person: base + rank, club: "other", season: "current" });
        else if (r < 0.28) rows.push({ side, person: base + rank, club: "own", season: "previous" });
      }
    }
    if (rows.length > 0 && rng() < 0.15) rows.push({ ...rows[0] });
    const subs = rng() < 0.3;
    cases.push(
      g(`guests-random-${String(n).padStart(2, "0")}`, "seeded: Gastspieler rows of the own club, another club, last season", rows, 1 + Math.floor(rng() * 3), subs ? [1, 2, 3, 4, 5, 6, 9, 10] : ok8),
    );
  }
  return cases;
}

/** The squads' guest flags from the rows: an own, current Gastspieler row. */
function withGuestRows(c: LineupCase): LineupCase {
  const guest = (side: "home" | "away", person: number) =>
    (c.guestRows ?? []).some((r) => r.side === side && r.person === person && r.club === "own" && r.season === "current");
  return {
    ...c,
    squads: {
      home: c.squads.home.map((s) => ({ ...s, guest: guest("home", s.person) })),
      away: c.squads.away.map((s) => ({ ...s, guest: guest("away", s.person) })),
    },
  };
}

/**
 * Forfeits per player (`anzahlKampflose`; league WTO port, phase 8 — the
 * forfeit family of feat/league-seasons): earlier results of other outcomes,
 * forfeits against today's opponent, a double forfeit, the away side; and a
 * seeded batch of earlier histories with forfeits on this board.
 */
function forfeitLineupCases(
  c: (id: string, note: string, boards: LineupCase["boards"], extra?: Partial<LineupCase>) => LineupCase,
  ok8: number[],
  played8: LineupCase["boards"][number]["result"][],
): LineupCase[] {
  type F = NonNullable<LineupCase["earlierForfeits"]>[number];
  const at = (board: number, result: LineupCase["boards"][number]["result"]) => played8.map((r, i) => (i === board - 1 ? result : r));
  const cases: LineupCase[] = [
    c("forfeits-other-outcomes", "home rank 1: two forfeit wins, two wins, two losses before (no forfeit loss), cap 2", boardsOf(ok8, ok8, played8), {
      forfeitCap: 2,
      earlierForfeits: [
        { side: "home", person: 1001, count: 2, elobase: "+" },
        { side: "home", person: 1001, count: 2, elobase: "1" },
        { side: "home", person: 1001, count: 2, elobase: "0" },
      ],
    }),
    c("forfeits-against-current-opponent", "home rank 1: two forfeit losses against today's opponent (first leg), one against another team, cap 2", boardsOf(ok8, ok8, played8), {
      forfeitCap: 2,
      earlierForfeits: [
        { side: "home", person: 1001, count: 2, opponent: "current" },
        { side: "home", person: 1001, count: 1 },
      ],
    }),
    c("forfeits-earlier-only", "home rank 2: three forfeit losses before, plays now, cap 2", boardsOf(ok8, ok8, played8), {
      forfeitCap: 2,
      earlierForfeits: [{ side: "home", person: 1002, count: 3 }],
    }),
    c("forfeits-double-forfeit", "board 5 -:- with both players named, each with two forfeit losses before, cap 2", boardsOf(ok8, ok8, at(5, R.bothForfeit)), {
      forfeitCap: 2,
      earlierForfeits: [
        { side: "home", person: 1005, count: 2 },
        { side: "away", person: 2005, count: 2 },
      ],
    }),
    c("forfeits-away-one-before", "away rank 3: one forfeit loss before, loses by forfeit now (+:-), cap 2", boardsOf(ok8, ok8, at(3, R.homeForfeit)), {
      forfeitCap: 2,
      earlierForfeits: [{ side: "away", person: 2003, count: 1 }],
    }),
    c("forfeits-unseated", "home rank 8: three forfeit losses before, board 8 left empty (forfeit), cap 2", boardsOf([1, 2, 3, 4, 5, 6, 7, null], ok8, at(8, R.awayForfeit)), {
      forfeitCap: 2,
      earlierForfeits: [{ side: "home", person: 1008, count: 3 }],
    }),
  ];
  const rng = mulberry32(6616);
  const outcomes: NonNullable<F["elobase"]>[] = ["-", "-", "-", "+", "1", "0", "R"];
  for (let n = 1; n <= 30; n++) {
    const earlier: F[] = [];
    for (const side of ["home", "away"] as const) {
      for (const rank of ok8) {
        if (rng() < 0.7) continue;
        earlier.push({
          side,
          person: (side === "home" ? 1000 : 2000) + rank,
          count: 1 + Math.floor(rng() * 3),
          ...(rng() < 0.2 ? { opponent: "current" as const } : {}),
          elobase: outcomes[Math.floor(rng() * outcomes.length)],
        });
      }
    }
    const results = played8.map((r) => {
      const x = rng();
      return x < 0.08 ? R.homeForfeit : x < 0.16 ? R.awayForfeit : x < 0.19 ? R.bothForfeit : r;
    });
    cases.push(c(`forfeits-random-${String(n).padStart(2, "0")}`, "seeded: earlier results of the fielded players, forfeits on this board, cap 2", boardsOf(ok8, ok8, results), { forfeitCap: 2, earlierForfeits: earlier }));
  }
  return cases;
}

// -------------------------------------------------------------------- squad

/**
 * Team lists (`isKaderKonsistent`; league WTO port, phase 8 — the roster
 * family of feat/league-seasons): a team's Kader in board order, empty places
 * and repeated persons; sizes beyond 16 (SVW WTO § 12 (1) S. 2).
 */
export function squadCases(): SquadCase[] {
  const seq = (from: number, n: number) => range(from, from + n - 1);
  const cases: SquadCase[] = [
    { id: "squad-full", boards: 8, kader: seq(101, 12) },
    { id: "squad-exactly-boards", boards: 8, kader: seq(101, 8) },
    { id: "squad-short", boards: 8, kader: seq(101, 7) },
    { id: "squad-sixteen", boards: 8, kader: seq(101, 16) },
    { id: "squad-seventeen", boards: 8, kader: seq(101, 17) },
    { id: "squad-eighteen", boards: 8, kader: seq(101, 18) },
    { id: "squad-duplicate", boards: 8, kader: [...seq(101, 9), 103] },
    { id: "squad-duplicate-and-short", boards: 8, kader: [101, 102, 101, 103, 104, 105, 106, 107] },
    { id: "squad-empty-places", boards: 4, kader: [101, null, 102, 103, null, 104] },
    { id: "squad-empty-places-short", boards: 4, kader: [101, null, 102, null, 103] },
    { id: "squad-empty", boards: 8, kader: [] },
  ];
  const rng = mulberry32(1212);
  for (let n = 1; n <= 80; n++) {
    const boards = rng() < 0.7 ? 8 : 4 + Math.floor(rng() * 4);
    const size = Math.floor(rng() * 21);
    const kader: (number | null)[] = [];
    for (let i = 0; i < size; i++) {
      const r = rng();
      kader.push(r < 0.06 ? null : r < 0.14 && i > 0 ? 101 + Math.floor(rng() * i) : 101 + i);
    }
    cases.push({ id: `squad-random-${String(n).padStart(3, "0")}`, boards, kader });
  }
  return cases;
}

// ------------------------------------------------------------------- window

/**
 * The late-entry window (`isNachmeldungInTime`; SVW WTO § 12 (2) S. 6; the
 * window family of feat/league-seasons): a started league's match days
 * relative to now and OpenPairing's round statuses. Hours, never exactly on
 * the clock edge except the one case that pins "now is not after now".
 */
export function windowCases(): WindowCase[] {
  type Status = WindowCase["rounds"][number]["status"];
  const weekly = (total: number, played: number, status: (n: number) => Status): WindowCase["rounds"] =>
    range(1, total).map((n) => ({ round: n, offsetHours: ((n - played) * 7 - 3) * 24, status: status(n) }));
  const done = (played: number) => (n: number): Status => (n <= played ? "COMPLETED" : "PAIRED");
  const cases: WindowCase[] = [];
  for (let played = 1; played <= 9; played++) cases.push({ id: `window-9-played-${played}`, totalRounds: 9, rounds: weekly(9, played, done(played)) });
  const edit = (id: string, rounds: WindowCase["rounds"], at: number, offsetHours: number | null) => {
    const r = rounds.map((x) => ({ ...x }));
    r[at] = { ...r[at], offsetHours };
    cases.push({ id, totalRounds: 9, rounds: r });
  };
  edit("window-third-last-now", weekly(9, 7, done(6)), 6, 0);
  edit("window-third-last-in-an-hour", weekly(9, 7, done(6)), 6, 1);
  edit("window-third-last-an-hour-ago", weekly(9, 7, done(6)), 6, -1);
  cases.push({ id: "window-completed-early", totalRounds: 9, rounds: weekly(9, 6, done(7)) });
  cases.push({ id: "window-past-not-completed", totalRounds: 9, rounds: weekly(9, 8, done(5)) });
  cases.push({
    id: "window-undated-rounds",
    totalRounds: 9,
    rounds: weekly(9, 5, done(5)).map((r) => (r.round >= 8 ? { ...r, offsetHours: null } : r)),
  });
  cases.push({ id: "window-short-league", totalRounds: 3, rounds: weekly(3, 1, done(1)) });
  const rng = mulberry32(4404);
  for (let n = 1; n <= 80; n++) {
    const total = 3 + Math.floor(rng() * 9);
    let t = -Math.floor(rng() * total) * 7 * 24;
    const rounds: WindowCase["rounds"] = [];
    for (let r = 1; r <= total; r++) {
      t += (1 + Math.floor(rng() * 14)) * 24 + Math.floor(rng() * 13) - 6;
      if (t === 0) t = 1;
      const past = t < 0;
      const x = rng();
      const status: Status = past ? (x < 0.8 ? "COMPLETED" : "PAIRED") : x < 0.12 ? "COMPLETED" : x < 0.9 ? "PAIRED" : null;
      rounds.push({ round: r, offsetHours: rng() < 0.04 ? null : t, status });
    }
    // A league is paired from round 1: the window applies once round 1 exists.
    if (rounds[0].status === null) rounds[0].status = "PAIRED";
    cases.push({ id: `window-random-${String(n).padStart(3, "0")}`, totalRounds: total, rounds });
  }
  return cases;
}

// --------------------------------------------------------------- relegation

/**
 * Relegation counts (`getAnzAbsteiger`; SVW WTO § 11 (1)–(3); the relegation
 * family of feat/league-seasons): a chain of two to four single leagues, each
 * with a target size (most) or a fixed count, some withdrawn teams, an
 * optional ceiling, teams from outside into the top league. Portal64's Extra
 * is derived the way an SVW league is configured there (`RelegationLeague`).
 */
export function relegationCases(): RelegationCase[] {
  const rng = mulberry32(1313);
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const cases: RelegationCase[] = [];
  for (let n = 1; n <= 120; n++) {
    const levels = int(2, 4);
    const raw: Omit<RelegationLeague, "teams" | "extra">[] = [];
    for (let level = 1; level <= levels; level++) {
      const active = int(6, 12);
      const fixed = rng() < 0.15;
      raw.push({
        id: `L${level}`,
        level,
        active,
        withdrawn: rng() < 0.8 ? 0 : int(1, 2),
        promotionSlots: Math.min(active, level === 1 ? int(0, 2) : int(1, 3)),
        targetSize: fixed ? null : Math.max(4, active + int(-2, 2)),
        relegationSlots: 0,
        relegationMax: !fixed && rng() < 0.2 ? int(1, 4) : null,
        externalIn: level === 1 && rng() < 0.25 ? int(1, 2) : 0,
      });
    }
    // The nominal relegation places: a fixed count, else the promotions of the
    // league below (the bottom league: those of the class below the system).
    const outsideUp = int(0, 2);
    raw.forEach((l, i) => {
      const below = raw[i + 1]?.promotionSlots ?? outsideUp;
      l.relegationSlots = l.targetSize === null ? int(0, 3) : below;
    });
    const leagues: RelegationLeague[] = raw.map((l) => ({
      ...l,
      teams: l.active + l.withdrawn,
      extra: {
        cntUp: l.promotionSlots,
        cntUpFirm: 0,
        cntDown: l.relegationSlots,
        cntDownFirm: l.targetSize === null ? 1 : 0,
        cntSize: l.targetSize ?? l.active + l.withdrawn,
      },
    }));
    cases.push({ id: `relegation-${String(n).padStart(3, "0")}`, maxDown: 8, leagues });
  }
  return cases;
}

// ---------------------------------------------------------------- deduction

/** The sort configuration the deduction golden is recorded under (Portal64's deduction does not depend on it). */
export const DEDUCTION_CONFIGS: StandingsConfig[] = [STANDINGS_CONFIGS[0]];

/**
 * SVW WTO § 15 (6) (`checkByes` / `subtractPoints`; the forfeit-deduction
 * family of feat/league-seasons): finished single round robins with one to
 * three matches won by forfeit at every board, mostly kept when a forfeit
 * winner has a team below it level on match points within the deductible
 * board points; a batch where that team is more than four places below.
 */
export function deductionCases(): OracleSeason[] {
  const out: OracleSeason[] = [];
  const build = (rng: () => number, teams: number, boards: number, drawRate: number, forfeits: number, playedBoards?: () => string): OracleSeason => {
    const schedule = generateRoundRobinSchedule(teams, 1);
    const board = () => {
      const x = rng();
      return x < drawRate ? "=" : x < drawRate + (1 - drawRate) / 2 ? "1" : "0";
    };
    const rounds = schedule.map((r) => ({
      round: r.roundNumber,
      matches: r.pairings.map((p) => ({ home: p.home, away: p.away as number | null, boards: (playedBoards ?? (() => Array.from({ length: boards }, board).join("")))() as string | null })),
    }));
    const all = rounds.flatMap((r) => r.matches).filter((m) => m.away !== null && m.home !== 0 && m.away !== 0);
    for (let k = 0; k < forfeits; k++) {
      const m = all[Math.floor(rng() * all.length)];
      m.boards = (rng() < 0.5 ? "+" : "-").repeat(boards);
    }
    return { id: "", teams, boards, cycles: 1, withdrawn: [], penalties: [], up: Math.floor(rng() * 3), down: Math.floor(rng() * 4), rounds };
  };
  const table = (s: OracleSeason) => {
    const t = new Map(range(1, s.teams).map((n) => [n, { n, mp: 0, bp: 0 }]));
    const pts = (c: string) => (c === "1" || c === "+" ? 1 : c === "=" ? 0.5 : 0);
    for (const r of s.rounds)
      for (const m of r.matches) {
        if (m.away === null || m.boards === null) continue;
        const h = [...m.boards].reduce((a, c) => a + pts(c), 0);
        const a = m.boards.length - h;
        t.get(m.home)!.bp += h;
        t.get(m.away)!.bp += a;
        t.get(m.home)!.mp += h > a ? 2 : h === a ? 1 : 0;
        t.get(m.away)!.mp += a > h ? 2 : h === a ? 1 : 0;
      }
    return [...t.values()].sort((x, y) => y.mp - x.mp || y.bp - x.bp || x.n - y.n);
  };
  const winners = (s: OracleSeason) =>
    s.rounds.flatMap((r) => r.matches).flatMap((m) => (m.boards && /^\+*$/.test(m.boards) ? [m.home] : m.boards && /^-*$/.test(m.boards) ? [m.away as number] : []));
  const rivalWithin = (s: OracleSeason, minGap: number) => {
    const t = table(s);
    const w = winners(s);
    const cap = s.boards / 2 - 0.5;
    return w.some((team) => {
      const i = t.findIndex((r) => r.n === team);
      const d = cap * w.filter((x) => x === team).length;
      return t.some((r, j) => j > i + minGap && r.mp === t[i].mp && r.bp < t[i].bp && r.bp + d >= t[i].bp);
    });
  };
  const rng = mulberry32(1515);
  while (out.length < 120) {
    const teams = [6, 8, 8, 10][Math.floor(rng() * 4)];
    const boards = rng() < 0.5 ? 8 : 4;
    const s = build(rng, teams, boards, [0.3, 0.5, 0.7][Math.floor(rng() * 3)], 1 + Math.floor(rng() * 3));
    if (!(rng() < (rivalWithin(s, 0) ? 0.95 : 0.2))) continue;
    out.push({ ...s, id: `deduction-${String(out.length + 1).padStart(3, "0")}` });
  }
  const far = mulberry32(1516);
  let kept = 0;
  while (kept < 20) {
    const drawn = () => {
      const b = ["1", "0", "=", "="];
      for (let i = b.length - 1; i > 0; i--) {
        const j = Math.floor(far() * (i + 1));
        [b[i], b[j]] = [b[j], b[i]];
      }
      return b.join("");
    };
    const s = build(far, 10, 4, 0.5, 1 + Math.floor(far() * 2), () => (far() < 0.6 ? drawn() : Array.from({ length: 4 }, () => (far() < 0.5 ? "=" : far() < 0.5 ? "1" : "0")).join("")));
    if (!rivalWithin(s, 4)) continue;
    kept++;
    out.push({ ...s, id: `deduction-far-${String(kept).padStart(3, "0")}` });
  }
  return out;
}

// ------------------------------------------------------- inputs and hash

/**
 * An oracle's inputs as its golden records them: one `{ id, input }` per case
 * (the standings: per season) and, for the standings, the sort
 * configurations. `run.ts` records exactly these; `inputsHash` of them is the
 * golden's `meta.inputsSha256` (final review M7).
 */
export interface GoldenInputs {
  cases: { id: string; input: unknown }[];
  configs?: StandingsConfig[];
}

/** What the generator produces now for `oracle`. */
export function goldenInputs(oracle: OracleName): GoldenInputs {
  switch (oracle) {
    case "pairing":
      return { cases: pairingCases().map((c) => ({ id: c.id, input: { teams: c.teams, mode: c.mode } })) };
    case "marker":
      return { cases: markerCases().map((c) => ({ id: c.id, input: { groups: c.groups, up: c.up, down: c.down } })) };
    case "standings":
      return { cases: seasons().map((s) => ({ id: s.id, input: s })), configs: STANDINGS_CONFIGS };
    case "lineup":
      return { cases: lineupCases().map((c) => ({ id: c.id, input: c })) };
    case "squad":
      return { cases: squadCases().map((c) => ({ id: c.id, input: c })) };
    case "window":
      return { cases: windowCases().map((c) => ({ id: c.id, input: c })) };
    case "relegation":
      return { cases: relegationCases().map((c) => ({ id: c.id, input: c })) };
    case "deduction":
      return { cases: deductionCases().map((s) => ({ id: s.id, input: s })), configs: DEDUCTION_CONFIGS };
  }
}

/** The inputs a recorded golden holds (its cases' / seasons' `{ id, input }`, the standings' configurations). */
export function recordedInputs(golden: { cases?: { id: string; input: unknown }[]; seasons?: { id: string; input: unknown }[]; configs?: StandingsConfig[] }): GoldenInputs {
  const list = golden.cases ?? golden.seasons ?? [];
  return { cases: list.map(({ id, input }) => ({ id, input })), ...(golden.configs ? { configs: golden.configs } : {}) };
}

/** JSON with every object's keys sorted: the same text for the same data, whatever the key order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v,
  );
}

/** SHA-256 (hex) of the inputs' canonical JSON: `meta.inputsSha256` of a golden. */
export function inputsHash(inputs: GoldenInputs): string {
  return createHash("sha256").update(canonicalJson(inputs)).digest("hex");
}

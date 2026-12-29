/**
 * Differential test against the Portal64 oracle (docs/plans/team-leagues-diff-findings.md,
 * "Portal64 oracle", P15–P17): crafted team-match reports → the rules Portal64's
 * result-report observers (includes/ergebnis/observer/*.php) find violated,
 * recorded in `fixtures/real/portal64/lineups.json` by
 * scripts/portal64-oracle/run.ts (shape: `_portal64-lineup.ts`).
 *
 * Phase 4 of docs/plans/team-leagues.md wires every recorded case to the
 * lineup rules (`src/lib/league/lineup-rules.ts`, `checkMatchLineups`) with
 * every rule switched on and the case's own values (guest quota, forfeit
 * cap, earlier forfeits, the fielding team's number and the club list's team
 * numbers), and compares rule by rule and side by side:
 *   - board order, empty seat not a forfeit, a player on two boards: the
 *     boards named;
 *   - too high: the boards and, per board, the place in the team's list
 *     (Portal64's Kader rank in the message, OpenPairing's
 *     `teamListPosition`);
 *   - forfeit cap: the boards and, per board, the forfeits counted;
 *   - guest quota: the guest players counted;
 *   - empty board not last: the staffed boards after the first gap
 *     (Portal64 reports one message, naming no board, per staffed board
 *     after its first gap — so k messages are the side's last k staffed
 *     boards; OpenPairing names each empty board above the last staffed one,
 *     so its first gap is the lowest board named).
 * OpenPairing's own rules Portal64 has no observer for (players outside the
 * squad, a regular of a higher team, approval, validity, …) are compared as
 * "Portal64: silent".
 *
 * A difference is judged against the written regulation, not assumed to be
 * OpenPairing's error: each is listed in `expectations.json`
 * (`knownDifferences`, case → rules, with the finding). An unlisted
 * difference fails, and so does a listed one that vanished.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { duplicateLineupPlayer, findBoardOrderViolations } from "../check-order";
import {
  LINEUP_RULES,
  checkMatchLineups,
  lineupRuleSettings,
  type BoardOutcome,
  type CrossTeamFacts,
  type LineupRule,
  type LineupSideInput,
  type LineupViolation as OpViolation,
  type SquadFacts,
} from "@/lib/league/lineup-rules";
import type { LineupBoard, LineupCase, LineupGolden, LineupRule as P64Rule } from "./_portal64-lineup";

const DIR = join(__dirname, "fixtures/real/portal64");
const golden = JSON.parse(readFileSync(join(DIR, "lineups.json"), "utf8")) as LineupGolden;
const expectations = JSON.parse(readFileSync(join(DIR, "expectations.json"), "utf8")) as {
  knownDifferences: Record<string, { finding: string; rules: LineupRule[]; why: string }>;
};

const P64_RULES: P64Rule[] = ["boardOrder", "tooHigh", "emptyNotLast", "emptyNotForfeit", "duplicate", "duplicateBoards", "guestQuota", "forfeitCap"];
const SIDES = ["home", "away"] as const;

/** Portal64's observer → OpenPairing's rule. Both duplicate observers are `duplicate`. */
const RULE_OF: Record<P64Rule, LineupRule> = {
  boardOrder: "boardOrder",
  tooHigh: "tooHigh",
  emptyNotLast: "emptyNotLast",
  emptyNotForfeit: "emptyNotForfeit",
  duplicate: "duplicate",
  duplicateBoards: "duplicate",
  guestQuota: "guestQuota",
  forfeitCap: "forfeitCap",
};

/** Portal64's outcome ids (ErgebnisAnzeige) → which side lost by forfeit. */
function outcomeOf(result: LineupBoard["result"]): BoardOutcome {
  return { homeForfeit: result === 5 || result === 6, awayForfeit: result === 4 || result === 6 };
}

/**
 * The squad facts of a side. League WTO port, phase 2: a team plays from its
 * team list only (SVW WTO § 12 (1) / (3)) — Portal64's Kader of the fielding
 * team is that list: its members who are not regulars of the team (a lower
 * team's regulars, the club's substitutes) are entered as the team's reserves,
 * in the Kader's order. A player outside the Kader (a higher team's regular)
 * is on no list of the team.
 */
function squadFacts(c: LineupCase, side: (typeof SIDES)[number]): SquadFacts[] {
  const team = c.teams?.[side] ?? null;
  const kaderPlace = new Map((c.kader?.[side] ?? []).map((k) => [k.person, k.brettnr]));
  return c.squads[side].map((s) => {
    const reserve = team !== null && s.teamNumber !== team && kaderPlace.has(s.person);
    return {
      entryId: `p${s.person}`,
      rank: s.rank,
      teamNumber: s.teamNumber ?? null,
      reserveTeamNumber: reserve ? team : null,
      reserveRank: reserve ? kaderPlace.get(s.person)! : null,
      isGuest: s.guest === true,
      status: "APPROVED" as const,
      validFrom: null,
      validUntil: null,
    };
  });
}

function sideInput(c: LineupCase, side: (typeof SIDES)[number]): LineupSideInput {
  const squad = squadFacts(c, side);
  const byId = new Map(squad.map((s) => [s.entryId, s]));
  return {
    side,
    teamNumber: c.teams?.[side] ?? null,
    squad,
    seats: c.boards.flatMap((b, i) =>
      b[side] === null ? [] : [{ board: i + 1, person: `p${b[side]}`, squad: byId.get(`p${b[side]}`) ?? null }],
    ),
  };
}

/**
 * The player's earlier forfeit losses for the team (Portal64's Elobase "-"),
 * against any opponent — today's included (SVW WTO § 14 (3) Satz 4 names
 * none: finding P24).
 */
function earlierForfeitLosses(c: LineupCase): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of c.earlierForfeits ?? []) {
    if ((e.elobase ?? "-") !== "-") continue;
    out.set(`p${e.person}`, (out.get(`p${e.person}`) ?? 0) + e.count);
  }
  return out;
}

/** OpenPairing's answer to a recorded case. */
function openPairing(c: LineupCase): OpViolation[] {
  const settings = lineupRuleSettings({
    forfeitCap: c.forfeitCap ?? null,
    guestsPerMatch: c.guestQuota ?? null,
    lockInAppearances: null,
  });
  const cross: CrossTeamFacts = {
    scope: "season",
    earlierForfeits: earlierForfeitLosses(c),
    appearances: new Map(),
    nominations: new Map(),
    sameDayMatches: new Map(),
  };
  return checkMatchLineups(
    {
      boardCount: c.boards.length,
      matchDate: null,
      home: sideInput(c, "home"),
      away: sideInput(c, "away"),
      outcomes: new Map(c.boards.map((b, i) => [i + 1, outcomeOf(b.result)])),
    },
    settings,
    cross,
  );
}

type Key = string;
const key = (rule: LineupRule, side: string | null) => `${rule}|${side ?? "-"}`;

/**
 * One piece of a rule's answer for a side: a board ("4"), a board with its
 * value ("4@2": too high on board 4 at team-list place 2; "2#3": board 2,
 * three forfeits), a count ("count 3"); null = the rule fires, naming nothing.
 */
interface Item {
  rule: LineupRule;
  side: string | null;
  item: string | null;
}

/** Rule × side → its items (sorted, unique). */
function collect(items: Item[]): Map<Key, string> {
  const acc = new Map<Key, Set<string>>();
  for (const r of items) {
    const k = key(r.rule, r.side);
    const set = acc.get(k) ?? new Set<string>();
    if (r.item !== null) set.add(r.item);
    acc.set(k, set);
  }
  return new Map([...acc].map(([k, set]) => [k, JSON.stringify([...set].sort((a, b) => a.localeCompare(b, "en", { numeric: true })))]));
}

const staffedBoards = (c: LineupCase, side: (typeof SIDES)[number]): number[] =>
  c.boards.flatMap((b, i) => (b[side] === null ? [] : [i + 1]));

const boardItems = (boards: number[]): (string | null)[] => (boards.length === 0 ? [null] : boards.map(String));

function portal64Of(entry: LineupGolden["cases"][number]): Map<Key, string> {
  const items: Item[] = [];
  const gapMessages = new Map<(typeof SIDES)[number], number>();
  for (const v of entry.output.violations) {
    const rule = RULE_OF[v.rule];
    const boards = v.board === null ? [] : Array.isArray(v.board) ? v.board : [v.board];
    if (rule === "emptyNotLast") {
      const side = v.side as (typeof SIDES)[number];
      gapMessages.set(side, (gapMessages.get(side) ?? 0) + 1);
    } else if (rule === "tooHigh") {
      items.push({ rule, side: v.side, item: `${v.board}@${v.rank ?? "-"}` });
    } else if (rule === "forfeitCap") {
      items.push({ rule, side: v.side, item: `${v.board}#${v.count}` });
    } else if (rule === "guestQuota") {
      items.push({ rule, side: v.side, item: `count ${v.count}` });
    } else {
      for (const item of boardItems(boards)) items.push({ rule, side: v.side, item });
    }
  }
  // isEntfaelltZuletzt: one message per staffed board after the first gap = the last k staffed boards.
  for (const [side, k] of gapMessages) {
    for (const b of staffedBoards(entry.input, side).slice(-k)) items.push({ rule: "emptyNotLast", side, item: String(b) });
  }
  return collect(items);
}

function openPairingOf(c: LineupCase): Map<Key, string> {
  const items: Item[] = [];
  const firstGap = new Map<(typeof SIDES)[number], number>();
  for (const v of openPairing(c)) {
    const rule = v.rule;
    if (rule === "emptyNotLast") {
      const side = v.side as (typeof SIDES)[number];
      firstGap.set(side, Math.min(firstGap.get(side) ?? Infinity, v.board!));
    } else if (rule === "tooHigh") {
      items.push({ rule, side: v.side, item: `${v.board}@${v.params?.position ?? "-"}` });
    } else if (rule === "forfeitCap") {
      items.push({ rule, side: v.side, item: `${v.board}#${v.params?.count}` });
    } else if (rule === "guestQuota") {
      items.push({ rule, side: v.side, item: `count ${v.params?.count}` });
    } else {
      for (const item of boardItems(v.boards ?? (v.board === null ? [] : [v.board]))) items.push({ rule, side: v.side, item });
    }
  }
  // The staffed boards after the lowest empty board named.
  for (const [side, gap] of firstGap) {
    for (const b of staffedBoards(c, side).filter((b) => b > gap)) items.push({ rule: "emptyNotLast", side, item: String(b) });
  }
  return collect(items);
}

/** The rules (any side) where the two answers differ. */
function differingRules(entry: LineupGolden["cases"][number]): LineupRule[] {
  const p = portal64Of(entry);
  const o = openPairingOf(entry.input);
  const keys = new Set([...p.keys(), ...o.keys()]);
  const rules = new Set<LineupRule>();
  for (const k of keys) if (p.get(k) !== o.get(k)) rules.add(k.split("|")[0] as LineupRule);
  return [...rules].sort();
}

describe("Portal64 lineup oracle (result-report observers)", () => {
  it("the golden: known rules and sides, one case per id, the shape Phase 4 consumes", () => {
    expect(golden.meta.oracle).toBe("lineup");
    expect(new Set(golden.cases.map((c) => c.id)).size).toBe(golden.cases.length);
    for (const c of golden.cases) {
      expect(c.input.id).toBe(c.id);
      for (const v of c.output.violations) {
        expect(P64_RULES, c.id).toContain(v.rule);
        expect([null, ...SIDES], c.id).toContain(v.side);
      }
    }
    // Every rule is exercised by some case, and some cases are clean.
    const seen = new Set(golden.cases.flatMap((c) => c.output.violations.map((v) => v.rule)));
    expect([...seen].sort()).toEqual([...P64_RULES].sort());
    expect(golden.cases.filter((c) => c.output.violations.length === 0).length).toBeGreaterThan(5);
    // The values compared beside the boards are recorded.
    for (const c of golden.cases) {
      for (const v of c.output.violations) {
        if (v.rule === "tooHigh") expect(v, c.id).toHaveProperty("rank");
        if (v.rule === "guestQuota" || v.rule === "forfeitCap") expect(typeof v.count, c.id).toBe("number");
      }
    }
  });

  it("club lists: team numbers exercise the team-list place and a higher team's regular", () => {
    const club = golden.cases.filter((c) => c.input.teams);
    expect(club.length).toBeGreaterThan(10);
    for (const c of club) {
      expect(c.input.kader, c.id).toBeDefined();
      expect(c.input.squads.home.some((s) => s.teamNumber != null) || c.input.squads.away.some((s) => s.teamNumber != null), c.id).toBe(true);
    }
    // Portal64 names a Kader rank other than the club rank: the place in the team's list, not the club's.
    const placeNotClubRank = club.some((c) =>
      c.output.violations.some((v) => {
        if (v.rule !== "tooHigh" || v.side === null || typeof v.board !== "number" || v.rank == null) return false;
        const person = c.input.boards[v.board - 1][v.side];
        return c.input.squads[v.side].find((s) => s.person === person)?.rank !== v.rank;
      }),
    );
    expect(placeNotClubRank).toBe(true);
    expect(club.some((c) => openPairing(c.input).some((v) => v.rule === "teamList"))).toBe(true);
  });

  it("isSpielerDoppelt and breakOnDoppeleinsatz always come together", () => {
    for (const c of golden.cases) {
      for (const side of SIDES) {
        const rules = c.output.violations.filter((v) => v.side === side).map((v) => v.rule);
        expect(rules.includes("duplicate"), `${c.id} ${side}`).toBe(rules.includes("duplicateBoards"));
      }
    }
  });

  it("the lineup rules agree with Portal64 rule by rule, except the listed differences", () => {
    const actual: Record<string, LineupRule[]> = {};
    for (const entry of golden.cases) {
      const d = differingRules(entry);
      if (d.length > 0) actual[entry.id] = d;
    }
    const listed = Object.fromEntries(
      Object.entries(expectations.knownDifferences).map(([id, k]) => [id, [...k.rules].sort()]),
    );
    expect(actual).toEqual(listed);
    for (const k of Object.values(expectations.knownDifferences)) {
      expect(k.finding).toMatch(/^P(1[5-9]|2[0-9])$/);
      for (const r of k.rules) expect(LINEUP_RULES).toContain(r);
    }
  });

  it("agreements: every case not listed gives the same rules, sides and boards", () => {
    const agreeing = golden.cases.filter((c) => !(c.id in expectations.knownDifferences));
    expect(agreeing.length).toBe(golden.cases.length - Object.keys(expectations.knownDifferences).length);
    for (const entry of agreeing) {
      expect(Object.fromEntries(openPairingOf(entry.input)), entry.id).toEqual(Object.fromEntries(portal64Of(entry)));
    }
  });

  it("the older pure counterparts still agree where they apply (rating order, first duplicate)", () => {
    // The rating order is the club rank; a team list since the WTO port is not
    // (its reserves follow its regulars): the cases whose board order differs
    // from Portal64 for that reason are left out of the rating comparison.
    const listOrder = new Set(
      Object.entries(expectations.knownDifferences)
        .filter(([, k]) => k.rules.includes("boardOrder") && k.rules.some((r) => r === "teamList" || r === "tooHigh") && !k.rules.includes("notInSquad"))
        .map(([id]) => id),
    );
    for (const entry of golden.cases) {
      for (const side of SIDES) {
        const c = entry.input;
        const rank = new Map(c.squads[side].map((s) => [s.person, s.rank]));
        const members = c.boards
          .map((b, i) => ({ person: b[side], boardNumber: i + 1 }))
          .filter((b): b is { person: number; boardNumber: number } => b.person !== null && rank.has(b.person))
          .map((b) => ({ boardNumber: b.boardNumber, player: { ratingNational: 3000 - 10 * rank.get(b.person)!, ratingInternational: 0 } }));
        const byRating = findBoardOrderViolations([{ id: side, name: side, members }], "NATIONAL_RATING").length > 0;
        const op = openPairing(c).some((v) => v.rule === "boardOrder" && v.side === side);
        if (!listOrder.has(entry.id)) expect(byRating, `${entry.id} ${side}`).toBe(op);
        const dup = duplicateLineupPlayer(c.boards.flatMap((b, i) => (b[side] === null ? [] : [{ playerId: String(b[side]), boardNumber: i + 1 }])));
        const p64 = entry.output.violations.find((v) => v.rule === "duplicateBoards" && v.side === side)?.board ?? null;
        expect(dup?.boards ?? null, `${entry.id} ${side}`).toEqual(p64);
      }
    }
  });
});

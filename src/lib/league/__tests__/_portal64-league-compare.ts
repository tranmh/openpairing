/**
 * OpenPairing's answers to the league-rule goldens of the Portal64 oracle
 * (`_portal64-league.ts`), each through the production function the rule
 * lives in — no emulation of Portal64. The tests compare these with the
 * recorded Portal64 answers; every difference is a named waiver in
 * `fixtures/real/portal64/expectations.json`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tooFewRegulars, squadListViolations, type SeasonTeam, type TeamListEntry } from "../team-lists";
import { WTO_SQUAD_RULES } from "../squad-rules";
import { squadChangeWindow } from "../squad-window";
import { planSeasonRollover, type RolloverDivisionInput } from "../rollover";
import { isSamePerson } from "@/lib/event/moved-out";
import { CHAINS, openPairingTable, SVW_SETTINGS, teamNumber } from "@/lib/tiebreak/__tests__/_portal64-standings";
import type { DeductionAnswer, DeductionCase, OracleGolden, RelegationAnswer, RelegationCase, SquadAnswer, SquadCase, WindowCase } from "./_portal64-league";

const DIR = join(__dirname, "fixtures/real/portal64");

export function readGolden<I, O>(file: string): OracleGolden<I, O> {
  return JSON.parse(readFileSync(join(DIR, file), "utf8"));
}

export interface Waiver {
  finding: string;
  /** The difference's category (one reason per category in `categories`). */
  category: string;
}

export interface LeagueExpectations {
  source: string;
  categories: Record<string, { finding: string; why: string }>;
  knownDifferences: Record<string, Record<string, Waiver>>;
}

export function readExpectations(): LeagueExpectations {
  return JSON.parse(readFileSync(join(DIR, "expectations.json"), "utf8"));
}

// -------------------------------------------------------------------- squad

/** OpenPairing's verdict on a Kader: `duplicate` (one person twice: the squad writer's refusal), `short`, `tooLong`. */
export function openPairingSquad(c: SquadCase): ("duplicate" | "short" | "tooLong")[] {
  const persons = c.kader.filter((p): p is number => p !== null);
  const entry = (person: number, i: number): TeamListEntry => ({
    id: `e${i}`,
    leagueClubId: "C",
    rank: i + 1,
    name: `Player ${person}`,
    teamNumber: 1,
    reserveTeamNumber: null,
    reserveRank: null,
    isGuest: false,
    status: "APPROVED",
    birthDate: null,
    fideId: String(person),
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    email: null,
    ratingNational: 0,
    ratingInternational: 0,
  });
  // The squad writer refuses an entry whose person is on the list already
  // (`samePersonOnList`, by the same identity rule `isSamePerson`): the list
  // holds each person once.
  const all = persons.map(entry);
  const duplicate = all.some((e, i) => all.slice(0, i).some((o) => isSamePerson({ ...o, userId: null }, { ...e, userId: null })));
  const entries = all.filter((e, i) => !all.slice(0, i).some((o) => isSamePerson({ ...o, userId: null }, { ...e, userId: null })));
  const team: SeasonTeam = {
    teamId: "t1",
    name: "C I",
    leagueClubId: "C",
    secondLeagueClubId: null,
    clubTeamNumber: 1,
    tournamentId: "d",
    divisionName: "D",
    leagueLevel: 1,
    boardCount: c.boards,
    rules: WTO_SQUAD_RULES,
  };
  const violations = squadListViolations({ entries, teams: [team], seasonEndYear: null, clubIds: new Set(["C"]), entryIds: new Set(entries.map((e) => e.id)) });
  const out: ("duplicate" | "short" | "tooLong")[] = [];
  if (duplicate) out.push("duplicate");
  if (tooFewRegulars(entries, team)) out.push("short");
  if (violations.some((v) => v.code === "SQUAD_LIST_TOO_LONG")) out.push("tooLong");
  return out;
}

export function portal64Squad(o: SquadAnswer): string[] {
  return [...o.problems];
}

// ------------------------------------------------------------------- window

/** The oracle ran the cases against the database's clock; OpenPairing's are relative to a fixed now. */
const NOW = new Date("2026-03-01T12:00:00Z");

/** OpenPairing's change window (SVW WTO § 12 (2) S. 6: until the third-last round) for a started division. */
export function openPairingWindow(c: WindowCase): boolean {
  const rounds = c.rounds.filter((r) => r.status !== null).map((r) => ({ roundNumber: r.round, status: r.status as string }));
  const schedule = c.rounds
    .filter((r) => r.offsetHours !== null)
    .map((r) => ({ roundNumber: r.round, dateTime: new Date(NOW.getTime() + (r.offsetHours as number) * 3600_000) }));
  return squadChangeWindow(WTO_SQUAD_RULES.changeWindow, { totalRounds: c.totalRounds, rounds, schedule }, NOW).open;
}

/**
 * Why OpenPairing's window and Portal64's differ in a case: `completed-early`
 * (a round completed before its match day: played for OpenPairing, a match
 * day still to come for Portal64), `undated` (a round without a match day:
 * still to be played for OpenPairing, no Spieltag row for Portal64).
 */
export function windowCategory(c: WindowCase): string {
  const tags: string[] = [];
  if (c.rounds.some((r) => r.status === "COMPLETED" && r.offsetHours !== null && r.offsetHours > 0)) tags.push("completed-early");
  if (c.rounds.some((r) => r.offsetHours === null && r.status !== "COMPLETED")) tags.push("undated");
  return tags.length > 0 ? tags.join("+") : "unexplained";
}

// --------------------------------------------------------------- relegation

export interface RelegationVerdict {
  /**
   * Per league: the teams coming down from above (OpenPairing's planner, or
   * the teams from outside into the top league), OpenPairing's teams going
   * down, Portal64's count at that number, and the reason they differ.
   */
  leagues: Record<string, { down: number; openPairing: number; portal64: number; category: string }>;
  refusals: string[];
}

/**
 * OpenPairing's planner over the chain; per league the teams it relegates
 * beside Portal64's count at the same number coming down. A difference is
 * explained by retracing, from Portal64's count, the steps where the
 * planner's rule differs (SVW WTO § 11), each a tag of the category:
 * `promotions` (fewer teams moved up than the places), `withdrawn-arrival`
 * (a withdrawn team relegated into the league plays as one more, § 11 (3)
 * S. 2), `below-season` (Portal64's bottom league counts the teams coming
 * up from the class below it, which no division of the season holds),
 * `withdrawn-own` (a withdrawn team goes down in addition, § 11 (3),
 * P21), `negative` (Portal64 answers below 0), `bottom` (the bottom division
 * relegates at most its places), `ceiling` (`relegationMax`, § 11 (2) S. 7),
 * `available` (no more than the teams left), `refused` (the planner refuses
 * the season). A difference no step explains is `unexplained`.
 */
export function compareRelegation(c: RelegationCase, o: RelegationAnswer): RelegationVerdict {
  const divisions: RolloverDivisionInput[] = c.leagues.map((l, i) => {
    const teams = Array.from({ length: l.active + l.withdrawn }, (_, k) => ({
      id: `${l.id}-t${k + 1}`,
      name: `${l.id} ${k + 1}`,
      shortName: null,
      leagueClubId: `${l.id}-c${k + 1}`,
      clubTeamNumber: 1,
    }));
    return {
      id: l.id,
      name: l.id,
      type: "RR_TEAM",
      status: "COMPLETED",
      leagueLevel: l.level,
      promotionSlots: l.promotionSlots,
      relegationSlots: l.relegationSlots,
      parentDivisionId: i === 0 ? null : c.leagues[i - 1].id,
      targetSize: l.targetSize,
      relegationMax: l.relegationMax,
      teams,
      standings: teams.map((t, k) => ({ teamId: t.id, rank: k + 1, ...(k >= l.active ? { withdrawn: true, withdrawnBeforeStart: false } : {}) })),
    };
  });
  const relegatedIn = Object.fromEntries(c.leagues.filter((l) => l.externalIn > 0).map((l) => [l.id, l.externalIn]));
  const plan = planSeasonRollover({ season: { id: "s", kind: "LEAGUE_SEASON", hasNextSeason: false }, divisions, relegatedIn });
  const all = [...plan.divisions.flatMap((d) => d.teams), ...plan.leaving];
  const going = (id: string) => all.filter((t) => t.fromDivisionId === id && (t.movement === "RELEGATED" || t.movement === "LEAVES_DOWN")).length;
  const leavingUp = (id: string) => all.filter((t) => t.fromDivisionId === id && (t.movement === "PROMOTED" || t.movement === "LEAVES_UP")).length;
  const refusals = plan.refusals.map((r) => r.code);
  const leagues: RelegationVerdict["leagues"] = {};
  c.leagues.forEach((l, i) => {
    const down = i === 0 ? l.externalIn : going(c.leagues[i - 1].id);
    const values = o.leagues[l.id];
    const portal64 = values[Math.min(down, values.length - 1)];
    const openPairing = going(l.id);
    const below = c.leagues[i + 1];
    const bottom = below === undefined;
    const ceiling = l.relegationMax ?? Infinity;
    const available = Math.max(0, l.active - leavingUp(l.id));
    const tags: string[] = [];
    let predicted: number;
    if (l.targetSize === null) {
      // Portal64 (cntDownFirm): the places. OpenPairing: the places, capped, then the withdrawn teams in addition.
      let n = Math.min(l.relegationSlots, ceiling);
      if (n < l.relegationSlots) tags.push("ceiling");
      if (n > available) {
        n = available;
        tags.push("available");
      }
      if (l.withdrawn > 0) tags.push("withdrawn-own");
      predicted = n + l.withdrawn;
    } else {
      const promotedIn = below ? all.filter((t) => t.fromDivisionId === below.id && t.movement === "PROMOTED" && t.toDivisionId === l.id).length : 0;
      const plannedIn = below ? below.promotionSlots : 0;
      const withdrawnArrivals = i === 0 ? 0 : all.filter((t) => t.fromDivisionId === c.leagues[i - 1].id && t.toDivisionId === l.id && t.movement === "RELEGATED" && t.withdrawn).length;
      let x = portal64 - (leavingUp(l.id) - l.promotionSlots) + (promotedIn - plannedIn);
      if (x !== portal64) tags.push("promotions");
      // Portal64's bottom league counts the teams coming up from the class
      // below (its cntDown); a season holds no division below its bottom one.
      if (bottom && l.relegationSlots > 0) {
        tags.push("below-season");
        x -= l.relegationSlots;
      }
      x -= withdrawnArrivals;
      if (withdrawnArrivals > 0) tags.push("withdrawn-arrival");
      let n = x - l.withdrawn;
      if (n < 0) {
        tags.push(x < 0 ? "negative" : "withdrawn-own");
        n = 0;
      }
      const limit = bottom ? Math.min(ceiling, l.relegationSlots) : ceiling;
      if (n > limit) {
        tags.push(bottom && l.relegationSlots <= ceiling ? "bottom" : "ceiling");
        n = limit;
      }
      if (n > available) {
        tags.push("available");
        n = available;
      }
      predicted = n + l.withdrawn;
    }
    const category = openPairing === portal64 ? "" : refusals.length > 0 ? "refused" : predicted === openPairing ? tags.join("+") : "unexplained";
    leagues[l.id] = { down, openPairing, portal64, category };
  });
  return { leagues, refusals };
}

// ---------------------------------------------------------------- deduction

/** Per team: [Portal64's deduction (raw board points − its table's), OpenPairing's `forfeitDeduction`]. */
export function compareDeduction(c: DeductionCase, o: DeductionAnswer): Map<number, [number, number]> {
  const raw = new Map<number, number>();
  const pts = (ch: string) => (ch === "1" || ch === "+" ? 1 : ch === "=" ? 0.5 : 0);
  for (const r of c.rounds)
    for (const m of r.matches) {
      if (m.away === null || m.boards === null) continue;
      const h = [...m.boards].reduce((s, ch) => s + pts(ch), 0);
      raw.set(m.home, (raw.get(m.home) ?? 0) + h);
      raw.set(m.away, (raw.get(m.away) ?? 0) + m.boards.length - h);
    }
  // The SVW preset since the league WTO port: § 15 (6) at the borders and the title.
  const rows = openPairingTable(c, CHAINS["mp-bp"], { ...SVW_SETTINGS, deductionTitle: true });
  const ours = new Map(rows.map((r) => [teamNumber(r.teamId), r.forfeitDeduction ?? 0]));
  return new Map(o.rows.map(([team, , bp]) => [team, [(raw.get(team) ?? 0) - bp, ours.get(team) ?? 0]]));
}

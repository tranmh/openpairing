/**
 * The team lists of a league season (league WTO port, phase 2; SVW WTO
 * § 12 (1), (3), § 7, § 17 (2); docs/plans/league-wto-rules.md). Pure.
 *
 * The squad list is the club's, one per season (`SquadEntry`, ranked 1..n).
 * A team's list is cut from it: the entries that are regulars of the team
 * (`teamNumber`) in club-rank order, then its reserves (`reserveTeamNumber`)
 * by `reserveRank` — the "festgelegte Reihenfolge" of § 12 (1) Satz 2. One
 * entry is a regular of at most one team and a reserve of at most one other
 * (§ 12 (3) Satz 2 by shape); a person on two clubs' lists (a guest, a joint
 * team) is matched by `isSamePerson`. A rejected entry is on no list.
 *
 * A joint team (Spielgemeinschaft, § 7): `Team.leagueClubId` is the main club
 * (Hauptverein), `Team.secondLeagueClubId` the second club. The main club
 * reports the joint team's list (§ 7 (2) Satz 2 / 4: it keeps "alle Rechte und
 * Pflichten"; the second club tells it which of its players may be regulars
 * or reserves), so the joint team's list lives on the main club's squad list
 * under the team's number there; the second club's players appear on it as
 * entries of the main club's list. The person counts across both clubs' lists
 * (§ 7 (4): for the second club the joint team is one more team).
 *
 * Every rule reads the squad rules of the division the team plays in
 * (`SeasonTeam.rules`); a team number that names no team of the season reads
 * the WTO values (`WTO_SQUAD_RULES`).
 *
 * The violations of a squad write are the violations of the lists after it
 * that the lists before it did not have (`newSquadViolations`): a list the
 * director accepted as it is does not block the next unrelated change, but a
 * change that makes it worse (one more player on an over-long list) does.
 */
import type { BlockInstance } from "@/lib/blocks/response";
import { isSamePerson } from "@/lib/event/moved-out-rules";
import { regularsPerTeam, WTO_SQUAD_RULES, type DivisionSquadRules } from "./squad-rules";

export type SquadEntryStatusValue = "PENDING" | "APPROVED" | "REJECTED";

/** A squad entry as the team-list rules read it. */
export interface TeamListEntry {
  id: string;
  leagueClubId: string;
  rank: number;
  name: string;
  teamNumber: number | null;
  reserveTeamNumber: number | null;
  reserveRank: number | null;
  isGuest: boolean;
  status: SquadEntryStatusValue;
  birthDate: Date | null;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  email: string | null;
  ratingNational: number;
  ratingInternational: number;
}

/** A club team of the season, with the squad rules of its division. */
export interface SeasonTeam {
  teamId: string;
  name: string;
  leagueClubId: string;
  secondLeagueClubId: string | null;
  clubTeamNumber: number;
  tournamentId: string;
  divisionName: string;
  /** The division's level (1 = top); null = none. */
  leagueLevel: number | null;
  boardCount: number;
  rules: DivisionSquadRules;
}

/** A team of a club by its number (the team may not exist in the season). */
export interface TeamRef {
  leagueClubId: string;
  number: number;
}

/** A player's rating for § 12 (1) Satz 3: the DWZ when above 0, else the Elo, else 0 ("DWZ vor ELO"). */
export function leagueRating(e: Pick<TeamListEntry, "ratingNational" | "ratingInternational">): number {
  if (e.ratingNational > 0) return e.ratingNational;
  return e.ratingInternational > 0 ? e.ratingInternational : 0;
}

const teamKey = (r: TeamRef) => `${r.leagueClubId}:${r.number}`;

export function seasonTeamIndex(teams: readonly SeasonTeam[]): Map<string, SeasonTeam> {
  return new Map(teams.map((t) => [teamKey({ leagueClubId: t.leagueClubId, number: t.clubTeamNumber }), t]));
}

const onList = (e: TeamListEntry) => e.status !== "REJECTED";

/**
 * A team's list in its order (§ 12 (1) Satz 2): the club's regulars of the
 * team by rank, then its reserves by `reserveRank` (then rank). Rejected
 * entries are not on it unless `includeRejected`.
 */
export function teamListOf<E extends Pick<TeamListEntry, "leagueClubId" | "rank" | "teamNumber" | "reserveTeamNumber" | "reserveRank" | "status">>(
  entries: readonly E[],
  team: TeamRef,
  opts: { includeRejected?: boolean } = {},
): E[] {
  const keep = (e: E) => e.leagueClubId === team.leagueClubId && (opts.includeRejected || e.status !== "REJECTED");
  const regulars = entries.filter((e) => keep(e) && e.teamNumber === team.number).sort((a, b) => a.rank - b.rank);
  const reserves = entries
    .filter((e) => keep(e) && e.reserveTeamNumber === team.number && e.teamNumber !== team.number)
    .sort((a, b) => (a.reserveRank ?? Number.MAX_SAFE_INTEGER) - (b.reserveRank ?? Number.MAX_SAFE_INTEGER) || a.rank - b.rank);
  return [...regulars, ...reserves];
}

/** The teams (club, number) an entry is on: its regular team and its reserve team. */
export function entryTeams(e: Pick<TeamListEntry, "leagueClubId" | "teamNumber" | "reserveTeamNumber">): { ref: TeamRef; regular: boolean }[] {
  const out: { ref: TeamRef; regular: boolean }[] = [];
  if (e.teamNumber !== null) out.push({ ref: { leagueClubId: e.leagueClubId, number: e.teamNumber }, regular: true });
  if (e.reserveTeamNumber !== null && e.reserveTeamNumber !== e.teamNumber) {
    out.push({ ref: { leagueClubId: e.leagueClubId, number: e.reserveTeamNumber }, regular: false });
  }
  return out;
}

/**
 * A youth reserve of § 12 (1) Satz 5: under 20 at the start of the calendar
 * year in which the season ends (the 20th birthday after 1 January of that
 * year). Unknown birth date or season end = not a youth player.
 */
export function isYouthPlayer(birthDate: Date | string | null, seasonEndYear: number | null): boolean {
  if (!birthDate || seasonEndYear === null) return false;
  const d = typeof birthDate === "string" ? new Date(birthDate) : birthDate;
  if (Number.isNaN(d.getTime())) return false;
  const born = d.toISOString().slice(0, 10);
  return born > `${seasonEndYear - 20}-01-01`;
}

/**
 * Whether team `a` ranks higher than team `b` (§ 12 (3): "ranghöher"): two
 * teams in different divisions with a level each compare by level (1 = top);
 * otherwise two teams of one club by their number (I above II). Anything else
 * cannot be told (`unknown`: the rule does not judge it).
 */
export function compareTeamRank(
  a: TeamRef,
  b: TeamRef,
  index: ReadonlyMap<string, SeasonTeam>,
): "higher" | "lower" | "same" | "unknown" {
  const ta = index.get(teamKey(a));
  const tb = index.get(teamKey(b));
  return compareTeamRankFacts(
    { ...a, tournamentId: ta?.tournamentId ?? null, leagueLevel: ta?.leagueLevel ?? null },
    { ...b, tournamentId: tb?.tournamentId ?? null, leagueLevel: tb?.leagueLevel ?? null },
  );
}

/** A club team with the division it plays in, as `compareTeamRankFacts` reads it (null: not known). */
export interface TeamRankFacts extends TeamRef {
  tournamentId: string | null;
  leagueLevel: number | null;
}

/**
 * `compareTeamRank` on the facts themselves (the lineup rules read them from
 * the season's lineups, not from a season index): the one comparison of
 * "ranghöher" (§ 12 (3), § 15 (4) Satz 3).
 */
export function compareTeamRankFacts(a: TeamRankFacts, b: TeamRankFacts): "higher" | "lower" | "same" | "unknown" {
  if (
    a.tournamentId !== null &&
    b.tournamentId !== null &&
    a.tournamentId !== b.tournamentId &&
    a.leagueLevel !== null &&
    b.leagueLevel !== null &&
    a.leagueLevel !== b.leagueLevel
  ) {
    return a.leagueLevel < b.leagueLevel ? "higher" : "lower";
  }
  if (a.leagueClubId === b.leagueClubId) {
    if (a.number === b.number) return "same";
    return a.number < b.number ? "higher" : "lower";
  }
  return "unknown";
}

// ─── Violations ────────────────────────────────────────────────────────────

export const SQUAD_LIST_CODES = [
  "SQUAD_LIST_TOO_LONG",
  "SQUAD_TOO_MANY_TEAMS",
  "SQUAD_RESERVE_NOT_HIGHER",
  "SQUAD_TOO_MANY_GUESTS",
  "SQUAD_TOP_BOARDS_RATING",
] as const;
export type SquadListCode = (typeof SQUAD_LIST_CODES)[number];

export interface SquadListViolation {
  code: SquadListCode;
  /** Identifies the violation across the before / after comparison (its specifics included). */
  key: string;
  /** The team whose list it is (list rules), or the teams the person is on (person rules). */
  teams: TeamRef[];
  /** The person (person rules) or the players named (top boards). */
  names: string[];
  count?: number;
  limit?: number;
}

export interface SquadListInput {
  entries: readonly TeamListEntry[];
  teams: readonly SeasonTeam[];
  /** The calendar year the season ends in (youth places, § 12 (1) Satz 5); null = unknown. */
  seasonEndYear: number | null;
  /** The clubs whose team lists are judged (the club written). */
  clubIds: ReadonlySet<string>;
  /** The entries whose person is judged across the season (the entries written). */
  entryIds: ReadonlySet<string>;
}

const rulesOf = (ref: TeamRef, index: ReadonlyMap<string, SeasonTeam>): DivisionSquadRules => index.get(teamKey(ref))?.rules ?? WTO_SQUAD_RULES;

/** The teams of the judged clubs: the season's club teams and every number an entry of them names. */
function judgedTeams(input: SquadListInput): TeamRef[] {
  const keys = new Map<string, TeamRef>();
  for (const t of input.teams) {
    if (input.clubIds.has(t.leagueClubId)) keys.set(teamKey({ leagueClubId: t.leagueClubId, number: t.clubTeamNumber }), { leagueClubId: t.leagueClubId, number: t.clubTeamNumber });
  }
  for (const e of input.entries) {
    if (!input.clubIds.has(e.leagueClubId)) continue;
    for (const { ref } of entryTeams(e)) keys.set(teamKey(ref), ref);
  }
  return [...keys.values()];
}

/**
 * The top-boards rule of one list (§ 12 (1) Satz 3: "An den ersten beiden
 * Brettern … müssen zwei der fünf wertungszahlstärksten Spieler (DWZ vor ELO)
 * gemeldet werden"): the first `count` places must hold players among the
 * `pool` highest-rated players of the team's list (the Kader the sentence
 * before defines). A tie at the pool's lowest rating counts as inside; a list
 * no longer than the pool has everyone inside. The ratings are the stored
 * ones (§ 12 (1) Satz 4: of 1 August; a late entry's of its entry date,
 * § 12 (2) Satz 8 — the entry is written with them).
 */
export function topBoardsOutside(list: readonly Pick<TeamListEntry, "name" | "ratingNational" | "ratingInternational">[], count: number | null, pool: number): string[] {
  if (count === null || count < 1 || pool < 1 || list.length <= pool) return [];
  const ratings = list.map(leagueRating).sort((a, b) => b - a);
  const poolMin = ratings[pool - 1];
  return list
    .slice(0, Math.min(count, list.length))
    .filter((e) => leagueRating(e) < poolMin)
    .map((e) => e.name);
}

/** Every team-list violation of the judged clubs' lists and the judged entries' persons. */
export function squadListViolations(input: SquadListInput): SquadListViolation[] {
  const index = seasonTeamIndex(input.teams);
  const out: SquadListViolation[] = [];

  for (const ref of judgedTeams(input)) {
    const rules = rulesOf(ref, index);
    const list = teamListOf(input.entries, ref);
    const tk = teamKey(ref);
    // § 12 (1) Satz 2 / 5, § 12 (2) Satz 9: up to 16, plus the youth reserves on 17 / 18.
    if (list.length > rules.maxSize) {
      const extra = list.slice(rules.maxSize);
      const youthOk =
        extra.length <= rules.youthExtraPlaces &&
        extra.every((e) => e.teamNumber !== ref.number && isYouthPlayer(e.birthDate, input.seasonEndYear));
      if (!youthOk) {
        out.push({ code: "SQUAD_LIST_TOO_LONG", key: `long:${tk}:${list.length}`, teams: [ref], names: [], count: list.length, limit: rules.maxSize });
      }
    }
    // § 6 (1) / § 17 (2): guests on a list.
    const guests = list.filter((e) => e.isGuest);
    if (guests.length > rules.guestMax) {
      out.push({ code: "SQUAD_TOO_MANY_GUESTS", key: `guests:${tk}:${guests.length}`, teams: [ref], names: guests.map((g) => g.name), count: guests.length, limit: rules.guestMax });
    }
    // § 12 (1) Satz 3.
    const outside = topBoardsOutside(list, rules.topBoards.count, rules.topBoards.pool);
    if (outside.length > 0) {
      out.push({
        code: "SQUAD_TOP_BOARDS_RATING",
        key: `top:${tk}:${outside.join("|")}`,
        teams: [ref],
        names: outside,
        count: rules.topBoards.count ?? 0,
        limit: rules.topBoards.pool,
      });
    }
  }

  // The person rules (§ 12 (3) Satz 1 / 2), for the judged entries.
  const counted = input.entries.filter(onList);
  for (const e of counted) {
    if (!input.entryIds.has(e.id)) continue;
    const same = counted.filter((o) => o.id === e.id || isSamePerson({ ...o, userId: null }, { ...e, userId: null }));
    const placements = same.flatMap((o) => entryTeams(o));
    const teams = [...new Map(placements.map((p) => [teamKey(p.ref), p.ref])).values()];
    const regulars = [...new Set(placements.filter((p) => p.regular).map((p) => teamKey(p.ref)))];
    const limit = teams.length > 0 ? Math.min(...teams.map((t) => rulesOf(t, index).maxTeamsPerPlayer)) : WTO_SQUAD_RULES.maxTeamsPerPlayer;
    if (teams.length > limit || regulars.length > 1) {
      const keys = teams.map(teamKey).sort();
      out.push({
        code: "SQUAD_TOO_MANY_TEAMS",
        key: `teams:${keys.join(",")}:${regulars.sort().join(",")}`,
        teams,
        names: [e.name],
        count: teams.length,
        limit,
      });
    }
    // A reserve only in a higher team than the one the person is a regular of.
    for (const r of placements.filter((p) => p.regular)) {
      for (const s of placements.filter((p) => !p.regular)) {
        if (!rulesOf(s.ref, index).reserveOnlyHigher) continue;
        const order = compareTeamRank(s.ref, r.ref, index);
        if (order === "lower" || order === "same") {
          out.push({ code: "SQUAD_RESERVE_NOT_HIGHER", key: `reserve:${teamKey(r.ref)}>${teamKey(s.ref)}:${e.id}`, teams: [r.ref, s.ref], names: [e.name] });
        }
      }
    }
  }
  return out;
}

/** The violations of `after` that `before` did not have (by key). */
export function newSquadViolations(before: readonly SquadListViolation[], after: readonly SquadListViolation[]): SquadListViolation[] {
  const had = new Set(before.map((v) => v.key));
  const seen = new Set<string>();
  return after.filter((v) => !had.has(v.key) && !seen.has(v.key) && seen.add(v.key));
}

/**
 * The explained blocks (class i) of the new violations: one per code, the
 * first violation's facts as the params, every violation in `list`.
 * `teamLabel` names a team (the director: every club; a club admin: other
 * clubs' teams only counted — `teamsLabeller` in `squad-checks.ts`).
 */
export function squadListBlocks(violations: readonly SquadListViolation[], teamLabel: (refs: TeamRef[]) => string): BlockInstance[] {
  const blocks: BlockInstance[] = [];
  for (const code of SQUAD_LIST_CODES) {
    const of = violations.filter((v) => v.code === code);
    if (of.length === 0) continue;
    const first = of[0];
    const params: Record<string, string | number> = {
      team: teamLabel(first.teams.slice(0, 1)),
      teams: teamLabel(first.teams),
      name: first.names.join(", "),
      count: first.count ?? 0,
      limit: first.limit ?? 0,
      list: of.map((v) => `${v.names.join(", ") || teamLabel(v.teams.slice(0, 1))} (${teamLabel(v.teams)})`).join("; "),
    };
    if (code === "SQUAD_RESERVE_NOT_HIGHER") {
      params.team = teamLabel([first.teams[0]]);
      params.reserveTeam = teamLabel([first.teams[1]]);
    }
    blocks.push({ code, error: { ns: "leagueApi", key: `squadRule.${code}`, params }, params });
  }
  return blocks;
}

/**
 * § 12 (1) Satz 2: "wovon mindestens die ersten acht Spieler Stammspieler
 * sein müssen" — a minimum of regulars on a team's list (null rule = the
 * division's board count). Judged when the team's participation is
 * confirmed (the club enters the team with its list), not on every edit:
 * a list is built entry by entry. Null when the list has enough.
 */
export function tooFewRegulars(entries: readonly TeamListEntry[], team: SeasonTeam): { count: number; limit: number } | null {
  const limit = regularsPerTeam(team.rules, team.boardCount);
  const count = teamListOf(entries, { leagueClubId: team.leagueClubId, number: team.clubTeamNumber }).filter((e) => e.teamNumber === team.clubTeamNumber).length;
  return count < limit ? { count, limit } : null;
}

/** SQUAD_TOO_FEW_REGULARS (class i). */
export function tooFewRegularsBlock(team: string, found: { count: number; limit: number }): BlockInstance {
  const params = { team, count: found.count, limit: found.limit };
  return { code: "SQUAD_TOO_FEW_REGULARS", error: { ns: "leagueApi", key: "squadRule.SQUAD_TOO_FEW_REGULARS", params }, params };
}

/**
 * SQUAD_JOINT_TEAM_NOT_ALLOWED: a second club named for a team in a division
 * whose rules do not allow joint teams (SVW WTO § 7 (1) S. 1: "Zwei Vereine
 * können in der Kreisklasse und in den nachfolgenden Klassen
 * Spielgemeinschaften bilden" — `allowJointTeams` marks such a division; the
 * team-club PUT, class i).
 */
export function jointTeamBlock(team: string): BlockInstance {
  return { code: "SQUAD_JOINT_TEAM_NOT_ALLOWED", error: { ns: "leagueApi", key: "squadRule.SQUAD_JOINT_TEAM_NOT_ALLOWED", params: { team } }, params: { team } };
}

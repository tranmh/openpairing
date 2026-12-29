/**
 * The lineup rules of a league match (docs/plans/team-leagues.md, Phase 4;
 * Portal64's result-report observers, findings P15–P17 in
 * docs/plans/team-leagues-diff-findings.md). Pure: the lineup dialog runs
 * them in the browser as the director picks the players, the lineup route
 * runs them again before it saves, the offline push re-checks them.
 *
 * Every rule but `duplicate` is switchable per division (`Tournament.leagueLineupRules`,
 * set in the division settings; the SVW preset sets the WTO values, the others
 * leave them alone); a rule with a value (minimum players, forfeit cap, guest
 * quota, lock-in) applies only when its value is set — a key absent from the
 * stored JSON is the WTO value (`WTO_LINEUP_VALUES`), null is off. A
 * violation is an explained block (`LINEUP_RULE_BLOCKS`) the director may
 * accept — except a player on two boards (`duplicate`), which no board can
 * hold (class ii).
 *
 * Rules (the regulation each follows; SVW WTO = Wettkampf- und
 * Turnierordnung des Schachverbands Württemberg, DSB TO = Turnierordnung des
 * Deutschen Schachbunds):
 *   boardOrder      the staffed boards follow the team's list (SVW WTO § 13 (1) a, § 15 (3) Satz 3, DSB TO H-2.4.5)
 *   tooHigh         a player sits two or more boards below his place in the team's list (Portal64 `isNiemandZuHoch`)
 *   emptyNotLast    an empty board above a staffed one (SVW WTO § 14 (3) Satz 2: empty boards are the last ones)
 *   emptyNotForfeit an empty seat whose board is not scored as lost by forfeit (SVW WTO § 15 (5))
 *   duplicate       one player on two boards
 *   minPlayers      fewer players than the division's minimum
 *   notInSquad      a player outside the club's squad list
 *   notApproved     a squad entry the director has not approved
 *   notValid        the match lies outside the entry's validity (registered later / deregistered)
 *   teamList        a squad entry that is neither a regular nor a reserve of this team (SVW WTO § 12 (1) / (3), § 15 (4))
 *   guestQuota      more guest players than the division allows per match (SVW WTO § 17 (2) Satz 3)
 *   forfeitCap      a player who lost `forfeitCap` boards by forfeit for this team earlier in the season (named, did not come) is no longer eligible for it (SVW WTO § 14 (3) Satz 4: "zweimal … innerhalb einer Mannschaft"; Portal64 `maxByes` counted the season with this board — finding P20)
 *   lockIn          N nominations in the higher team the player is a reserve of: no longer eligible in the lower team he is a regular of (Festspielen, SVW WTO § 12 (3) Satz 3)
 *
 * The team's list (league WTO port, phase 2; `team-lists.ts`): its regulars
 * in club-rank order, then its reserves by `reserveRank`. Eligible for a
 * match is who is on it — there is no "a regular of team N may play in every
 * higher team" and no "a substitute may play anywhere" (§ 12 (3) Satz 2:
 * regular in one team, reserve only in one higher team).
 *   sameDay         the player is in another match's lineup the same Spieltag (SVW WTO § 12 (4): Saturday and Sunday of a
 *                   weekend are one Spieltag unless the division says otherwise (`weekendIsOneDay`); a postponed match
 *                   also counts on its originally scheduled day)
 *
 * The minimum players (`minPlayers`; § 15 (3) / (7): fewer than half the boards) is two things: a lineup naming fewer
 * players (a finding at nomination) and — the scoring rule — fewer players appearing at the boards when the result is
 * reported (`playersAtBoards`, lineup-findings.ts: the match is scored lost for that side).
 */
import { duplicateLineupPlayers, findSquadRankOrderViolations } from "@/lib/team/check-order";
import { leagueDay } from "./league-time";
import { compareTeamRankFacts, type TeamRankFacts } from "./team-lists";

export const LINEUP_RULES = [
  "boardOrder",
  "tooHigh",
  "emptyNotLast",
  "emptyNotForfeit",
  "duplicate",
  "minPlayers",
  "notInSquad",
  "notApproved",
  "notValid",
  "teamList",
  "guestQuota",
  "forfeitCap",
  "lockIn",
  "sameDay",
] as const;

export type LineupRule = (typeof LINEUP_RULES)[number];

/**
 * The rules a division may switch off: all but `duplicate` (review finding
 * m1) — one player on two boards is no lineup at all (the submission schema
 * refuses it, `lineupSubmitSchema`), so it is always checked; a stored
 * `duplicate: false` of an older value is ignored.
 */
export const SWITCHABLE_LINEUP_RULES = LINEUP_RULES.filter((r): r is Exclude<LineupRule, "duplicate"> => r !== "duplicate");

/**
 * The rules that read matches of other teams of the club (other divisions).
 * A division run on the offline binary judges them on its own matches only;
 * the server checks them again when the push arrives.
 */
export const CROSS_TEAM_RULES: ReadonlySet<LineupRule> = new Set<LineupRule>(["forfeitCap", "lockIn", "sameDay"]);

/** The rules a lineup submission can never break (results do not exist yet). */
export const RESULT_RULES: ReadonlySet<LineupRule> = new Set<LineupRule>(["emptyNotForfeit"]);

/** The explained block of each rule (src/lib/blocks/definitions.ts). */
export const LINEUP_RULE_BLOCKS = {
  boardOrder: "LINEUP_BOARD_ORDER",
  tooHigh: "LINEUP_TOO_HIGH",
  emptyNotLast: "LINEUP_EMPTY_NOT_LAST",
  emptyNotForfeit: "LINEUP_EMPTY_NOT_FORFEIT",
  duplicate: "LINEUP_DUPLICATE_PLAYER",
  minPlayers: "LINEUP_MIN_PLAYERS",
  notInSquad: "LINEUP_NOT_IN_SQUAD",
  notApproved: "LINEUP_NOT_APPROVED",
  notValid: "LINEUP_NOT_VALID",
  teamList: "LINEUP_NOT_ON_TEAM_LIST",
  guestQuota: "LINEUP_GUEST_QUOTA",
  forfeitCap: "LINEUP_FORFEIT_CAP",
  lockIn: "LINEUP_LOCK_IN",
  sameDay: "LINEUP_SAME_DAY",
} as const satisfies Record<LineupRule, string>;

export type LineupBlockCode = (typeof LINEUP_RULE_BLOCKS)[LineupRule];

/** The rule of a block code (null: not a lineup block). */
export function lineupRuleOfBlock(code: string): LineupRule | null {
  return (LINEUP_RULES.find((r) => LINEUP_RULE_BLOCKS[r] === code) ?? null) as LineupRule | null;
}

// ─── Settings ─────────────────────────────────────────────────────────────

/**
 * What a captain's lineup breaking a rule does (league WTO port, phases 1 and
 * 4; SVW WTO § 15 (3) / (4): a wrong lineup is played and corrected by the
 * director afterwards): `WARN` = the boards are built, the findings stored on
 * the lineup and mailed to the director; `HOLD` = the lineup waits for the
 * director (no boards, `MatchLineup.openBlocks`). Impossible lineups are
 * refused in both modes (`IMPOSSIBLE_FOR_CAPTAIN`, class-ii blocks).
 */
export const LINEUP_VIOLATION_MODES = ["WARN", "HOLD"] as const;
export type LineupViolationMode = (typeof LINEUP_VIOLATION_MODES)[number];

/**
 * A division's stored switches and values (`Tournament.leagueLineupRules`).
 * A key absent = the WTO default (`WTO_LINEUP_VALUES`); a value rule stored
 * as null = switched off.
 */
export interface DivisionLineupRules {
  rules?: Partial<Record<LineupRule, boolean>>;
  minPlayers?: number | null;
  forfeitCap?: number | null;
  /** Festspielen after N nominations in higher teams (SVW WTO § 12 (3) Satz 3; was `Event.squadLockInAppearances`). */
  lockInAppearances?: number | null;
  /** Guest players per match (SVW WTO § 17 (2) Satz 3 for the women's league; was `Event.squadGuestQuota`). */
  guestsPerMatch?: number | null;
  violations?: LineupViolationMode;
  /**
   * SVW WTO § 12 (4) Satz 2: Saturday and Sunday of one weekend are one
   * Spieltag (the rule `sameDay`). False for the women's, youth and seniors'
   * championships (the text's exception).
   */
  weekendIsOneDay?: boolean;
  /** No postponement of a last-round match (SVW WTO § 14 (6) Satz 2): POSTPONEMENT_LAST_ROUND (`postponementRuleBlocks`). */
  postponeLastRound?: boolean;
  /** A postponed match is played by the next round (SVW WTO § 14 (6) Satz 1): POSTPONEMENT_PAST_NEXT_ROUND. */
  postponePastNextRound?: boolean;
}

/**
 * The WTO values of a league division (docs/plans/league-wto-rules.md): what
 * a missing key means. `minPlayers`: half the boards, rounded up (§ 15 (3):
 * "weniger als vier Spielern" of eight; § 15 (7): proportionally) — it
 * depends on the division's board count, so the constant is null and
 * `wtoMinPlayers` computes it (`resolveDivisionLineupValues(stored, boardCount)`).
 */
export const WTO_LINEUP_VALUES = {
  minPlayers: null,
  /** § 14 (3) Satz 4: two forfeits ("zweimal") end the player's eligibility for the team. */
  forfeitCap: 2,
  /** § 12 (3) Satz 3: after the third nomination in a higher team. */
  lockInAppearances: 3,
  /** WMM: no guests at all (§ 6 (1)); the list rule `guestMax` covers it — no per-match quota. */
  guestsPerMatch: null,
  violations: "WARN",
  /** § 12 (4) Satz 2. */
  weekendIsOneDay: true,
  postponeLastRound: true,
  postponePastNextRound: true,
} as const satisfies Required<Omit<DivisionLineupRules, "rules">>;

/** § 15 (3) / (7): a team needs at least half its boards staffed by players present (four of eight). */
export function wtoMinPlayers(boardCount: number | null | undefined): number | null {
  return typeof boardCount === "number" && boardCount > 0 ? Math.ceil(boardCount / 2) : null;
}

/** A division's lineup values with the WTO defaults filled in. */
export interface ResolvedLineupValues {
  minPlayers: number | null;
  forfeitCap: number | null;
  lockInAppearances: number | null;
  guestsPerMatch: number | null;
  violations: LineupViolationMode;
  weekendIsOneDay: boolean;
  postponeLastRound: boolean;
  postponePastNextRound: boolean;
}

/** What the rules run with: every switch, and the values. */
export interface LineupRuleSettings {
  enabled: Record<LineupRule, boolean>;
  minPlayers: number | null;
  forfeitCap: number | null;
  guestQuota: number | null;
  lockInAppearances: number | null;
  /** What a captain's breach does (league WTO port, phase 4). */
  violations: LineupViolationMode;
  /** § 12 (4): Saturday and Sunday of a weekend are one Spieltag. */
  weekendIsOneDay: boolean;
}

/** Every rule is on unless the division switches it off. */
export const DEFAULT_LINEUP_RULES: Record<LineupRule, boolean> = Object.fromEntries(
  LINEUP_RULES.map((r) => [r, true]),
) as Record<LineupRule, boolean>;

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const positiveInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
/** A stored value: undefined when the key is absent, null when stored as null (off) or unreadable. */
const storedInt = (o: Record<string, unknown>, key: string): number | null | undefined => (key in o ? positiveInt(o[key]) : undefined);
const storedBool = (o: Record<string, unknown>, key: string): boolean | undefined => (typeof o[key] === "boolean" ? (o[key] as boolean) : undefined);

/**
 * The division's stored value (JSON text, or an object) read leniently (a stored value of an older shape
 * falls back to the default for that part; writes go through the Zod schema
 * in src/lib/validations/lineup-rules.ts). Keys absent stay absent.
 */
export function readDivisionLineupRules(stored: unknown): DivisionLineupRules {
  if (typeof stored === "string") {
    try {
      stored = JSON.parse(stored);
    } catch {
      return {};
    }
  }
  if (!isRecord(stored)) return {};
  const rules: Partial<Record<LineupRule, boolean>> = {};
  if (isRecord(stored.rules)) {
    for (const r of SWITCHABLE_LINEUP_RULES) {
      const v = stored.rules[r];
      if (typeof v === "boolean") rules[r] = v;
    }
  }
  const out: DivisionLineupRules = { rules };
  for (const key of ["minPlayers", "forfeitCap", "lockInAppearances", "guestsPerMatch"] as const) {
    const v = storedInt(stored, key);
    if (v !== undefined) out[key] = v;
  }
  if (stored.violations === "WARN" || stored.violations === "HOLD") out.violations = stored.violations;
  for (const key of ["weekendIsOneDay", "postponeLastRound", "postponePastNextRound"] as const) {
    const v = storedBool(stored, key);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/**
 * The division's values, a missing key = the WTO value (`WTO_LINEUP_VALUES`;
 * `minPlayers`: half the `boardCount`, `wtoMinPlayers` — without a board
 * count it stays off).
 */
export function resolveDivisionLineupValues(stored: unknown, boardCount?: number | null): ResolvedLineupValues {
  const d = readDivisionLineupRules(stored);
  const pick = <K extends keyof ResolvedLineupValues>(k: K): ResolvedLineupValues[K] =>
    (d[k] !== undefined ? d[k] : WTO_LINEUP_VALUES[k]) as ResolvedLineupValues[K];
  return {
    minPlayers: d.minPlayers !== undefined ? d.minPlayers : wtoMinPlayers(boardCount),
    forfeitCap: pick("forfeitCap"),
    lockInAppearances: pick("lockInAppearances"),
    guestsPerMatch: pick("guestsPerMatch"),
    violations: pick("violations"),
    weekendIsOneDay: pick("weekendIsOneDay"),
    postponeLastRound: pick("postponeLastRound"),
    postponePastNextRound: pick("postponePastNextRound"),
  };
}

/**
 * The rule settings of a division (`Tournament.leagueLineupRules`; the season
 * values moved into it in the WTO port). `boardCount`: the division's boards
 * (the WTO default of `minPlayers`; without it the minimum stays off unless
 * stored).
 */
export function lineupRuleSettings(division: unknown, boardCount?: number | null): LineupRuleSettings {
  const d = readDivisionLineupRules(division);
  const v = resolveDivisionLineupValues(division, boardCount);
  return {
    enabled: { ...DEFAULT_LINEUP_RULES, ...(d.rules ?? {}) },
    minPlayers: v.minPlayers,
    forfeitCap: v.forfeitCap,
    guestQuota: v.guestsPerMatch,
    lockInAppearances: v.lockInAppearances,
    violations: v.violations,
    weekendIsOneDay: v.weekendIsOneDay,
  };
}

/** Whether a rule applies: switched on, and — for a rule with a value — the value is set. */
export function ruleApplies(settings: LineupRuleSettings, rule: LineupRule): boolean {
  if (rule === "duplicate") return true;
  if (!settings.enabled[rule]) return false;
  switch (rule) {
    case "minPlayers":
      return settings.minPlayers !== null && settings.minPlayers > 0;
    case "forfeitCap":
      return settings.forfeitCap !== null;
    case "guestQuota":
      return settings.guestQuota !== null;
    case "lockIn":
      return settings.lockInAppearances !== null && settings.lockInAppearances > 0;
    default:
      return true;
  }
}

// ─── Inputs ───────────────────────────────────────────────────────────────

export type SquadStatus = "PENDING" | "APPROVED" | "REJECTED";

/** A squad entry as the rules see it. */
export interface SquadFacts {
  entryId: string;
  /** Rank in the club's squad list (1 = the top board of the first team). */
  rank: number;
  /** Regular of club team N; null = of none. */
  teamNumber: number | null;
  /** Reserve of club team N (league WTO port, phase 2); null = of none. */
  reserveTeamNumber: number | null;
  /** The place among that team's reserves. */
  reserveRank: number | null;
  isGuest: boolean;
  status: SquadStatus;
  validFrom: Date | string | null;
  validUntil: Date | string | null;
}

/** A staffed board of a lineup. */
export interface LineupSeat {
  board: number;
  /** The person's key across divisions: the squad entry id, else the player row's (`player:<id>`). */
  person: string;
  /** The squad entry; null = a player outside the club's squad list. */
  squad: SquadFacts | null;
}

export type LineupSideKey = "home" | "away";

export interface LineupSideInput {
  side: LineupSideKey;
  /** The fielding team's number in its club (1 = "I"); null = not a club team. */
  teamNumber: number | null;
  /**
   * The fielding team with its club and division (`compareTeamRankFacts`: "ranghöher", § 12 (3) / § 15 (4)
   * Satz 3). Absent: the rules compare club team numbers only.
   */
  rank?: TeamRankFacts | null;
  /** The club's whole squad list (the places of `tooHigh`). */
  squad: readonly SquadFacts[];
  /** The staffed boards; a board left empty is absent. */
  seats: readonly LineupSeat[];
}

/** A board's result as the rules read it: which side lost it by forfeit. */
export interface BoardOutcome {
  homeForfeit: boolean;
  awayForfeit: boolean;
}

export interface MatchLineupInput {
  boardCount: number;
  /** The match's effective date (the validity and same-day rules); null = unknown. */
  matchDate: Date | null;
  home: LineupSideInput | null;
  away: LineupSideInput | null;
  /** Board → result (absent = no result yet). */
  outcomes?: ReadonlyMap<number, BoardOutcome>;
}

/**
 * What the cross-team rules read, per person (`LineupSeat.person`). Built by
 * `loadCrossTeamFacts` (lineup-load.ts) from the season's matches before this
 * one — or, on the offline binary, from the division's own (`scope`).
 */
export interface CrossTeamFacts {
  scope: "season" | "division";
  /** Forfeits the person lost in earlier matches (every team: the appearance counts of the dialogs). */
  earlierForfeits: ReadonlyMap<string, number>;
  /**
   * Forfeits the person lost in earlier matches, by the club team number he
   * was named for (SVW WTO § 14 (3) Satz 4: "innerhalb einer Mannschaft") —
   * the rule `forfeitCap`. Absent: the rule reads `earlierForfeits`.
   */
  earlierForfeitsByTeam?: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /** Appearances in earlier matches, by the club team number played for. */
  appearances: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /**
   * Nominations in earlier matches, by the club team number (§ 12 (2) Satz 2:
   * "nominiert (Erläuterung = auf dem Spielbericht notiert)"): another match's
   * lineup naming the person, with or without a result (not a lineup held for
   * the director with open blocks).
   */
  nominations: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /**
   * Other matches whose lineup names the person on the same Spieltag (§ 12 (4):
   * the weekend as one day where the division says so, a postponed match on
   * its original day too — `spieltagKeys`).
   */
  sameDayMatches: ReadonlyMap<string, number>;
  /**
   * The same per club team number of the other match's lineup (§ 12 (4) Satz 1:
   * "nur für eine Mannschaft" — two matches of the *same* team on one Spieltag,
   * a double round on a weekend, break nothing). Absent: `sameDayMatches` counts.
   */
  sameDayByTeam?: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /**
   * The other teams' lineups naming the person on the same Spieltag, each
   * with what decides which nomination is the wrong one (§ 15 (4) Satz 3,
   * § 15 (3) Satz 4; `sameDayWrongHere`). Absent: every such lineup is a
   * breach (`sameDayByTeam`).
   */
  sameDayConflicts?: ReadonlyMap<string, readonly SameDayConflict[]>;
  /**
   * The team of each club team number the person was nominated for (the
   * lineups' teams, `nominations`): the lock-in compares the reserve team
   * with the fielding team by `compareTeamRankFacts` (division level first).
   */
  nominationRanks?: ReadonlyMap<string, ReadonlyMap<number, TeamRankFacts>>;
}

/** Another team's lineup naming the person on the same Spieltag (§ 12 (4)). */
export interface SameDayConflict {
  matchId: string;
  /** The club team number of that lineup's team. */
  team: number;
  rank: TeamRankFacts | null;
  /** That match's date (its effective date); null = unknown. */
  at: Date | null;
  /**
   * The two matches share the Spieltag only through a postponed match's
   * original day (§ 15 (3) Satz 4: "bei einer Spielverlegung … am
   * ursprünglichen und am verlegten Spieltag"), not by their own dates.
   */
  postponedOnly: boolean;
  /** The person played a game at the board there (a result, not a forfeit). */
  playedThere: boolean;
}

/**
 * Whether this match's nomination is the wrong one against `other`
 * (SVW WTO; the rule `sameDay`):
 * - a postponement (`postponedOnly`, § 15 (3) Satz 4): "gilt er in der
 *   Mannschaft als falsch nominiert, welche zum späteren Termin spielt" —
 *   wrong here when this match is the later one;
 * - otherwise (§ 15 (4) Satz 3): "teilnahmeberechtigt, in der er tatsächlich
 *   gespielt hat, ansonsten nur in der rangniedrigeren Mannschaft" — played
 *   here only: right here; there only: wrong here; in neither (or both):
 *   wrong here when this team ranks higher (`compareTeamRankFacts`).
 * A comparison the facts cannot make (no dates, an unknown rank) counts as
 * wrong: the director judges it.
 */
export function sameDayWrongHere(
  here: { at: Date | null; team: number; rank: TeamRankFacts | null; played: boolean },
  other: SameDayConflict,
): boolean {
  if (other.postponedOnly && here.at !== null && other.at !== null && here.at.getTime() !== other.at.getTime()) {
    return here.at.getTime() > other.at.getTime();
  }
  if (here.played && !other.playedThere) return false;
  if (!here.played && other.playedThere) return true;
  const a = here.rank ?? null;
  const b = other.rank ?? null;
  const order = a && b ? compareTeamRankFacts(a, b) : here.team === other.team ? "same" : here.team < other.team ? "higher" : "lower";
  return order !== "lower";
}

export const NO_CROSS_TEAM_FACTS: CrossTeamFacts = {
  scope: "division",
  earlierForfeits: new Map(),
  earlierForfeitsByTeam: new Map(),
  appearances: new Map(),
  nominations: new Map(),
  sameDayMatches: new Map(),
};

export interface LineupViolation {
  rule: LineupRule;
  /** null: the board as a whole (an empty seat not scored as a forfeit). */
  side: LineupSideKey | null;
  /** The board the violation names (1-based); null: the lineup as a whole. */
  board: number | null;
  /** `duplicate`: every board of the player. */
  boards?: number[];
  person?: string;
  /** ICU arguments of the explanation (`count`, `limit`, …). */
  params?: Record<string, number>;
}

// ─── The rules ────────────────────────────────────────────────────────────

const dayOf = (v: Date | string): string => leagueDay(typeof v === "string" ? new Date(v) : v);

/**
 * The Spieltag of a league date (SVW WTO § 12 (4) Satz 2): its league day, or
 * — with `weekendIsOneDay` — the Saturday of its weekend for a Saturday or a
 * Sunday ("Samstag und Sonntag an einem Wochenende als ein Spieltag").
 */
export function spieltagOf(at: Date | string, weekendIsOneDay: boolean): string {
  const day = dayOf(at);
  if (!weekendIsOneDay) return day;
  const noon = new Date(`${day}T12:00:00Z`);
  const weekday = noon.getUTCDay();
  if (weekday === 6) return `weekend:${day}`;
  if (weekday === 0) return `weekend:${new Date(noon.getTime() - 86_400_000).toISOString().slice(0, 10)}`;
  return day;
}

/**
 * The Spieltage a match counts on (§ 12 (4)): its date's, and for a postponed
 * match also its originally scheduled date's (Satz 3: "zusätzlich der
 * ursprünglich angesetzte Spieltag"). Empty: no date known.
 */
export function spieltagKeys(at: Date | null, postponedFrom: Date | null, weekendIsOneDay: boolean): string[] {
  const keys = new Set<string>();
  if (at) keys.add(spieltagOf(at, weekendIsOneDay));
  if (postponedFrom) keys.add(spieltagOf(postponedFrom, weekendIsOneDay));
  return [...keys];
}

/** Whether a squad entry is on club team `teamNumber`'s list: its regular or its reserve. */
export function onTeamList(e: Pick<SquadFacts, "teamNumber" | "reserveTeamNumber">, teamNumber: number): boolean {
  return e.teamNumber === teamNumber || e.reserveTeamNumber === teamNumber;
}

/**
 * The team's list in its order (§ 12 (1) Satz 2): the regulars by club rank,
 * then the reserves by `reserveRank` (then rank) — `teamListOf` of
 * team-lists.ts on the rules' facts. A side without a club team number (a
 * team of no club) reads the club's list in rank order.
 */
export function sideTeamList(side: Pick<LineupSideInput, "teamNumber" | "squad">): SquadFacts[] {
  const n = side.teamNumber;
  if (n === null) return [...side.squad].sort((a, b) => a.rank - b.rank);
  const regulars = side.squad.filter((e) => e.teamNumber === n).sort((a, b) => a.rank - b.rank);
  const reserves = side.squad
    .filter((e) => e.reserveTeamNumber === n && e.teamNumber !== n)
    .sort((a, b) => (a.reserveRank ?? Number.MAX_SAFE_INTEGER) - (b.reserveRank ?? Number.MAX_SAFE_INTEGER) || a.rank - b.rank);
  return [...regulars, ...reserves];
}

/** A seat's place in the team's list (1-based); null for a player outside it. */
export function teamListPosition(side: Pick<LineupSideInput, "teamNumber" | "squad">, seat: LineupSeat): number | null {
  if (!seat.squad) return null;
  const i = sideTeamList(side).findIndex((e) => e.entryId === seat.squad!.entryId);
  return i < 0 ? null : i + 1;
}

/** The violations of one side's lineup (results only through `outcomes`). */
export function checkLineupSide(
  side: LineupSideInput,
  match: Pick<MatchLineupInput, "boardCount" | "matchDate" | "outcomes">,
  settings: LineupRuleSettings,
  cross: CrossTeamFacts,
): LineupViolation[] {
  const out: LineupViolation[] = [];
  const s = side.side;
  const on = (rule: LineupRule) => ruleApplies(settings, rule);
  const seats = [...side.seats].sort((a, b) => a.board - b.board);

  if (on("boardOrder")) {
    // § 13 (1) a: the nomination follows the order of the team's list.
    for (const board of findSquadRankOrderViolations(seats.map((x) => ({ boardNumber: x.board, rank: teamListPosition(side, x) })))) {
      out.push({ rule: "boardOrder", side: s, board });
    }
  }
  if (on("tooHigh")) {
    for (const seat of seats) {
      const position = teamListPosition(side, seat);
      if (position !== null && position <= seat.board - 2) {
        out.push({ rule: "tooHigh", side: s, board: seat.board, person: seat.person, params: { position } });
      }
    }
  }
  if (on("emptyNotLast") && seats.length > 0) {
    const last = seats[seats.length - 1].board;
    const staffed = new Set(seats.map((x) => x.board));
    for (let b = 1; b < last; b++) {
      if (!staffed.has(b)) out.push({ rule: "emptyNotLast", side: s, board: b });
    }
  }
  if (on("duplicate")) {
    for (const d of duplicateLineupPlayers(seats.map((x) => ({ playerId: x.person, boardNumber: x.board })))) {
      out.push({ rule: "duplicate", side: s, board: null, boards: d.boards, person: d.playerId });
    }
  }
  if (on("minPlayers") && seats.length < settings.minPlayers!) {
    out.push({ rule: "minPlayers", side: s, board: null, params: { count: seats.length, limit: settings.minPlayers! } });
  }
  const matchDay = match.matchDate ? dayOf(match.matchDate) : null;
  for (const seat of seats) {
    const q = seat.squad;
    if (!q) {
      if (on("notInSquad")) out.push({ rule: "notInSquad", side: s, board: seat.board, person: seat.person });
      continue;
    }
    if (on("notApproved") && q.status !== "APPROVED") {
      out.push({ rule: "notApproved", side: s, board: seat.board, person: seat.person });
    }
    if (on("notValid") && matchDay !== null) {
      const early = q.validFrom !== null && matchDay < dayOf(q.validFrom);
      const late = q.validUntil !== null && matchDay > dayOf(q.validUntil);
      if (early || late) out.push({ rule: "notValid", side: s, board: seat.board, person: seat.person });
    }
    if (on("teamList") && side.teamNumber !== null && !onTeamList(q, side.teamNumber)) {
      out.push({ rule: "teamList", side: s, board: seat.board, person: seat.person, params: { team: side.teamNumber } });
    }
  }
  if (on("guestQuota")) {
    // Guest players, not seats (finding P19: Portal64's `anzahlGastspieler`
    // counts players; a guest on two boards is the `duplicate` violation).
    const guests = new Set(seats.filter((x) => x.squad?.isGuest).map((x) => x.person)).size;
    if (guests > settings.guestQuota!) {
      out.push({ rule: "guestQuota", side: s, board: null, params: { count: guests, limit: settings.guestQuota! } });
    }
  }
  if (on("forfeitCap")) {
    // § 14 (3) Satz 4: a player who twice did not come for this team (named,
    // lost by forfeit) loses his eligibility for it — at the next nomination.
    // This match's own forfeit counts for the next one, not this one.
    for (const seat of seats) {
      const count =
        side.teamNumber !== null && cross.earlierForfeitsByTeam
          ? (cross.earlierForfeitsByTeam.get(seat.person)?.get(side.teamNumber) ?? 0)
          : (cross.earlierForfeits.get(seat.person) ?? 0);
      if (settings.forfeitCap! > 0 && count >= settings.forfeitCap!) {
        out.push({ rule: "forfeitCap", side: s, board: seat.board, person: seat.person, params: { count, limit: settings.forfeitCap! } });
      }
    }
  }
  if (on("lockIn") && side.teamNumber !== null) {
    for (const seat of seats) {
      // § 12 (3) Satz 3: a regular of this team who is a reserve of a higher
      // one (lower number) and was nominated there N times is locked into it.
      const q = seat.squad;
      if (!q || q.teamNumber !== side.teamNumber || q.reserveTeamNumber === null || q.reserveTeamNumber === side.teamNumber) continue;
      // "ranghöher": the division's level first, then the club team number
      // (`compareTeamRankFacts`, the squad rules' comparison) — where the
      // reserve team's division is known from its lineups; else by number.
      const reserveRank = cross.nominationRanks?.get(seat.person)?.get(q.reserveTeamNumber) ?? null;
      const reserveIsHigher = reserveRank && side.rank ? compareTeamRankFacts(reserveRank, side.rank) === "higher" : q.reserveTeamNumber < side.teamNumber;
      if (!reserveIsHigher) continue;
      const higher = cross.nominations.get(seat.person)?.get(q.reserveTeamNumber) ?? 0;
      if (higher >= settings.lockInAppearances!) {
        out.push({ rule: "lockIn", side: s, board: seat.board, person: seat.person, params: { count: higher, limit: settings.lockInAppearances!, team: q.reserveTeamNumber } });
      }
    }
  }
  if (on("sameDay") && cross.sameDayConflicts && side.teamNumber !== null) {
    // § 12 (4) one team per Spieltag; which nomination is wrong: § 15 (4)
    // Satz 3 / § 15 (3) Satz 4 (`sameDayWrongHere`) — the finding lands on
    // the wrong side only. Another team's lineup only.
    for (const seat of seats) {
      const conflicts = (cross.sameDayConflicts.get(seat.person) ?? []).filter((c) => c.team !== side.teamNumber);
      const o = match.outcomes?.get(seat.board);
      const played = o !== undefined && !o.homeForfeit && !o.awayForfeit;
      const here = { at: match.matchDate, team: side.teamNumber, rank: side.rank ?? null, played };
      const wrong = conflicts.filter((c) => sameDayWrongHere(here, c));
      if (wrong.length > 0) out.push({ rule: "sameDay", side: s, board: seat.board, person: seat.person, params: { count: wrong.length } });
    }
  } else if (on("sameDay")) {
    for (const seat of seats) {
      // Another team's lineup only (a lineup of the same team on the same Spieltag is no breach).
      const byTeam = cross.sameDayByTeam?.get(seat.person);
      const other =
        cross.sameDayByTeam && side.teamNumber !== null
          ? [...(byTeam?.entries() ?? [])].reduce((n, [team, count]) => (team === side.teamNumber ? n : n + count), 0)
          : (cross.sameDayMatches.get(seat.person) ?? 0);
      if (other > 0) out.push({ rule: "sameDay", side: s, board: seat.board, person: seat.person, params: { count: other } });
    }
  }
  return out;
}

/**
 * The empty seats whose board is not scored as lost by forfeit by that side
 * (SVW WTO § 15 (5)): only boards with a result, only for a side with a
 * lineup. Side null: the board's result, not one lineup, is at fault.
 */
export function checkEmptySeatResults(match: MatchLineupInput, settings: LineupRuleSettings): LineupViolation[] {
  if (!ruleApplies(settings, "emptyNotForfeit") || !match.outcomes) return [];
  const homeSeats = new Set(match.home?.seats.map((s) => s.board) ?? []);
  const awaySeats = new Set(match.away?.seats.map((s) => s.board) ?? []);
  const out: LineupViolation[] = [];
  for (const [board, outcome] of [...match.outcomes].sort((a, b) => a[0] - b[0])) {
    const homeEmpty = match.home !== null && !homeSeats.has(board);
    const awayEmpty = match.away !== null && !awaySeats.has(board);
    if ((homeEmpty && !outcome.homeForfeit) || (awayEmpty && !outcome.awayForfeit)) {
      out.push({ rule: "emptyNotForfeit", side: null, board });
    }
  }
  return out;
}

/** Every violation of a match: both sides' lineups, then the empty seats' results. */
export function checkMatchLineups(
  match: MatchLineupInput,
  settings: LineupRuleSettings,
  cross: CrossTeamFacts = NO_CROSS_TEAM_FACTS,
): LineupViolation[] {
  return [
    ...(match.home ? checkLineupSide(match.home, match, settings, cross) : []),
    ...(match.away ? checkLineupSide(match.away, match, settings, cross) : []),
    ...checkEmptySeatResults(match, settings),
  ];
}

/** A violation the director accepted already (`MatchLineup.acceptedRules` holds the rule keys). */
export function isAccepted(v: LineupViolation, accepted: readonly string[]): boolean {
  return accepted.includes(v.rule);
}

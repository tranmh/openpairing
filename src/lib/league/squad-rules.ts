/**
 * The squad-list rules of a league division (`Tournament.leagueSquadRules`,
 * JSON text; docs/plans/league-wto-port.md, phase 1; the rule text in
 * docs/plans/league-wto-rules.md). Pure.
 *
 * Read leniently, like the lineup rules (`readDivisionLineupRules`): a value
 * of another shape falls back to the WTO value of that key; a missing column
 * or a missing key is the WTO value (`WTO_SQUAD_RULES`). Written through the
 * Zod schema in src/lib/validations/league-squad-rules.ts.
 *
 * The squad writers enforce them (phase 2: the team lists, joint teams,
 * guests, top boards — `team-lists.ts`; phase 3: the change window and the
 * late approval — `squad-window.ts`), each read from the division the team
 * plays in.
 */

/** When a club may change its team lists during the season (SVW WTO § 12 (2) Satz 6 / 7). */
export const SQUAD_CHANGE_WINDOW_MODES = ["UNTIL_NTH_LAST_ROUND", "ALWAYS", "UNTIL_DATE", "DIRECTOR_ONLY"] as const;
export type SquadChangeWindowMode = (typeof SQUAD_CHANGE_WINDOW_MODES)[number];

export interface SquadChangeWindow {
  mode: SquadChangeWindowMode;
  /** UNTIL_NTH_LAST_ROUND: changes up to the N-th last round (3 = "bis zur drittletzten Runde"). */
  lastRounds: number;
  /** A last day (`YYYY-MM-DD`; Ober-/Verbandsliga: 31.12., § 12 (2) Satz 7); with UNTIL_NTH_LAST_ROUND the earlier of both; null = none. */
  untilDate: string | null;
}

export interface SquadTopBoards {
  /** Places at the top of the list that must hold strong players (§ 12 (1) Satz 3: 2 in Ober-/Verbandsliga); null = off. */
  count: number | null;
  /** …out of the club's N highest-rated players (DWZ before Elo): 5. */
  pool: number;
  /** The rating date (`MM-DD` or `YYYY-MM-DD`; § 12 (1) Satz 4: 1 August); null = 1 August of the season. */
  referenceDate: string | null;
}

export interface DivisionSquadRules {
  /** Players on one team's list (§ 12 (1) Satz 2: up to 16). */
  maxSize: number;
  /**
   * Places beyond `maxSize` for youth reserves (§ 12 (1) Satz 5: Ober- and
   * Verbandsliga, places 17 and 18, players under 20 at the start of the
   * calendar year in which the season ends); 0 = none (the WTO default of a
   * division of unknown class).
   */
  youthExtraPlaces: number;
  /** The first N places of a team's list are regulars — a minimum (§ 12 (1) Satz 2: "mindestens die ersten acht"); null = the board count. */
  regularsPerTeam: number | null;
  /** Team lists one person may stand on in the season (§ 12 (3) Satz 1: two). */
  maxTeamsPerPlayer: number;
  /** A player is a regular of one team and a reserve only of a higher one (§ 12 (3) Satz 2). */
  reserveOnlyHigher: boolean;
  changeWindow: SquadChangeWindow;
  /** A change after the start counts once the director approves it (§ 6 (3)). */
  lateApproval: boolean;
  /** Guest players on a team's list (WMM: none, § 6 (1)). */
  guestMax: number;
  topBoards: SquadTopBoards;
  /** Joint teams of two clubs (§ 7 (1): Kreisklasse and below). */
  allowJointTeams: boolean;
  /** A joint team may be promoted (§ 7 (3): not out of the Kreisklasse). */
  jointTeamsPromote: boolean;
}

/** The WTO values (SVW WTO, Fassung 28.06.2025): what a missing column or key means. */
export const WTO_SQUAD_RULES: DivisionSquadRules = {
  maxSize: 16,
  youthExtraPlaces: 0,
  regularsPerTeam: null,
  maxTeamsPerPlayer: 2,
  reserveOnlyHigher: true,
  changeWindow: { mode: "UNTIL_NTH_LAST_ROUND", lastRounds: 3, untilDate: null },
  lateApproval: true,
  guestMax: 0,
  topBoards: { count: null, pool: 5, referenceDate: null },
  allowJointTeams: false,
  jointTeamsPromote: false,
};

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const int = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);
const text = (v: unknown): string | null | undefined => (v === null ? null : typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
/** A nullable integer: undefined (absent / unreadable → the default) or the value / null. */
const nullableInt = (o: Record<string, unknown>, key: string, min: number, max: number): number | null | undefined =>
  !(key in o) ? undefined : o[key] === null ? null : int(o[key], min, max);

function parse(stored: unknown): Record<string, unknown> | null {
  if (typeof stored === "string") {
    try {
      stored = JSON.parse(stored);
    } catch {
      return null;
    }
  }
  return isRecord(stored) ? stored : null;
}

/** The division's squad rules, every value present (the WTO value where the stored one is missing or unreadable). */
export function readDivisionSquadRules(stored: unknown): DivisionSquadRules {
  const o = parse(stored);
  const d = WTO_SQUAD_RULES;
  if (!o) return { ...d, changeWindow: { ...d.changeWindow }, topBoards: { ...d.topBoards } };
  const w = isRecord(o.changeWindow) ? o.changeWindow : {};
  const tb = isRecord(o.topBoards) ? o.topBoards : {};
  const mode = (SQUAD_CHANGE_WINDOW_MODES as readonly string[]).includes(w.mode as string) ? (w.mode as SquadChangeWindowMode) : undefined;
  const regulars = nullableInt(o, "regularsPerTeam", 1, 30);
  const tbCount = nullableInt(tb, "count", 1, 30);
  const untilDate = text(w.untilDate);
  const referenceDate = text(tb.referenceDate);
  return {
    maxSize: int(o.maxSize, 1, 60) ?? d.maxSize,
    youthExtraPlaces: int(o.youthExtraPlaces, 0, 10) ?? d.youthExtraPlaces,
    regularsPerTeam: regulars === undefined ? d.regularsPerTeam : regulars,
    maxTeamsPerPlayer: int(o.maxTeamsPerPlayer, 1, 10) ?? d.maxTeamsPerPlayer,
    reserveOnlyHigher: bool(o.reserveOnlyHigher) ?? d.reserveOnlyHigher,
    changeWindow: {
      mode: mode ?? d.changeWindow.mode,
      lastRounds: int(w.lastRounds, 1, 30) ?? d.changeWindow.lastRounds,
      untilDate: untilDate === undefined ? d.changeWindow.untilDate : untilDate,
    },
    lateApproval: bool(o.lateApproval) ?? d.lateApproval,
    guestMax: int(o.guestMax, 0, 30) ?? d.guestMax,
    topBoards: {
      count: tbCount === undefined ? d.topBoards.count : tbCount,
      pool: int(tb.pool, 1, 60) ?? d.topBoards.pool,
      referenceDate: referenceDate === undefined ? d.topBoards.referenceDate : referenceDate,
    },
    allowJointTeams: bool(o.allowJointTeams) ?? d.allowJointTeams,
    jointTeamsPromote: bool(o.jointTeamsPromote) ?? d.jointTeamsPromote,
  };
}

/** The regulars a team's list must open with: the stored value, else the board count (§ 12 (1) Satz 2, § 15 (7)). */
export function regularsPerTeam(rules: DivisionSquadRules, boardCount: number): number {
  return rules.regularsPerTeam ?? boardCount;
}

/**
 * The text to store for a set of rules: only the keys that differ from the
 * WTO value (an all-WTO value is stored as null — the reader's default).
 */
export function squadRulesText(rules: DivisionSquadRules): string | null {
  const d = WTO_SQUAD_RULES;
  const out: Record<string, unknown> = {};
  for (const key of ["maxSize", "youthExtraPlaces", "regularsPerTeam", "maxTeamsPerPlayer", "reserveOnlyHigher", "lateApproval", "guestMax", "allowJointTeams", "jointTeamsPromote"] as const) {
    if (rules[key] !== d[key]) out[key] = rules[key];
  }
  if (JSON.stringify(rules.changeWindow) !== JSON.stringify(d.changeWindow)) out.changeWindow = { ...rules.changeWindow };
  if (JSON.stringify(rules.topBoards) !== JSON.stringify(d.topBoards)) out.topBoards = { ...rules.topBoards };
  return Object.keys(out).length > 0 ? JSON.stringify(out) : null;
}

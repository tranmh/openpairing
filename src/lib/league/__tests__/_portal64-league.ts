/**
 * The league-rule goldens of the Portal64 oracle added by the league WTO port,
 * phase 8 (scripts/portal64-oracle/README.md; findings in
 * docs/plans/team-leagues-diff-findings.md, "Portal64 oracle", P8, P21–P27):
 *
 *   squads.json      mannschaftFactory::isKaderKonsistent        (team list checks)
 *   windows.json     mannschaftFactory::isNachmeldungInTime      (late entries until the third-last round)
 *   relegation.json  turnier::getAnzAbsteiger                    (relegation counts)
 *   deductions.json  svw/Tabelle.php checkByes / subtractPoints  (SVW WTO § 15 (6))
 *
 * Guests per match and forfeits per player extend the lineup golden
 * (src/lib/team/__tests__/fixtures/real/portal64/lineups.json). Festgespielt
 * and the "two lists / regular in one / reserve only higher" rules have no
 * Portal64 check that runs: their cases are hand-derived from the WTO text
 * (`fixtures/crafted/wto/`, finding P27).
 *
 * Underscore prefix: a helper module, vitest-free (scripts import its types).
 */
import type { OracleSeason } from "@/lib/tiebreak/__tests__/_portal64-standings";

// -------------------------------------------------------------------- squad

/** A team's squad as Portal64's club form posts it: person per place in order (null = empty place). */
export interface SquadCase {
  id: string;
  /** Turnier.AnzStammspieler: the league's boards. */
  boards: number;
  kader: (number | null)[];
}

/** Portal64's answer: `duplicate` = "gleicher Spieler mehrfach aufgestellt", `short` = "zu wenig Stammspieler". */
export interface SquadAnswer {
  ok: boolean;
  problems: ("duplicate" | "short")[];
}

// ------------------------------------------------------------------- window

/**
 * A started league: per round its match day relative to now (`offsetHours`,
 * null = no match day) and OpenPairing's Round row status (null = no row).
 * Portal64 reads the match days only; OpenPairing both.
 */
export interface WindowCase {
  id: string;
  totalRounds: number;
  rounds: { round: number; offsetHours: number | null; status: "COMPLETED" | "PAIRED" | "PENDING" | null }[];
}

/** Portal64's answer: a late entry allowed, and the match days it counted after now. */
export interface WindowAnswer {
  open: boolean;
  future: number;
}

// --------------------------------------------------------------- relegation

/**
 * One league of a chain (level 1 = top), as both systems see it. OpenPairing:
 * `active` + `withdrawn` teams, `promotionSlots`, either `targetSize` (with an
 * optional `relegationMax`) or a fixed `relegationSlots`; the top league may
 * receive `externalIn` teams from outside (`relegatedIn`). Portal64: `teams`
 * (its Mannschaft count, withdrawn teams included) and `extra` (Turnier.Extra
 * as an SVW league is configured: cntUp = promotions; cntDown = the Regelzahl,
 * the promotions of the league below, or the fixed count with cntDownFirm 1;
 * cntSize = the target size, or the current size for a fixed count).
 */
export interface RelegationLeague {
  id: string;
  level: number;
  active: number;
  withdrawn: number;
  promotionSlots: number;
  targetSize: number | null;
  relegationSlots: number;
  relegationMax: number | null;
  externalIn: number;
  teams: number;
  extra: { cntUp: number; cntUpFirm: number; cntDown: number; cntDownFirm: number; cntSize: number };
}

export interface RelegationCase {
  id: string;
  /** downFromUpper() is answered for 0..maxDown. */
  maxDown: number;
  leagues: RelegationLeague[];
}

/** Per league id: Portal64's relegation count for 0..maxDown teams coming down from above. */
export interface RelegationAnswer {
  leagues: Record<string, number[]>;
}

// ---------------------------------------------------------------- deduction

/** A finished season with whole-match forfeit wins (`OracleSeason`, board codes as the standings oracle). */
export type DeductionCase = OracleSeason;

/** Portal64's final table (config `mp-bp`): [team, rank, board points after the deduction, deduction possible, marks]. */
export interface DeductionAnswer {
  rows: [number, number, number, number, string[]][];
}

export interface OracleGolden<I, O> {
  meta: Record<string, unknown>;
  cases: { id: string; input: I; output: O }[];
}

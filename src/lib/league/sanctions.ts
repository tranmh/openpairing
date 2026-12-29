/**
 * The director's one-click sanctions of a lineup's findings (league WTO port,
 * phase 4 review; rule text docs/plans/league-wto-rules.md § 15 (3), (4)).
 * Pure: the report writer (`directorSanctionTx`, report-findings.ts) reads
 * the match and writes what this plans, as the official score
 * (`BoardPairing.officialResult`) — the played results stay for DWZ
 * (§ 15 (3) Satz 6).
 *
 * - § 15 (4) Satz 1 — "Nominiert eine Mannschaft … einen oder mehrere nicht
 *   teilnahmeberechtigte Spieler, ist der Mannschaftskampf für sie mit 0:8
 *   als verloren … (Partieresultat jeweils +:- zugunsten des Gegners)": a
 *   finding of an eligibility rule (`INELIGIBLE_RULES`) → every board of the
 *   match a forfeit win for the opponent.
 * - § 15 (3) Satz 3 — "Bei fehlerhafter Reihenfolge haben alle gemäß ihrer
 *   gemeldeten Reihenfolge zu tief nominierte Spieler ihre Partien verloren
 *   (Partieresultat jeweils -:+)": a finding of the order rules
 *   (`ORDER_RULES`) → the boards of the players nominated too low
 *   (`nominatedTooLow`) lost by forfeit.
 * - Both on one side: § 15 (4) wins (the whole match).
 *
 * Satz 5 / § 15 (4) Satz 2 "Dies muss von der zuständigen Spielleitung
 * korrigiert werden": never automatic, never by a captain; the director
 * applies and lifts it. § 15 (3) Satz 1 (`minPlayers`) is the automatic one
 * (report-findings.ts) and is not planned here.
 */
import type { LineupFinding } from "./lineup-findings";
import { shortSideOfficialResults } from "./lineup-findings";
import type { LineupRule, LineupSideKey } from "./lineup-rules";

export type SanctionKind = "ineligible" | "order";

/** § 15 (4) Satz 1: a player not eligible to be nominated (the class-i eligibility rules; `notInSquad` once the director accepted it). */
export const INELIGIBLE_RULES: ReadonlySet<LineupRule> = new Set<LineupRule>([
  "notApproved",
  "notValid",
  "teamList",
  "lockIn",
  "sameDay",
  "forfeitCap",
  "notInSquad",
]);

/** § 15 (3) Satz 3: a wrong order. */
export const ORDER_RULES: ReadonlySet<LineupRule> = new Set<LineupRule>(["boardOrder", "tooHigh"]);

export function sanctionKindOf(rule: LineupRule): SanctionKind | null {
  return INELIGIBLE_RULES.has(rule) ? "ineligible" : ORDER_RULES.has(rule) ? "order" : null;
}

/**
 * The boards of the players nominated too low by their team-list order
 * (§ 15 (3) Satz 3): a player who sits below a player who ranks after him on
 * the list. `position` = the seat's place in the team's list (null: not on
 * it — no order to judge). Ascending board numbers.
 */
export function nominatedTooLow(seats: readonly { board: number; position: number | null }[]): number[] {
  const listed = seats.filter((s): s is { board: number; position: number } => s.position !== null);
  return listed
    .filter((s) => listed.some((t) => t.board < s.board && t.position > s.position))
    .map((s) => s.board)
    .sort((a, b) => a - b);
}

/** The sanction a side's findings call for: § 15 (4) wins over § 15 (3) Satz 3. Null: none. */
export function sideSanctionKind(findings: readonly Pick<LineupFinding, "rule">[]): SanctionKind | null {
  const kinds = new Set(findings.map((f) => sanctionKindOf(f.rule)));
  return kinds.has("ineligible") ? "ineligible" : kinds.has("order") ? "order" : null;
}

export const SANCTION_REFUSALS = [
  "reportSanctionNone",
  "reportSanctionOtherSide",
  "reportSanctionApplied",
  "reportSanctionNotApplied",
  "reportSanctionIncomplete",
  "reportSanctionNoBoards",
] as const;
export type SanctionRefusal = (typeof SANCTION_REFUSALS)[number];

export interface SanctionBoard {
  id: string;
  boardNumber: number;
  result: string;
  whiteIsHome: boolean | null;
}

export type SanctionPlan =
  | { ok: false; code: SanctionRefusal }
  | {
      ok: true;
      kind: SanctionKind;
      /** The official scores to write (null clears one). */
      official: { boardPairingId: string; officialResult: "WHITE_WIN_FORFEIT" | "BLACK_WIN_FORFEIT" | null }[];
      /** The side's findings after the step. */
      findings: LineupFinding[];
      /** The boards the sanction covers. */
      boards: number[];
    };

const hasApplied = (f: LineupFinding) => f.sanction === "applied";

/**
 * Plan the director's sanction step for `side` (`lift`: take it back).
 * `own` / `other`: the two lineups' findings; `tooLow`: `nominatedTooLow` of
 * the side's lineup.
 */
export function sanctionPlan(input: {
  side: LineupSideKey;
  lift: boolean;
  own: readonly LineupFinding[];
  other: readonly LineupFinding[];
  boards: readonly SanctionBoard[];
  tooLow: readonly number[];
  userId: string | null;
  now: Date;
}): SanctionPlan {
  const at = input.now.toISOString();
  const sanctionable = (f: LineupFinding) => sanctionKindOf(f.rule) !== null;
  const own = input.own.map((f) => ({ ...f }));

  if (input.lift) {
    const applied = own.filter((f) => sanctionable(f) && hasApplied(f));
    if (applied.length === 0) return { ok: false, code: "reportSanctionNotApplied" };
    const covered = new Set(applied.flatMap((f) => f.sanctionBoards ?? input.boards.map((b) => b.boardNumber)));
    // A § 15 (3) Satz 1 sanction still standing on the side keeps its official score.
    const keep = own.some((f) => f.rule === "minPlayers" && hasApplied(f));
    for (const f of applied) Object.assign(f, { sanction: "lifted", sanctionById: input.userId, sanctionAt: at });
    const official = keep
      ? []
      : input.boards.filter((b) => covered.has(b.boardNumber)).map((b) => ({ boardPairingId: b.id, officialResult: null }));
    return { ok: true, kind: sideSanctionKind(applied)!, official, findings: own, boards: [...covered].sort((a, b) => a - b) };
  }

  const candidates = own.filter(sanctionable);
  const kind = sideSanctionKind(candidates);
  if (kind === null) return { ok: false, code: "reportSanctionNone" };
  if (candidates.some(hasApplied)) return { ok: false, code: "reportSanctionApplied" };
  if (input.other.some(hasApplied)) return { ok: false, code: "reportSanctionOtherSide" };
  if (input.boards.length === 0 || input.boards.some((b) => b.result === "NOT_PLAYED")) return { ok: false, code: "reportSanctionIncomplete" };
  const hit = kind === "ineligible" ? input.boards.map((b) => b.boardNumber) : [...input.tooLow];
  if (hit.length === 0) return { ok: false, code: "reportSanctionNoBoards" };
  const hitSet = new Set(hit);
  const official = shortSideOfficialResults(
    input.boards.filter((b) => hitSet.has(b.boardNumber)),
    input.side,
  );
  const boards = [...hitSet].sort((a, b) => a - b);
  for (const f of candidates) Object.assign(f, { sanction: "applied", sanctionById: input.userId, sanctionAt: at, sanctionBoards: boards });
  return { ok: true, kind, official, findings: own, boards };
}

/** What the director's button offers for one side (the match card): the sanction, the boards it covers, whether it stands. */
export interface SanctionOption {
  kind: SanctionKind;
  /** The boards it covers (applied: as written; else as it would be written). */
  boards: number[];
  applied: boolean;
}

/** The sanction option of a side (null: no finding calls for one, or nothing to score). Pure. */
export function sanctionOption(findings: readonly LineupFinding[], tooLow: readonly number[], boardNumbers: readonly number[]): SanctionOption | null {
  const candidates = findings.filter((f) => sanctionKindOf(f.rule) !== null);
  const applied = candidates.filter(hasApplied);
  if (applied.length > 0) {
    return { kind: sideSanctionKind(applied)!, boards: [...new Set(applied.flatMap((f) => f.sanctionBoards ?? boardNumbers))].sort((a, b) => a - b), applied: true };
  }
  const kind = sideSanctionKind(candidates);
  if (kind === null || boardNumbers.length === 0) return null;
  const boards = kind === "ineligible" ? [...boardNumbers].sort((a, b) => a - b) : [...tooLow];
  return boards.length > 0 ? { kind, boards, applied: false } : null;
}

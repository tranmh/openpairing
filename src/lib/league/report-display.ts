/**
 * How a surface shows a league match's results (Phase 5 review M1, m19):
 * the per-match marks of the pairing views, the kiosk, the latest-results
 * ticker, the Excel pairings and the match card. The rule of what is shown is
 * `reportVisibility` (match-decided.ts) — this module only applies it to a
 * match's rows:
 *
 * - `report: "unconfirmed"` — a captain report the director has not approved
 *   (ENTERED, CONFIRMED, DISPUTED): shown, marked;
 * - `report: "held"` — the same report on a public surface of a division
 *   that does not release results before approval: the results are not
 *   shown (`hideHeldResults`: every board open, the score 0–0);
 * - `official: true` — a board carries the director's official score
 *   (`BoardPairing.officialResult`, differing from the played result): the
 *   match score is the official one, so the boards shown as played do not add
 *   up to it.
 *
 * Pure: the client components import it.
 */
import { reportVisibility, type ResultView } from "./match-decided";

export interface MatchResultMarks {
  /** Absent: shown as entered (no captain report, or an approved one). */
  report?: "unconfirmed" | "held";
  /** Absent: every board scores its played result. */
  official?: true;
}

export interface MarkableBoard {
  result: string;
  officialResult?: string | null;
}

/** Whether a board's official score differs from its played result. */
export function boardHasOfficialScore(b: MarkableBoard): boolean {
  return b.officialResult !== null && b.officialResult !== undefined && b.officialResult !== b.result;
}

/** The marks of a match for `view` (see the module comment). Empty for a match shown as entered. */
export function matchResultMarks(
  match: { reportStatus?: string | null; boardPairings?: readonly MarkableBoard[] },
  view: ResultView,
): MatchResultMarks {
  const visibility = reportVisibility(match.reportStatus, view);
  const marks: MatchResultMarks = {};
  if (visibility !== "shown") marks.report = visibility;
  if (visibility !== "held" && (match.boardPairings ?? []).some(boardHasOfficialScore)) marks.official = true;
  return marks;
}

/**
 * A match whose results a public view holds back: every board open
 * (NOT_PLAYED, no official score), the score 0–0. Other fields unchanged.
 */
export function hideHeldResults<
  M extends { homeScore: number; awayScore: number; boardPairings: readonly (B & MarkableBoard)[] },
  B,
>(match: M): M {
  return {
    ...match,
    homeScore: 0,
    awayScore: 0,
    boardPairings: match.boardPairings.map((b) => ({ ...b, result: "NOT_PLAYED", ...("officialResult" in b ? { officialResult: null } : {}) })),
  };
}

/** Whether any match of a list awaits approval (the only case a release flag has to be read for). */
export { reportAwaitsApproval } from "./match-decided";

/**
 * Whether a match's board names are public in a lineup division (Phase 6
 * review M1; the rule and its callers: `public-lineup-players.ts`).
 */
export function matchLineupsPublic(input: {
  lineupDivision: boolean;
  releaseLineups: boolean;
  /** The match's boards (none: a lineup is missing). */
  boards: readonly { result: string }[];
  /** Its result is held back from the public (`reportVisibility` "held"). */
  held: boolean;
}): boolean {
  if (!input.lineupDivision) return true;
  if (input.boards.length === 0) return false;
  if (input.releaseLineups) return true;
  return !input.held && input.boards.some((b) => b.result !== "NOT_PLAYED");
}


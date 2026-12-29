/**
 * Pure client decisions of late entry (docs/plans/arbiter-flexibility.md,
 * Phase 4): what the add-player / add-team form and the move dialog offer for
 * the rounds a late entrant missed, the `missedRounds` they send, and what the
 * missed-rounds editor of an existing entrant may change. No DOM, no
 * requests (late-entry-api.ts holds those).
 */
import type { BlockPayload } from "@/components/blocks/blocks-logic";

/** A result a missed round can carry (src/lib/late-entry/missed-rounds.ts). */
export type LateEntryResult = "ZERO_POINT_BYE" | "HALF_POINT_BYE" | "BYE";

/**
 * - `before-start`: nothing to do;
 * - `byes` / `team-byes`: Swiss — each completed round gets a bye row;
 * - `roster`: a player of a team tournament joins a team's roster;
 * - `not-paired`: a fixed schedule or bracket — added, not paired automatically.
 */
export type LateEntryKind = "before-start" | "byes" | "team-byes" | "roster" | "not-paired";

/** GET /api/tournaments/[id]/late-entry[?entity=team]. */
export interface LateEntryInfo {
  kind: LateEntryKind;
  completedRounds: number[];
  openRound: number | null;
  allowedResults: LateEntryResult[];
  defaultResult: LateEntryResult;
  fideMode: string;
  notice: BlockPayload | null;
  /** A WAM's groups, for the entrant to join (F-A5); empty elsewhere. */
  wamGroups?: string[];
}

/** One entry of `missedRounds` at creation (add player / team, move). */
export interface MissedRound {
  roundNumber: number;
  result: LateEntryResult;
}

/** The arbiter's choice per completed round (round number → result). */
export type MissedRoundsSelection = Record<number, LateEntryResult>;

/** GET …/players/[playerId]/missed-rounds (and the team twin). */
export interface MissedRoundsState {
  kind: LateEntryKind;
  editable: boolean;
  allowedResults: LateEntryResult[];
  fideMode: string;
  rounds: { roundNumber: number; result: LateEntryResult | null; hasGame: boolean }[];
}

/** The editor's choice per round: a result, or `null` (no bye). */
export type MissedRoundsEdit = Record<number, LateEntryResult | null>;

/** One entry of the PUT body: `result: null` removes the bye of that round. */
export interface MissedRoundChange {
  roundNumber: number;
  result: LateEntryResult | null;
}

/** Does the kind take missed-round results (a Swiss entrant or Swiss team)? */
export function takesMissedRounds(kind: LateEntryKind): boolean {
  return kind === "byes" || kind === "team-byes";
}

/**
 * The ENTRY_TOURNAMENT_COMPLETED block of a finished tournament (F-A2), or
 * null: an add would be refused, so every place that offers one shows it
 * first — whatever the kind, before the start too (F-B10: a tournament set
 * COMPLETED by hand with no round played).
 */
export function entryClosedNotice(info: LateEntryInfo | null): BlockPayload | null {
  return info?.notice?.code === "ENTRY_TOURNAMENT_COMPLETED" ? info.notice : null;
}

/** Is a "Missed rounds" section shown (Swiss, at least one completed round)? */
export function showsMissedRounds(info: LateEntryInfo | null): info is LateEntryInfo {
  return info !== null && takesMissedRounds(info.kind) && info.completedRounds.length > 0;
}

/** The result a round starts with: the server's default when allowed, else the first allowed one. */
export function initialResult(info: Pick<LateEntryInfo, "allowedResults" | "defaultResult">): LateEntryResult {
  return info.allowedResults.includes(info.defaultResult) || info.allowedResults.length === 0
    ? info.defaultResult
    : info.allowedResults[0];
}

/** Every completed round preset to the default (zero points). */
export function defaultSelection(info: LateEntryInfo | null): MissedRoundsSelection {
  if (!showsMissedRounds(info)) return {};
  const result = initialResult(info);
  return Object.fromEntries(info.completedRounds.map((r) => [r, result]));
}

/**
 * The `missedRounds` the add sends: one entry per completed round, in round
 * order (a round without a choice gets the default). Nothing where the kind
 * takes no missed rounds — the server would answer 400.
 */
export function missedRoundsBody(info: LateEntryInfo | null, selection: MissedRoundsSelection): MissedRound[] {
  if (!showsMissedRounds(info)) return [];
  const fallback = initialResult(info);
  return [...info.completedRounds]
    .sort((a, b) => a - b)
    .map((roundNumber) => ({ roundNumber, result: selection[roundNumber] ?? fallback }));
}

/** Does FIDE mode narrow the choice (a note says why)? */
export function fideNarrowed(info: Pick<LateEntryInfo, "fideMode">): boolean {
  return info.fideMode === "ACTIVE";
}

/** The i18n key (namespace `tournament`) of a result's label; a team's full bye reads differently. */
export function resultLabelKey(result: LateEntryResult | null, entity: "player" | "team" = "player"): string {
  if (result === null) return "lateEntry.resultNone";
  if (result === "BYE" && entity === "team") return "lateEntry.result.TEAM_BYE";
  return RESULT_LABEL_KEYS[result];
}

const RESULT_LABEL_KEYS: Record<LateEntryResult, string> = {
  ZERO_POINT_BYE: "lateEntry.result.ZERO_POINT_BYE",
  HALF_POINT_BYE: "lateEntry.result.HALF_POINT_BYE",
  BYE: "lateEntry.result.BYE",
};

/** Value of the "no bye" option of the editor's Select (a Select value is a string). */
export const NO_BYE = "NONE";

/** A round of the editor can be changed: the entrant takes missed rounds and has no game there. */
export function roundEditable(state: Pick<MissedRoundsState, "editable">, round: { hasGame: boolean }): boolean {
  return state.editable && !round.hasGame;
}

/** The editor starts from what is stored. */
export function initialEdit(state: MissedRoundsState | null): MissedRoundsEdit {
  if (!state) return {};
  return Object.fromEntries(state.rounds.map((r) => [r.roundNumber, r.result]));
}

/**
 * The editor's options for a round: "no bye", the allowed results, and the
 * stored result even when FIDE mode no longer allows it (so the Select shows
 * what is there).
 */
export function editOptions(
  state: Pick<MissedRoundsState, "allowedResults">,
  stored: LateEntryResult | null,
): (LateEntryResult | null)[] {
  const options: (LateEntryResult | null)[] = [null, ...state.allowedResults];
  if (stored !== null && !state.allowedResults.includes(stored)) options.push(stored);
  return options;
}

/** The PUT body: only the editable rounds whose choice differs from what is stored, in round order. */
export function changedMissedRounds(state: MissedRoundsState | null, edit: MissedRoundsEdit): MissedRoundChange[] {
  if (!state) return [];
  return state.rounds
    .filter((r) => roundEditable(state, r))
    .filter((r) => r.roundNumber in edit && edit[r.roundNumber] !== r.result)
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .map((r) => ({ roundNumber: r.roundNumber, result: edit[r.roundNumber] }));
}

/** Read a Select value back (the "no bye" option is `NO_BYE`). */
export function parseEditValue(value: string | null): LateEntryResult | null {
  if (value === null || value === NO_BYE) return null;
  return value as LateEntryResult;
}

/** The 2xx body of an add (player / team) after the start: the changes and the explained notice. */
export interface LateEntryAddResult {
  id: string;
  missedRounds?: unknown[];
  notice?: BlockPayload | null;
}

/** The notice an add / move answered, or null. */
export function noticeOf(body: { notice?: BlockPayload | null } | null | undefined): BlockPayload | null {
  return body?.notice ?? null;
}

/**
 * The explanation of a refused `.SWT` file (docs/plans/jonas-swt-overwrite-
 * remarks-age-class.md, A2b): for every `SwtParseError` code what was found,
 * where (round, board, the players and teams as the file names them), what
 * file the importer expects and what to do. Pure: it returns i18n keys of
 * the namespace `swtExplain` and their parameters; the route translates them
 * (`renderSwtExplanation` with a translate function). The `GROUP` record is
 * typed over the whole code union, so a new code without an explanation does
 * not compile (and `explain.test.ts` checks every key exists).
 */
import type { SwtErrorContext, SwtParseErrorCode, SwtParseErrorJson } from "./types";

/** The i18n namespace of every key below. */
export const SWT_EXPLAIN_NAMESPACE = "swtExplain";

/** Codes that share what the file should look like and what to do. */
export type SwtExplainGroup = "layout" | "limits" | "header" | "cards" | "team" | "type";

export const SWT_EXPLAIN_GROUP: Record<SwtParseErrorCode, SwtExplainGroup> = {
  TOO_SHORT: "layout",
  SIZE_MISMATCH: "layout",
  NO_ROUNDS: "header",
  NO_PLAYERS: "header",
  ROUNDS_PAIRED_EXCEED_ROUNDS: "header",
  TOO_MANY_PLAYERS: "limits",
  TOO_MANY_ROUNDS: "limits",
  BAD_COLOUR: "cards",
  UNKNOWN_OPPONENT: "cards",
  OPPONENT_MISMATCH: "cards",
  SAME_COLOUR: "cards",
  BOARD_MISMATCH: "cards",
  RESULT_MISMATCH: "cards",
  EMPTY_ROUND: "cards",
  TEAM_MISMATCH: "team",
  BOARD_OUTSIDE_MATCH: "team",
  UNSUPPORTED_TEAM_ENCODING: "team",
  TYPE_OVERRIDE_MISMATCH: "type",
};

export const SWT_EXPLAIN_GROUPS: readonly SwtExplainGroup[] = ["layout", "limits", "header", "cards", "team", "type"];

/** Every parameter a reason message may use; always all present (ICU needs them). */
export type SwtExplainParams = {
  round: number | string;
  board: number | string;
  a: string;
  b: string;
  team: string;
  found: number | string;
  expected: number | string;
};

export interface SwtWhere {
  round?: number;
  board?: number;
  /** Player names as the file has them (entry number in brackets). */
  players: string[];
  teams: string[];
}

export interface SwtExplanation {
  code: SwtParseErrorCode;
  group: SwtExplainGroup;
  reasonKey: string;
  expectedKey: string;
  whatToDoKey: string;
  params: SwtExplainParams;
  /** `null` when the refusal is about the file as a whole. */
  where: SwtWhere | null;
}

const UNKNOWN = "?";

function entryLabel(e: { number: number; name: string }): string {
  return e.name ? `${e.name} (#${e.number})` : `#${e.number}`;
}

/** The explanation of one refusal (`SwtParseError.toJSON()`). */
export function explainSwtParseError(error: SwtParseErrorJson): SwtExplanation {
  const ctx: SwtErrorContext = error.context ?? {};
  const group = SWT_EXPLAIN_GROUP[error.code];
  const players = (ctx.entries ?? []).map(entryLabel);
  const teams = (ctx.teams ?? []).map((t) => (t.name ? `${t.name} (#${t.number})` : `#${t.number}`));
  const where: SwtWhere | null =
    error.round !== undefined || ctx.board !== undefined || players.length > 0 || teams.length > 0
      ? {
          ...(error.round !== undefined ? { round: error.round } : {}),
          ...(ctx.board !== undefined ? { board: ctx.board } : {}),
          players,
          teams,
        }
      : null;
  return {
    code: error.code,
    group,
    reasonKey: `reason.${error.code}`,
    expectedKey: `expected.${group}`,
    whatToDoKey: `whatToDo.${group}`,
    params: {
      round: error.round ?? UNKNOWN,
      board: ctx.board ?? UNKNOWN,
      a: players[0] ?? UNKNOWN,
      b: players[1] ?? UNKNOWN,
      team: teams.join(", ") || UNKNOWN,
      found: ctx.found ?? UNKNOWN,
      expected: ctx.expected ?? UNKNOWN,
    },
    where,
  };
}

export type ExplainTranslate = (key: string, params?: Record<string, string | number>) => string;

/** The explained fields of a refusal's answer (`{ reason, where?, expected, whatToDo }`). */
export interface RenderedExplanation {
  reason: string;
  where?: string;
  expected: string;
  whatToDo: string;
}

/** "Round 3 · board 5 · players: …" from the `where.*` keys. */
export function renderWhere(where: SwtWhere | null, t: ExplainTranslate): string | undefined {
  if (!where) return undefined;
  const parts: string[] = [];
  if (where.round !== undefined) parts.push(t("where.round", { round: where.round }));
  if (where.board !== undefined) parts.push(t("where.board", { board: where.board }));
  if (where.teams.length > 0) parts.push(t("where.teams", { teams: where.teams.join(", ") }));
  if (where.players.length > 0) parts.push(t("where.players", { players: where.players.join(", ") }));
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** Translate an explanation with `t` (namespace `swtExplain`). */
export function renderSwtExplanation(x: SwtExplanation, t: ExplainTranslate): RenderedExplanation {
  const where = renderWhere(x.where, t);
  return {
    reason: t(x.reasonKey, x.params),
    ...(where ? { where } : {}),
    expected: t(x.expectedKey),
    whatToDo: t(x.whatToDoKey),
  };
}

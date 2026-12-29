import type { TournamentType } from "@/generated/prisma/client";

/**
 * Why a `.SWT` file was refused. Every failure of the decoder is one of these
 * codes, never a raw `TypeError` / `RangeError`: the route answers it with an
 * explained 400.
 */
export type SwtParseErrorCode =
  /** Shorter than the fixed header. */
  | "TOO_SHORT"
  /** The file size does not match the layout formula for its counts. */
  | "SIZE_MISMATCH"
  /** The header declares 0 rounds. */
  | "NO_ROUNDS"
  /** The header declares 0 entries, or every entry is the bye dummy. */
  | "NO_PLAYERS"
  /** More players than `MAX_PLAYERS` (`src/lib/trf/validation.ts`). */
  | "TOO_MANY_PLAYERS"
  /** More rounds than `MAX_ROUNDS` (`src/lib/trf/validation.ts`). */
  | "TOO_MANY_ROUNDS"
  /** The header has more rounds paired than planned. */
  | "ROUNDS_PAIRED_EXCEED_ROUNDS"
  /** A pairing card's colour byte is outside 0-4. */
  | "BAD_COLOUR"
  /** A pairing card's opponent number is outside 1…entries. */
  | "UNKNOWN_OPPONENT"
  /** Two cards of one game do not point at each other. */
  | "OPPONENT_MISMATCH"
  /** Both cards of one game have the same colour. */
  | "SAME_COLOUR"
  /** Both cards of one game disagree on the board. */
  | "BOARD_MISMATCH"
  /** Both cards of one game disagree on the result, or a result byte is outside 0-3. */
  | "RESULT_MISMATCH"
  /** A paired round in which no player has a card. */
  | "EMPTY_ROUND"
  /**
   * Team files: the team records, rosters or team cards disagree (a record's
   * number, a player's team, a roster place used twice, a player count, two
   * team cards that do not point at each other, a line-up place used twice).
   */
  | "TEAM_MISMATCH"
  /** Team files: a board game whose players are not the two teams' line-up of one match (or a reserve with a game). */
  | "BOARD_OUTSIDE_MATCH"
  /** Team files: a byte combination the one known sample does not show and the importer does not infer. */
  | "UNSUPPORTED_TEAM_ENCODING"
  /** `typeOverride` crosses the individual / team line (a team type for an individual file or vice versa). */
  | "TYPE_OVERRIDE_MISMATCH";

/** Where in the file a refusal was found, as far as the decoder knows it (`explain.ts` puts it into words). */
export interface SwtErrorContext {
  /** The players of the file concerned: entry number and name as the file has them. */
  entries?: { number: number; name: string }[];
  /** The teams of the file concerned: team number and name. */
  teams?: { number: number; name: string }[];
  /** The board (individual) or table (team) of the cards concerned. */
  board?: number;
  /** The value found (a size, a count, a code) and the one the layout expects. */
  found?: number | string;
  expected?: number | string;
}

/** The JSON of a refusal (a 400's `details`). */
export interface SwtParseErrorJson {
  code: SwtParseErrorCode;
  message: string;
  round?: number;
  context?: SwtErrorContext;
}

/** A refused `.SWT` file. `round` is the 1-based round of a card failure. */
export class SwtParseError extends Error {
  readonly code: SwtParseErrorCode;
  readonly round?: number;
  readonly context?: SwtErrorContext;

  constructor(code: SwtParseErrorCode, message: string, round?: number, context?: SwtErrorContext) {
    super(message);
    this.name = "SwtParseError";
    this.code = code;
    if (round !== undefined) this.round = round;
    if (context !== undefined) this.context = context;
  }

  /** The plain `{ code, message, round?, context? }` a route puts into a 400's `details`. */
  toJSON(): SwtParseErrorJson {
    return {
      code: this.code,
      message: this.message,
      ...(this.round === undefined ? {} : { round: this.round }),
      ...(this.context === undefined ? {} : { context: this.context }),
    };
  }
}

/** Every code, for the exhaustive explanation test. */
export const SWT_PARSE_ERROR_CODES = [
  "TOO_SHORT",
  "SIZE_MISMATCH",
  "NO_ROUNDS",
  "NO_PLAYERS",
  "TOO_MANY_PLAYERS",
  "TOO_MANY_ROUNDS",
  "ROUNDS_PAIRED_EXCEED_ROUNDS",
  "BAD_COLOUR",
  "UNKNOWN_OPPONENT",
  "OPPONENT_MISMATCH",
  "SAME_COLOUR",
  "BOARD_MISMATCH",
  "RESULT_MISMATCH",
  "EMPTY_ROUND",
  "TEAM_MISMATCH",
  "BOARD_OUTSIDE_MATCH",
  "UNSUPPORTED_TEAM_ENCODING",
  "TYPE_OVERRIDE_MISMATCH",
] as const satisfies readonly SwtParseErrorCode[];

/** The types a `.SWT` import can be overridden to. */
export type SwtTypeOverride =
  | typeof TournamentType.SWISS
  | typeof TournamentType.ROUND_ROBIN
  | typeof TournamentType.SWISS_TEAM
  | typeof TournamentType.RR_TEAM;

export interface SwtParseOptions {
  ratedFide?: boolean;
  ratedNational?: boolean;
  /** Tournament name when the file's header has none. */
  fallbackName?: string;
  /**
   * Wins over the file's round-robin flag. Must stay on the file's side of
   * the individual / team line (SWISS / ROUND_ROBIN for an individual file,
   * SWISS_TEAM / RR_TEAM for a team file), else `TYPE_OVERRIDE_MISMATCH`.
   */
  typeOverride?: SwtTypeOverride;
  /** The upload's file name: the last fallback for the tournament name (extension dropped). */
  fileName?: string;
}

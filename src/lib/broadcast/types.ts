// Shared shapes for the broadcast ingest pipeline. Everything downstream of
// "a parsed game update" (match → diff → ingest) consumes ParsedGame, so the
// PGN poller (Part A) and the LiveChess adapter (Part B) stay interchangeable
// sources. Plan: docs/plans/live-game-broadcast.md

export interface ParsedGame {
  /** Raw PGN tag pairs as they appeared in the source. */
  tags: Record<string, string>;
  /** Board number as reported by the source (`Board` tag), if numeric. */
  venueBoard: number | null;
  whiteName: string | null;
  blackName: string | null;
  /** Decisive/drawn result from tag or termination token; null while ongoing ("*"). */
  resultTag: "1-0" | "0-1" | "1/2-1/2" | null;
  /** Legal mainline SAN moves (normalized by replay; truncated at first illegal move). */
  sanMoves: string[];
  moveCount: number;
  /** FEN of the starting position (standard start unless FEN/Variant tags say otherwise). */
  startFen: string;
  /** FEN after the last legal mainline move. */
  currentFen: string;
  /**
   * Scharnagl number of the starting position: 518 for a standard start,
   * 0–959 for a Chess960 start, null when the FEN tag is not a recognizable
   * (Chess960) starting position.
   */
  chess960Sp: number | null;
  /** Remaining clock in seconds from the last `%clk` comment per side. */
  whiteClockSec: number | null;
  blackClockSec: number | null;
  /** Normalized PGN (tags + movetext incl. comments) for storage/diffing. */
  pgn: string;
  /** Non-fatal parse problem to surface in the arbiter UI (e.g. illegal move). */
  error: string | null;
}

/**
 * The slice of a Pairing/BoardPairing the matcher needs. Callers flatten team
 * rounds into one candidate per board with a venue-comparable board number
 * (match order × boards-per-team + board index).
 */
export interface CandidatePairing {
  id: string;
  boardNumber: number;
  whiteName: string;
  /** null for byes — bye candidates are never matched. */
  blackName: string | null;
  /** Has a result: of several games on one board (a knockout match) an open one is tried first. */
  decided?: boolean;
  /** Expected Chess960 start (resolved from tournament/round/pairing), if any. */
  chess960Sp?: number | null;
}

/**
 * Venue board N ↔ our board mapping, stored on BroadcastSource.boardMapping.
 * `manual` (venue board → candidate id) wins over `offset`.
 */
export interface BoardMapping {
  offset?: number;
  manual?: Record<string, string>;
}

export type MatchVia = "manual" | "board" | "names";

export type UnmatchedReason =
  | "no-board-or-names" // game carries neither a usable Board tag nor player names
  | "no-candidate" // nothing to match against (board out of range, names unknown)
  | "ambiguous-names" // multiple candidates fit the names equally well
  | "board-name-conflict" // Board tag points at a pairing whose players both disagree
  | "colors-reversed" // names fit exactly one pairing but with colors swapped
  | "duplicate-venue-board" // two source games claim the same venue board
  | "pairing-already-matched"; // another game in this batch already claimed the pairing

export interface MatchResult {
  game: ParsedGame;
  status: "MATCHED" | "UNMATCHED";
  /** CandidatePairing.id when matched, else null. */
  pairingId: string | null;
  via: MatchVia | null;
  reason: UnmatchedReason | null;
  /** Non-fatal flags, e.g. "chess960-sp-mismatch" (shown as lastError in the UI). */
  warnings: string[];
}

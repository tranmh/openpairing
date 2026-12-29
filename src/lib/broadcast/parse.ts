// Multi-game PGN parsing on top of chessops (no hand-rolled chess logic).
// chessops tolerates arbitrary garbage tokens; we replay the mainline to keep
// only legal moves, extract %clk clocks, and drop a truncated tail game that
// a mid-write fetch can produce.

import { makeFen } from "chessops/fen";
import {
  emptyHeaders,
  makePgn,
  parseComment,
  parsePgn,
  startingPosition,
  type Game,
  type PgnNodeData,
} from "chessops/pgn";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { fenToSp, STANDARD_SP } from "@/lib/chess960";
import type { ParsedGame } from "./types";

const RESULT_TAGS = new Set(["1-0", "0-1", "1/2-1/2"]);

/**
 * Parse a (possibly multi-game) PGN text into normalized ParsedGame entries.
 *
 * - A complete game's movetext always ends with a termination token (every
 *   live-PGN producer — DGT LiveChess, LiveChess Cloud, Lichess — writes "*"
 *   for ongoing games). When the raw text does not end on one, the fetch cut
 *   the file mid-write and only the tail game is dropped.
 * - An illegal/unparseable mainline move truncates the move list there and
 *   sets `error` (surfaced as lastError in the arbiter UI) instead of
 *   discarding the game.
 */
export function parseMultiGamePgn(text: string): ParsedGame[] {
  const games = parsePgn(text, emptyHeaders);
  if (games.length > 0 && !endsWithTerminationToken(text)) games.pop();
  return games.map(normalizeGame);
}

const TERMINATION_TOKENS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

function endsWithTerminationToken(text: string): boolean {
  const tokens = text.trimEnd().split(/\s+/);
  return TERMINATION_TOKENS.has(tokens[tokens.length - 1] ?? "");
}

function normalizeGame(game: Game<PgnNodeData>): ParsedGame {
  const tags: Record<string, string> = {};
  for (const [key, value] of game.headers) tags[key] = value;

  let error: string | null = null;

  const start = startingPosition(game.headers);
  if (start.isErr) {
    return {
      tags,
      venueBoard: parseVenueBoard(tags),
      whiteName: tags["White"] ?? null,
      blackName: tags["Black"] ?? null,
      resultTag: parseResultTag(tags["Result"]),
      sanMoves: [],
      moveCount: 0,
      startFen: "",
      currentFen: "",
      chess960Sp: null,
      whiteClockSec: null,
      blackClockSec: null,
      pgn: makePgn(game),
      error: `invalid starting position: ${start.error.message}`,
    };
  }

  const pos = start.value;
  const startFen = makeFen(pos.toSetup());

  const sanMoves: string[] = [];
  let whiteClockSec: number | null = null;
  let blackClockSec: number | null = null;

  for (const node of game.moves.mainline()) {
    const move = parseSan(pos, node.san);
    if (!move) {
      error = `illegal move at ply ${sanMoves.length + 1}: ${node.san}`;
      break;
    }
    const whiteJustMoved = pos.turn === "white";
    sanMoves.push(makeSanAndPlay(pos, move));

    for (const comment of node.comments ?? []) {
      const clock = parseComment(comment).clock;
      if (clock === undefined) continue;
      if (whiteJustMoved) whiteClockSec = clock;
      else blackClockSec = clock;
    }
  }

  return {
    tags,
    venueBoard: parseVenueBoard(tags),
    whiteName: tags["White"] ?? null,
    blackName: tags["Black"] ?? null,
    resultTag: parseResultTag(tags["Result"]),
    sanMoves,
    moveCount: sanMoves.length,
    startFen,
    currentFen: makeFen(pos.toSetup()),
    chess960Sp: tags["FEN"] ? fenToSp(tags["FEN"]) : STANDARD_SP,
    whiteClockSec,
    blackClockSec,
    pgn: makePgn(game),
    error,
  };
}

/**
 * Venue board number: `Board` tag (DGT LiveChess), with a fallback to the
 * `Round "R.B"` sub-number convention used by Lichess broadcasts and
 * chess-results.
 */
function parseVenueBoard(tags: Record<string, string>): number | null {
  const board = tags["Board"]?.trim();
  if (board && /^\d+$/.test(board)) {
    const n = Number.parseInt(board, 10);
    return n > 0 ? n : null;
  }
  const roundSub = tags["Round"]?.trim().match(/^\d+\.(\d+)$/);
  if (roundSub) {
    const n = Number.parseInt(roundSub[1], 10);
    return n > 0 ? n : null;
  }
  return null;
}

function parseResultTag(value: string | undefined): ParsedGame["resultTag"] {
  return value !== undefined && RESULT_TAGS.has(value)
    ? (value as ParsedGame["resultTag"])
    : null;
}

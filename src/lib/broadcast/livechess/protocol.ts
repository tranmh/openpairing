// DGT LiveChess 2 WebSocket protocol — message types + normalizer.
//
// LiveChess 2 exposes a JSON WebSocket API on the venue LAN (ws://host:1982/
// api/v1.0). The protocol is COMMUNITY-DOCUMENTED, NOT formally specified, so
// every field read here is defensive and the shapes below capture only what
// the ingest pipeline needs. Protocol quirks stay in THIS file; everything
// downstream consumes the shared `ParsedGame` (via parseMultiGamePgn), exactly
// like the PGN-polling path. See docs/plans/live-game-broadcast.md Part B.
//
// Strategy: a "feed" message carries the full current state of ONE board
// (names, board number, move list, clocks, result). We render it to a
// single-game PGN string and hand that to parseMultiGamePgn — so all
// chess/FEN/SAN/Chess960 logic lives in parse.ts and the LiveChess path
// yields byte-identical ParsedGame shapes. A takeback (shorter move list) or
// a clock-only update simply produces a different PGN; the ingest layer
// diffs/overwrites.

import { spToFen, STANDARD_SP } from "@/lib/chess960";
import { parseMultiGamePgn } from "../parse";
import type { ParsedGame } from "../types";

/** A player in the feed's `pairing` pair. All fields optional/tolerant. */
export interface LiveChessPlayer {
  fname?: string;
  lname?: string;
  title?: string;
  fideid?: number | string;
  federation?: string;
  rating?: number | string;
}

/**
 * One move in the feed's `moves` array. `time` is the clock remaining after
 * the move — observed in the wild as either a "H:MM:SS"/"MM:SS" string or a
 * number of milliseconds. Both are accepted; `clock` (seconds) is also taken.
 */
export interface LiveChessMove {
  san?: string;
  time?: string | number;
  clock?: number;
}

export interface LiveChessFeedParam {
  /** Board number on the venue floor (1-based). */
  board?: number;
  /** Round number (or an object carrying one). */
  round?: number | { name?: string; number?: number };
  pairing?: LiveChessPlayer[];
  moves?: LiveChessMove[];
  /** Game result token, "*" while live. */
  result?: string;
  /** Chess960 Scharnagl number (0–959); 518/absent = standard. */
  chess960?: number;
  /** Explicit starting FEN (wins over `chess960` when present). */
  startFen?: string;
  tournamentName?: string;
  event?: string;
}

export interface LiveChessMessage {
  response?: string;
  id?: number;
  param?: LiveChessFeedParam;
}

const RESULT_TOKENS = new Set(["1-0", "0-1", "1/2-1/2", "*"]);

/**
 * Parse a raw WS frame (string or already-parsed object) into a
 * LiveChessMessage, or null when it is not a JSON object. Never throws.
 */
export function parseLiveChessMessage(raw: string | object): LiveChessMessage | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  return obj as LiveChessMessage;
}

/** True when the message is a board "feed" carrying game state. */
export function isFeedMessage(msg: LiveChessMessage | null): msg is LiveChessMessage & {
  param: LiveChessFeedParam;
} {
  return !!msg && msg.response === "feed" && !!msg.param && typeof msg.param === "object";
}

function playerName(p: LiveChessPlayer | undefined): string | null {
  if (!p) return null;
  const last = (p.lname ?? "").trim();
  const first = (p.fname ?? "").trim();
  if (last && first) return `${last}, ${first}`;
  return last || first || null;
}

function roundNumber(round: LiveChessFeedParam["round"]): number | null {
  if (typeof round === "number") return round;
  if (round && typeof round === "object") return round.number ?? null;
  return null;
}

/**
 * Format a move's clock as a PGN `%clk H:MM:SS` value, or null when absent.
 * Accepts a "H:MM:SS"/"MM:SS" string, a milliseconds number (`time`), or a
 * seconds number (`clock`).
 */
function clkValue(move: LiveChessMove): string | null {
  if (typeof move.time === "string" && /^\d+(:\d{1,2}){1,2}$/.test(move.time.trim())) {
    return normalizeClkString(move.time.trim());
  }
  let seconds: number | null = null;
  if (typeof move.time === "number" && Number.isFinite(move.time)) {
    seconds = Math.round(move.time / 1000); // ms → s
  } else if (typeof move.clock === "number" && Number.isFinite(move.clock)) {
    seconds = Math.round(move.clock);
  }
  if (seconds === null || seconds < 0) return null;
  return secondsToClk(seconds);
}

function normalizeClkString(s: string): string {
  const parts = s.split(":").map((p) => Number.parseInt(p, 10));
  let seconds: number;
  if (parts.length === 3) seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  else seconds = parts[0] * 60 + parts[1];
  return secondsToClk(seconds);
}

function secondsToClk(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function escapeTag(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Render a LiveChess feed param to a single-game PGN string. Tags carry the
 * venue board, round, player names, result, and (for Chess960) Variant + FEN.
 * Movetext interleaves `%clk` comments when the feed provides clocks.
 *
 * The output is deliberately fed back through `parseMultiGamePgn`, so an
 * illegal/garbled move list degrades exactly like a polled PGN would.
 */
export function liveChessFeedToPgn(param: LiveChessFeedParam): string {
  const tags: Array<[string, string]> = [];
  const event = param.tournamentName ?? param.event;
  if (event) tags.push(["Event", event]);

  const rnd = roundNumber(param.round);
  const board = typeof param.board === "number" && param.board > 0 ? param.board : null;
  // "round.board" sub-number convention so parse.ts can recover the venue
  // board even if a downstream tool drops the Board tag.
  if (rnd !== null) tags.push(["Round", board !== null ? `${rnd}.${board}` : `${rnd}`]);
  if (board !== null) tags.push(["Board", String(board)]);

  const white = playerName(param.pairing?.[0]);
  const black = playerName(param.pairing?.[1]);
  tags.push(["White", white ?? "?"]);
  tags.push(["Black", black ?? "?"]);

  const result = param.result && RESULT_TOKENS.has(param.result) ? param.result : "*";
  tags.push(["Result", result]);

  // Chess960 starting position.
  const startFen = chess960StartFen(param);
  if (startFen) {
    tags.push(["Variant", "Chess960"]);
    tags.push(["FEN", startFen]);
    tags.push(["SetUp", "1"]);
  }

  const header = tags.map(([k, v]) => `[${k} "${escapeTag(v)}"]`).join("\n");
  const movetext = buildMovetext(param.moves ?? [], result);
  return `${header}\n\n${movetext}\n`;
}

function chess960StartFen(param: LiveChessFeedParam): string | null {
  if (param.startFen && param.startFen.trim()) return param.startFen.trim();
  if (
    typeof param.chess960 === "number" &&
    Number.isInteger(param.chess960) &&
    param.chess960 >= 0 &&
    param.chess960 <= 959 &&
    param.chess960 !== STANDARD_SP
  ) {
    return spToFen(param.chess960);
  }
  return null;
}

function buildMovetext(moves: LiveChessMove[], result: string): string {
  const parts: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const san = (moves[i].san ?? "").trim();
    if (!san) break; // a gap in the move list ends the legal prefix
    if (i % 2 === 0) parts.push(`${i / 2 + 1}.`);
    parts.push(san);
    const clk = clkValue(moves[i]);
    if (clk) parts.push(`{[%clk ${clk}]}`);
  }
  parts.push(result);
  return parts.join(" ");
}

/**
 * Normalize a LiveChess feed message to a ParsedGame (the shared ingest
 * shape), or null when the message is not a usable feed. The board is matched
 * and stored downstream exactly like a polled-PGN game.
 */
export function normalizeLiveChessFeed(raw: string | object): ParsedGame | null {
  const msg = parseLiveChessMessage(raw);
  if (!isFeedMessage(msg)) return null;
  const pgn = liveChessFeedToPgn(msg.param);
  const games = parseMultiGamePgn(pgn);
  return games[0] ?? null;
}

// Client-safe replay of a single stored game PGN into per-ply positions for
// the game viewer. Pure chessops, no DB — runs in the browser.

import { makeFen } from "chessops/fen";
import { emptyHeaders, parseComment, parsePgn, startingPosition } from "chessops/pgn";
import { makeSanAndPlay, parseSan } from "chessops/san";
import type { Move } from "chessops/types";
import { makeSquare } from "chessops/util";

export interface ReplayPly {
  san: string;
  /** FEN after this ply. */
  fen: string;
  /** Algebraic from/to squares of the move (for board highlighting). */
  from: string | null;
  to: string | null;
  /** %clk of the side that just moved, when present. */
  clockSec: number | null;
}

export interface GameReplay {
  startFen: string;
  plies: ReplayPly[];
}

function moveSquares(move: Move): { from: string | null; to: string | null } {
  if ("role" in move && !("from" in move)) {
    // drop move (never in OTB broadcast, but keep total)
    return { from: null, to: makeSquare(move.to) };
  }
  const normal = move as Extract<Move, { from: number }>;
  return { from: makeSquare(normal.from), to: makeSquare(normal.to) };
}

/**
 * Replay the first game in `pgn`. Mirrors parse.ts tolerance: an illegal
 * move ends the replay instead of throwing; an unusable start position
 * yields an empty replay with the standard start.
 */
export function replayGame(pgn: string): GameReplay {
  const game = parsePgn(pgn, emptyHeaders)[0];
  if (!game) {
    return { startFen: "", plies: [] };
  }
  const start = startingPosition(game.headers);
  if (start.isErr) {
    return { startFen: "", plies: [] };
  }
  const pos = start.value;
  const startFen = makeFen(pos.toSetup());
  const plies: ReplayPly[] = [];

  for (const node of game.moves.mainline()) {
    const move = parseSan(pos, node.san);
    if (!move) break;
    const { from, to } = moveSquares(move);
    const san = makeSanAndPlay(pos, move);
    let clockSec: number | null = null;
    for (const comment of node.comments ?? []) {
      const clock = parseComment(comment).clock;
      if (clock !== undefined) clockSec = clock;
    }
    plies.push({ san, fen: makeFen(pos.toSetup()), from, to, clockSec });
  }

  return { startFen, plies };
}

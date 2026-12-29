// Change detection so unchanged games cause zero DB writes (and no
// broadcastRevision bump) on every poll.

/** The stored fields a poll can change — subset of BroadcastGame. */
export interface GameDiffFields {
  pgn: string;
  currentFen: string;
  moveCount: number;
  resultTag: string | null;
  whiteClockSec: number | null;
  blackClockSec: number | null;
}

export function gameChanged(prev: GameDiffFields, next: GameDiffFields): boolean {
  return (
    prev.moveCount !== next.moveCount ||
    prev.currentFen !== next.currentFen ||
    prev.resultTag !== next.resultTag ||
    prev.whiteClockSec !== next.whiteClockSec ||
    prev.blackClockSec !== next.blackClockSec ||
    prev.pgn !== next.pgn
  );
}

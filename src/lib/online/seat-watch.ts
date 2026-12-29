// Finding 91 (docs/plans/offline-single-binary.md, Phase 5): an open game
// stream must not outlive the identity that opened it. Requests re-check the
// visitor on every call (`visitor.ts`), so a move, an action or a chat
// message of a revoked slip is refused at once; an open SSE stream would
// otherwise keep delivering the game and its chat for as long as it stays
// open. The stream keeps the identity it was opened with and re-checks the
// seat when the tournament's slips change (re-issue, revoke:
// `access-slips/revocations.ts`) and every `SEAT_RECHECK_MS` (a slip that
// expired, a player withdrawn, a tournament finished); when the seat is gone
// it is closed (`onLost`, once).

import { onSlipsChanged } from "@/lib/access-slips/revocations";
import { seatOf, type SeatedGame } from "./seat";
import type { Seat } from "./types";
import { playerIdsOfIdentity, type VisitorIdentity } from "./visitor";

export const SEAT_RECHECK_MS = 60_000;

export interface SeatWatch {
  tournamentId: string;
  identity: VisitorIdentity;
  game: SeatedGame;
  seat: Seat;
  onLost: () => void;
  intervalMs?: number;
  /** The re-check (tests pass a stand-in). */
  resolve?: (tournamentId: string, identity: VisitorIdentity) => Promise<ReadonlySet<string>>;
}

/** Starts watching; returns the stop function (idempotent). */
export function watchVisitorSeat({ tournamentId, identity, game, seat, onLost, intervalMs = SEAT_RECHECK_MS, resolve = playerIdsOfIdentity }: SeatWatch): () => void {
  let stopped = false;
  let checking: Promise<void> | null = null;
  let again = false;
  const check = (): void => {
    if (stopped) return;
    if (checking) {
      again = true; // a change during a check: check once more after it
      return;
    }
    checking = resolve(tournamentId, identity)
      .then((ids) => {
        if (!stopped && seatOf(game, ids) !== seat) {
          stop();
          onLost();
        }
      })
      .catch(() => {
        // a failed read keeps the stream; the next trigger checks again
      })
      .finally(() => {
        checking = null;
        if (again) {
          again = false;
          check();
        }
      });
  };
  const off = onSlipsChanged(tournamentId, () => check());
  const timer = setInterval(check, intervalMs);
  timer.unref?.();
  function stop() {
    if (stopped) return;
    stopped = true;
    off();
    clearInterval(timer);
  }
  return stop;
}

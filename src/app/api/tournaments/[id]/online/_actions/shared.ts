// Online play (docs/plans/online-play.md, "HTTP contract"): what the arbiter
// routes under /api/tournaments/[id]/online share. Route-level code (private
// folder, not a route segment). The refusal body and the PGN download are
// in `@/lib/api/online` (shared with the player routes).

import { gameNotFound } from "@/lib/api/online";
import { exit } from "@/lib/api/route";
import { loadGame, type GameRow } from "@/lib/online/store";

export { onlineRefusal, pgnResponse } from "@/lib/api/online";

/** The game of this tournament; a missing game or another tournament's exits with 404. */
export async function tournamentGame(tournamentId: string, gameId: string): Promise<GameRow> {
  const row = await loadGame(gameId);
  if (!row || row.tournamentId !== tournamentId) exit(await gameNotFound());
  return row;
}

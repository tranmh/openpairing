// Online play (docs/plans/online-play.md, "HTTP contract"): what every player
// route under /api/public/tournaments/[slugOrId]/online shares — the
// published tournament with online play on, the visitor's Player rows, the
// game of that tournament and the visitor's seat. The refusal body and the
// PGN download are in `@/lib/api/online` (shared with the arbiter routes).
// Route-level code (private folder, not a route segment).

import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { gameNotFound, onlineRefusal } from "@/lib/api/online";
import { exit } from "@/lib/api/route";
import { resolveApiSession } from "@/lib/api-token/session";
import { loadGame, seatedGame, type GameRow } from "@/lib/online/store";
import { seatOf } from "@/lib/online/seat";
import type { Seat } from "@/lib/online/types";
import { readVisitorIdentity, resolveVisitorPlayerIds, type VisitorIdentity } from "@/lib/online/visitor";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";

export type OnlineTournament = NonNullable<Awaited<ReturnType<typeof resolvePublicTournamentForApi>>>;

/** The published tournament with online play on; anything else exits with 404. */
export async function onlineTournament(slugOrId: string): Promise<OnlineTournament> {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament || !tournament.onlinePlay) {
    const t = await getTranslations("apiError");
    exit(NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 }));
  }
  return tournament;
}

/**
 * The visitor's Player rows of the tournament: portal cookies, and the
 * signed-in user (cookie session or API token, through `resolveApiSession`;
 * a refused token exits with its status).
 */
export async function visitorPlayerIds(tournamentId: string): Promise<Set<string>> {
  return resolveVisitorPlayerIds(tournamentId, await sessionUserIdOrExit());
}

/** The signed-in user's id (cookie session or API token), null for none; a refused token exits with its status. */
async function sessionUserIdOrExit(): Promise<string | null> {
  const resolved = await resolveApiSession();
  if (resolved.kind === "denied") {
    const t = await getTranslations("apiError");
    exit(NextResponse.json({ error: t(resolved.errorKey) }, { status: resolved.status }));
  }
  return resolved.kind === "session" ? (resolved.session.user?.id ?? null) : null;
}

/** The visitor's identity as read now, for a stream that re-checks it later (finding 91, `online/seat-watch.ts`). */
export async function visitorIdentity(tournamentId: string): Promise<VisitorIdentity> {
  return readVisitorIdentity(tournamentId, await sessionUserIdOrExit());
}

export interface VisitorGame {
  tournament: OnlineTournament;
  row: GameRow;
  seat: Seat | null;
}

/** The game of the tournament (404 when missing or another tournament's) and the visitor's seat. */
export async function visitorGame(slugOrId: string, gameId: string): Promise<VisitorGame> {
  const tournament = await onlineTournament(slugOrId);
  const row = await loadGame(gameId);
  if (!row || row.tournamentId !== tournament.id) {
    exit(await gameNotFound());
  }
  const seat = seatOf(seatedGame(row), await visitorPlayerIds(tournament.id));
  return { tournament, row, seat };
}

export const isGameOver = (row: Pick<GameRow, "status">): boolean =>
  row.status === "FINISHED" || row.status === "ABORTED";

/** The seat, or exit with 403 `NO_SEAT`. */
export async function requireSeat(seat: Seat | null): Promise<Seat> {
  if (!seat) exit(await onlineRefusal("NO_SEAT"));
  return seat;
}

export { onlineRefusal, pgnResponse } from "@/lib/api/online";

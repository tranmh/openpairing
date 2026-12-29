// Online play (docs/plans/online-play.md, "HTTP contract"): the answers the
// player and the arbiter routes share — a refusal and a game's PGN download.

import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { GameRow } from "@/lib/online/store";

/** 409 `{ error, code }` (403 for `NO_SEAT`), the message from `online.errors.<code>`. */
export async function onlineRefusal(code: string, status?: number): Promise<Response> {
  const t = await getTranslations("online");
  return NextResponse.json({ error: t(`errors.${code}`), code }, { status: status ?? (code === "NO_SEAT" ? 403 : 409) });
}

/** 404 for a game that is missing or another tournament's. */
export async function gameNotFound(): Promise<Response> {
  return onlineRefusal("GAME_NOT_FOUND", 404);
}

/** The PGN download of a game (a raw download response). */
export function pgnResponse(pgn: string, row: Pick<GameRow, "id" | "round">): Response {
  const filename = `round-${row.round.roundNumber}-game-${row.id}.pgn`;
  return new Response(pgn, {
    headers: {
      "Content-Type": "application/x-chess-pgn; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

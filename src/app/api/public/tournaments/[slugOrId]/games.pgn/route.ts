import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { loadPublishedGames } from "@/lib/score-sheets/store";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/games.pgn";

/**
 * Public PGN download of all broadcast games (no auth, like other public
 * tournament reads). `?round=<n>` filters to one round. Games are served
 * as stored — full tags + movetext incl. %clk comments — for both
 * individual and team shapes.
 */
export const GET = route<Params>(LABEL, { ns: "common" }, async (request, { slugOrId }) => {
  const tournament = await resolvePublicTournament(slugOrId);

  const url = new URL(request.url);
  const roundParam = Number.parseInt(url.searchParams.get("round") ?? "", 10);
  const roundFilter = Number.isFinite(roundParam) && roundParam > 0 ? roundParam : null;

  const games = await db.broadcastGame.findMany({
    where: {
      round: {
        tournamentId: tournament.id,
        ...(roundFilter ? { roundNumber: roundFilter } : {}),
      },
    },
    orderBy: [{ round: { roundNumber: "asc" } }, { venueBoard: "asc" }],
    select: { pgn: true },
  });

  // The games the players confirmed from their score sheets; `?sheet=` is one of them.
  const sheet = url.searchParams.get("sheet");
  const confirmed = (await loadPublishedGames(tournament.id, roundFilter ?? undefined)).filter((g) => !sheet || g.id === sheet);
  const all = [...(sheet ? [] : games), ...confirmed];
  const body = all.map((g) => g.pgn.trimEnd()).join("\n\n") + (all.length > 0 ? "\n" : "");
  const slug = tournament.publicSlug ?? tournament.id;
  const filename = roundFilter ? `${slug}-round-${roundFilter}.pgn` : `${slug}.pgn`;

  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/x-chess-pgn; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
});

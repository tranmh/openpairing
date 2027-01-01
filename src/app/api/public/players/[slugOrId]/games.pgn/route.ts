import { NextResponse } from "next/server";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { route } from "@/lib/api/route";
import { filterGames, readGameFilters } from "@/lib/profile/game-filter";
import { loadProfileGames } from "@/lib/profile/games";
import { resolvePlayerProfile } from "@/lib/public/resolve-player-profile";

type Params = { slugOrId: string };

/** A profile's games as one PGN: the filters of its page, or one game (`?game=`). A hidden profile: 404. */
export const GET = route<Params>("GET /api/public/players/[slugOrId]/games.pgn", { ns: "common" }, async (request, { slugOrId }) => {
  const resolved = await resolvePlayerProfile(slugOrId);
  if (!resolved) return clubRowNotFound();
  const query = new URL(request.url).searchParams;
  const all = await loadProfileGames(resolved.kind === "canonical" ? resolved.profile.profileKey : resolved.profileKey);
  const one = query.get("game");
  const games = one ? all.filter((g) => g.id === one) : filterGames(all, readGameFilters((name) => query.get(name)));
  return new NextResponse(games.map((g) => `${g.pgn.trimEnd()}\n`).join("\n"), {
    headers: {
      "Content-Type": "application/x-chess-pgn; charset=utf-8",
      "Content-Disposition": 'attachment; filename="games.pgn"',
      "Cache-Control": "no-store",
    },
  });
});

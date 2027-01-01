/**
 * What the WAM group draw works with, the rating boost included. The only
 * read of `Player.wamRatingBoost` besides the backup and the test copy
 * (global omit, src/lib/db.ts); for the tournament's directors only.
 */
import type { SortingDisplay } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import type { WamPlayer } from "./group-assignment";

export type WamDrawPlayer = WamPlayer & { group: string | null };

export async function loadWamDrawPlayers(tournamentId: string, sortingDisplay: SortingDisplay, client: Pick<typeof db, "player"> = db): Promise<WamDrawPlayer[]> {
  const players = await client.player.findMany({
    where: { tournamentId, active: true },
    select: { id: true, name: true, ratingNational: true, ratingInternational: true, club: true, group: true, wamRatingBoost: true },
    orderBy: [{ startingRank: "asc" }, { id: "asc" }],
  });
  return players.map((p) => ({
    id: p.id,
    name: p.name,
    rating: getPlayerRating(p.ratingNational, p.ratingInternational, sortingDisplay),
    club: p.club ?? "",
    boost: p.wamRatingBoost,
    group: p.group,
  }));
}

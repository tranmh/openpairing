import { addressWhere } from "@/lib/main-tournament/address";
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";

export async function resolvePublicTournament(slugOrId: string) {
  const tournament = await db.tournament.findFirst({
    where: {
      ...PUBLISHED_TOURNAMENT_WHERE,
      ...addressWhere(slugOrId),
    },
    // The offline binary's season fact of a checked-out division (team leagues, Phase 6 review m1; `inLeagueSeason`).
    omit: { remoteLeagueSeason: false },
  });

  if (!tournament) notFound();
  return tournament;
}

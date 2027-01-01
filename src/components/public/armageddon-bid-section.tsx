import { db } from "@/lib/db";
import { ArmageddonBidCard } from "./armageddon-bid-card";

/**
 * A player's bids for Black on the public pages: nothing unless the
 * tournament lets its players bid and has an Armageddon to play. Whose games
 * they are the card asks for itself (the portal's sign-in or the own account).
 */
export async function ArmageddonBidSection({ tournamentId }: { tournamentId: string }) {
  const open = await db.pairing.count({
    where: {
      result: "NOT_PLAYED",
      round: { tournamentId, koTiebreakStage: "ARMAGEDDON", tournament: { koArmageddonBidding: true } },
    },
  });
  return open > 0 ? <ArmageddonBidCard slugOrId={tournamentId} /> : null;
}

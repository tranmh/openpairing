import { addressWhere } from "@/lib/main-tournament/address";
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";

/**
 * Resolve a tournament by slug or ID without calling notFound().
 * Returns the tournament or null. Used by API routes. DRAFT tournaments are
 * treated as non-existent on public surfaces.
 *
 * `checkout: true` (the portal's player writes, `src/lib/public/run-on-site.ts`)
 * adds `checkedOutAt`, which every whole-row read omits (`SYNC_COLUMNS_OMIT`,
 * docs/plans/offline-single-binary.md, finding 51). Such a row is never
 * answered whole; without the option the read is exactly as before.
 */
export async function resolvePublicTournamentForApi(slugOrId: string, options?: { checkout?: boolean }) {
  return db.tournament.findFirst({
    where: {
      ...PUBLISHED_TOURNAMENT_WHERE,
      ...addressWhere(slugOrId),
    },
    ...(options?.checkout ? { omit: { checkedOutAt: false } } : {}),
  });
}

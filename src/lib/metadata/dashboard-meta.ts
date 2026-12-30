import { cache } from "react";
import { db } from "@/lib/db";
import type { TournamentMeta } from "@/lib/metadata/tournament-meta";
import { getTournamentAccess } from "@/lib/tournament-access";

/**
 * The dashboard pages' metadata: null for a visitor who may not open the
 * tournament in the dashboard. Next resolves `generateMetadata` also for a page
 * whose layout redirects, so an unguarded title gives away a draft's name.
 */
export const getTournamentMeta = cache(
  async (id: string): Promise<TournamentMeta | null> => {
    if (!(await getTournamentAccess(id))) return null;
    return db.tournament.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        event: { select: { name: true, publicSlug: true } },
        categoryConfigs: { select: { id: true, name: true } },
      },
    });
  },
);

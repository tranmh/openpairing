import { addressWhere } from "@/lib/main-tournament/address";
import { cache } from "react";
import type { Tournament } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";

export type TournamentMeta = {
  id: string;
  name: string;
  event: { name: string; publicSlug: string } | null;
  categoryConfigs: { id: string; name: string }[];
};

/** What the public pages' description and structured data say as well. */
export type PublicTournamentMeta = TournamentMeta &
  Pick<Tournament, "publicSlug" | "type" | "isMatch" | "rounds" | "location" | "dateFrom" | "dateTo">;

/**
 * The public pages' metadata (`<title>`): only a publicly visible tournament
 * names itself — a DRAFT or a test copy (docs/plans/arbiter-flexibility.md,
 * Phase 6) 404s, and its name must not leak through the 404 page's title.
 */
export const getPublicTournamentMeta = cache(
  async (slugOrId: string): Promise<PublicTournamentMeta | null> => {
    return db.tournament.findFirst({
      where: { ...addressWhere(slugOrId), ...PUBLISHED_TOURNAMENT_WHERE },
      select: {
        id: true,
        name: true,
        event: { select: { name: true, publicSlug: true } },
        categoryConfigs: { select: { id: true, name: true } },
        publicSlug: true,
        type: true,
        isMatch: true,
        rounds: true,
        location: true,
        dateFrom: true,
        dateTo: true,
      },
    });
  },
);

export const getEventMeta = cache(
  async (slugOrId: string): Promise<{ id: string; name: string } | null> => {
    return db.event.findFirst({
      where: { OR: [{ id: slugOrId }, { publicSlug: slugOrId }] },
      select: { id: true, name: true },
    });
  },
);

export function tournamentContexts(t: TournamentMeta): string[] {
  return t.event ? [t.name, t.event.name] : [t.name];
}

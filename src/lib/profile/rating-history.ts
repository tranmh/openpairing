import { db } from "@/lib/db";
import {
  buildRatingHistorySeries,
  type RatingHistoryPoint,
} from "@/lib/dwz/rating-history-series";
import type { RatingListType } from "@/generated/prisma/client";

/**
 * Import-based rating history for a player, one series per rating type. Built
 * from RatingHistorySnapshot (populated by the DWZ/FIDE imports), so it works
 * even for a player who never played a tournament on this system.
 *
 * Subject identity: DWZ is keyed by `pkz`, the FIDE_* types by `fideId`. A type
 * whose key is null (player has no DSB / no FIDE id) yields an empty series and
 * skips its query. Each query is bounded to one person's handful of change
 * points, so there is no pagination / memory concern here.
 */

export interface RatingHistorySeriesByType {
  DWZ: RatingHistoryPoint[];
  FIDE_STANDARD: RatingHistoryPoint[];
  FIDE_RAPID: RatingHistoryPoint[];
  FIDE_BLITZ: RatingHistoryPoint[];
}

const TYPE_KEYS = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
] as const satisfies readonly RatingListType[];

export async function loadRatingHistory({
  pkz,
  fideId,
}: {
  pkz: string | null;
  fideId: string | null;
}): Promise<RatingHistorySeriesByType> {
  const result: RatingHistorySeriesByType = {
    DWZ: [],
    FIDE_STANDARD: [],
    FIDE_RAPID: [],
    FIDE_BLITZ: [],
  };

  await Promise.all(
    TYPE_KEYS.map(async (type) => {
      const subjectKey = type === "DWZ" ? pkz : fideId;
      if (!subjectKey) return;
      const rows = await db.ratingHistorySnapshot.findMany({
        where: { type, subjectKey },
        orderBy: { observedAt: "asc" },
        select: {
          observedAt: true,
          rating: true,
          dwzIndex: true,
          validityPeriod: true,
          correctedAt: true,
        },
      });
      result[type] = buildRatingHistorySeries(rows);
    }),
  );

  return result;
}

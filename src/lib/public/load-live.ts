import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import {
  LIVE_PERIOD_MAX_DAYS,
  isLiveTournament,
  recentResultSince,
  todayAsStoredDay,
} from "@/lib/public/live-status";

/** Rounds with a result entered or changed since `since`. A bye is set by the pairing, so it proves nothing. */
export function recentResultWhere(since: Date): Prisma.RoundWhereInput {
  return {
    OR: [
      {
        pairings: {
          some: {
            updatedAt: { gte: since },
            result: { notIn: ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] },
          },
        },
      },
      {
        teamPairings: {
          some: {
            updatedAt: { gte: since },
            OR: [{ homeScore: { gt: 0 } }, { awayScore: { gt: 0 } }],
          },
        },
      },
    ],
  };
}

/**
 * The ids of the published tournaments that are live now (`live-status.ts`),
 * of all or of `among`: with the id of a live further stage also the id of its
 * main tournament (docs/plans/one-tournament-stages-weights-profile.md). The dates in the query only narrow the candidates;
 * the rule itself is `isLiveTournament`.
 */
export async function loadLiveTournamentIds(
  among?: string[],
  now: Date = new Date(),
): Promise<Set<string>> {
  if (among && among.length === 0) return new Set();
  const today = todayAsStoredDay(now);
  const earliestStart = new Date(today.getTime() - (LIVE_PERIOD_MAX_DAYS - 1) * 86_400_000);
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const recent = recentResultWhere(recentResultSince(now));

  const rows = await db.tournament.findMany({
    where: {
      ...PUBLISHED_TOURNAMENT_WHERE,
      status: "IN_PROGRESS",
      ...(among ? { AND: { OR: [{ id: { in: among } }, { followUpOf: { is: { mainId: { in: among } } } }] } } : {}),
      OR: [
        { dateFrom: { gte: earliestStart, lt: tomorrow } },
        { roundsList: { some: recent } },
      ],
    },
    select: {
      id: true,
      followUpOf: { select: { mainId: true } },
      status: true,
      dateFrom: true,
      dateTo: true,
      roundsList: { where: recent, take: 1, select: { id: true } },
    },
  });
  return new Set(
    rows
      .filter((t) => isLiveTournament({ ...t, hasRecentResult: t.roundsList.length > 0 }, now))
      .flatMap((t) => (t.followUpOf ? [t.id, t.followUpOf.mainId] : [t.id])),
  );
}

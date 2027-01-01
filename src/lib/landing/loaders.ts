import { ALL_STAGES_COMPLETED, LISTED_TOURNAMENT_WHERE, mainSqlFragment } from "@/lib/main-tournament/where";
import { Prisma } from "@/generated/prisma/client";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { getStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { loadLiveTournamentIds } from "@/lib/public/load-live";
import { movedOutRowSql } from "@/lib/event/moved-out";
import type {
  ActivityItem,
  LandingHighlight,
  LeaderboardEntry,
  LiveStanding,
  PublicStats,
  TournamentTimeseriesPoint,
} from "@/lib/landing/types";

// Static landing data (stats, activity, leaderboards) does NOT depend on the
// reader's URL filter. Without unstable_cache, every reader running through
// the landing page would re-issue these queries — under massive concurrent
// traffic that flattens Postgres. Each loader is wrapped with a tagged cache
// so writes can revalidate them via revalidateTag(...).

const STATS_TAG = "landing:stats";
const ACTIVITY_TAG = "landing:activity";
const LEADERBOARDS_TAG = "landing:leaderboards";
const HIGHLIGHTS_TAG = "landing:highlights";
const LIVE_STANDINGS_TAG = "landing:live";
const TIMESERIES_TAG = "landing:timeseries";

const TIMESERIES_MONTHS = 12;

const ACTIVITY_LIMIT = 15;
const ACTIVITY_SCAN = 30;
const LEADERBOARD_LIMIT = 10;
const HIGHLIGHTS_LIMIT = 8;
const LIVE_LIMIT = 3;

async function loadLandingStatsUncached(): Promise<PublicStats> {
  const [
    totalTournaments,
    totalPlayers,
    totalGames,
    biggestRow,
    organizerRows,
  ] = await Promise.all([
    db.tournament.count({ where: { ...LISTED_TOURNAMENT_WHERE } }),
    db.player.count({ where: { tournament: { ...LISTED_TOURNAMENT_WHERE } } }),
    db.pairing.count({
      where: {
        result: { not: "NOT_PLAYED" },
        round: { tournament: { ...PUBLISHED_TOURNAMENT_WHERE } },
      },
    }),
    db.tournament.findFirst({
      where: { ...LISTED_TOURNAMENT_WHERE },
      select: {
        id: true,
        name: true,
        publicSlug: true,
        _count: { select: { players: true } },
      },
      orderBy: { players: { _count: "desc" } },
    }),
    db.tournament.groupBy({
      by: ["createdById"],
      where: { ...LISTED_TOURNAMENT_WHERE },
      _count: { _all: true },
      orderBy: { _count: { createdById: "desc" } },
      take: 1,
    }),
  ]);

  let mostActiveOrganizer: { name: string; count: number } | null = null;
  if (organizerRows.length > 0) {
    const top = organizerRows[0]!;
    const user = await db.user.findUnique({
      where: { id: top.createdById },
      select: { name: true },
    });
    if (user) mostActiveOrganizer = { name: user.name ?? "—", count: top._count._all };
  }

  return {
    totalTournaments,
    totalPlayers,
    totalGames,
    biggest: biggestRow
      ? {
          id: biggestRow.id,
          name: biggestRow.name,
          publicSlug: biggestRow.publicSlug,
          playerCount: biggestRow._count.players,
        }
      : null,
    mostActiveOrganizer,
  };
}

async function loadLandingActivityUncached(): Promise<ActivityItem[]> {
  const [created, completedTournaments, completedRounds] = await Promise.all([
    db.tournament.findMany({
      where: { ...LISTED_TOURNAMENT_WHERE },
      select: {
        id: true,
        name: true,
        publicSlug: true,
        createdAt: true,
        registrationOpen: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: ACTIVITY_SCAN,
    }),
    db.tournament.findMany({
      where: { ...LISTED_TOURNAMENT_WHERE, ...ALL_STAGES_COMPLETED },
      select: { id: true, name: true, publicSlug: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: ACTIVITY_SCAN,
    }),
    db.round.findMany({
      where: { status: "COMPLETED", tournament: { ...PUBLISHED_TOURNAMENT_WHERE } },
      select: {
        updatedAt: true,
        roundNumber: true,
        tournament: { select: { id: true, name: true, publicSlug: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: ACTIVITY_SCAN,
    }),
  ]);

  const items: ActivityItem[] = [];
  for (const t of created) {
    items.push({
      type: "TOURNAMENT_CREATED",
      at: t.createdAt.toISOString(),
      tournamentId: t.id,
      tournamentName: t.name,
      publicSlug: t.publicSlug,
    });
    if (t.registrationOpen) {
      items.push({
        type: "REGISTRATION_OPENED",
        at: t.updatedAt.toISOString(),
        tournamentId: t.id,
        tournamentName: t.name,
        publicSlug: t.publicSlug,
      });
    }
  }
  for (const t of completedTournaments) {
    items.push({
      type: "TOURNAMENT_COMPLETED",
      at: t.updatedAt.toISOString(),
      tournamentId: t.id,
      tournamentName: t.name,
      publicSlug: t.publicSlug,
    });
  }
  for (const r of completedRounds) {
    items.push({
      type: "ROUND_COMPLETED",
      at: r.updatedAt.toISOString(),
      tournamentId: r.tournament.id,
      tournamentName: r.tournament.name,
      publicSlug: r.tournament.publicSlug,
      roundNumber: r.roundNumber,
    });
  }
  items.sort((a, b) => (a.at < b.at ? 1 : -1));
  return items.slice(0, ACTIVITY_LIMIT);
}

interface LeaderboardRow {
  playerId: string;
  name: string;
  wins: bigint;
  events: bigint;
  points: number | null;
}

/** A player moved within an event (A's withdrawn row + B's row) counts that
 *  event once in `events`: the moved-out row (src/lib/event/moved-out.ts) is
 *  skipped when its other row is in a published tournament too. */
const LANDING_MOVED_OUT = movedOutRowSql({
  player: "pl",
  tournament: "t",
  otherTournamentFilter: `mo_t."visibility" = 'PUBLISHED'`,
});

async function loadLandingLeaderboardsUncached(): Promise<LeaderboardEntry[]> {
  const rows = await db.$queryRaw<LeaderboardRow[]>`
    WITH player_results AS (
      SELECT
        p."whitePlayerId" AS "playerId",
        CASE
          WHEN p.result IN ('WHITE_WIN', 'WHITE_WIN_FORFEIT', 'BYE') THEN 1.0
          WHEN p.result IN ('DRAW', 'DRAW_FORFEIT', 'HALF_POINT_BYE') THEN 0.5
          ELSE 0.0
        END AS pts,
        CASE WHEN p.result IN ('WHITE_WIN', 'WHITE_WIN_FORFEIT', 'BYE') THEN 1 ELSE 0 END AS win
      FROM "Pairing" p
      JOIN "Round" r ON r.id = p."roundId"
      JOIN "Tournament" t ON t.id = r."tournamentId"
      WHERE p."whitePlayerId" IS NOT NULL
        AND p.result <> 'NOT_PLAYED'
        AND t."visibility" = 'PUBLISHED'
        AND t."isTestCopy" = false
      UNION ALL
      SELECT
        p."blackPlayerId" AS "playerId",
        CASE
          WHEN p.result IN ('BLACK_WIN', 'BLACK_WIN_FORFEIT') THEN 1.0
          WHEN p.result IN ('DRAW', 'DRAW_FORFEIT') THEN 0.5
          ELSE 0.0
        END AS pts,
        CASE WHEN p.result IN ('BLACK_WIN', 'BLACK_WIN_FORFEIT') THEN 1 ELSE 0 END AS win
      FROM "Pairing" p
      JOIN "Round" r ON r.id = p."roundId"
      JOIN "Tournament" t ON t.id = r."tournamentId"
      WHERE p."blackPlayerId" IS NOT NULL
        AND p.result <> 'NOT_PLAYED'
        AND t."visibility" = 'PUBLISHED'
        AND t."isTestCopy" = false
    ),
    aggregated AS (
      SELECT
        "playerId",
        SUM(pts)::float AS points,
        SUM(win)::bigint AS wins,
        COUNT(*)::bigint AS games
      FROM player_results
      WHERE "playerId" IS NOT NULL
      GROUP BY "playerId"
    ),
    name_events AS (
      SELECT pl.name, COUNT(DISTINCT COALESCE((SELECT sl."mainId" FROM "TournamentFollowUp" sl WHERE sl."targetId" = pl."tournamentId"), pl."tournamentId"))::bigint AS events
      FROM "Player" pl
      JOIN "Tournament" t ON t.id = pl."tournamentId"
      WHERE t."visibility" = 'PUBLISHED'
        AND t."isTestCopy" = false
        AND NOT ${LANDING_MOVED_OUT}
      GROUP BY pl.name
    )
    SELECT
      a."playerId",
      pl.name,
      a.wins,
      a.points,
      COALESCE(ne.events, 1::bigint) AS events
    FROM aggregated a
    JOIN "Player" pl ON pl.id = a."playerId"
    LEFT JOIN name_events ne ON ne.name = pl.name
    ORDER BY a.points DESC, a.wins DESC
    LIMIT ${LEADERBOARD_LIMIT};
  `;
  return rows.map((r) => ({
    playerId: r.playerId,
    name: r.name,
    wins: Number(r.wins),
    events: Number(r.events),
    points: Number(r.points ?? 0),
  }));
}

async function loadLandingHighlightsUncached(): Promise<LandingHighlight[]> {
  const rows = await db.highlight.findMany({
    where: {
      dismissedAt: null,
      revokedAt: null,
      player: { tournament: { ...PUBLISHED_TOURNAMENT_WHERE } },
    },
    orderBy: { createdAt: "desc" },
    take: HIGHLIGHTS_LIMIT,
    select: {
      id: true,
      type: true,
      payload: true,
      createdAt: true,
      player: {
        select: {
          name: true,
          tournament: { select: { id: true, name: true, publicSlug: true } },
        },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    payload: (r.payload ?? {}) as Record<string, unknown>,
    playerName: r.player.name,
    tournamentId: r.player.tournament.id,
    tournamentName: r.player.tournament.name,
    publicSlug: r.player.tournament.publicSlug,
    at: r.createdAt.toISOString(),
  }));
}

async function loadLiveStandingsUncached(): Promise<LiveStanding[]> {
  const liveIds = await loadLiveTournamentIds();
  if (liveIds.size === 0) return [];
  const tournaments = await db.tournament.findMany({
    where: { ...PUBLISHED_TOURNAMENT_WHERE, id: { in: [...liveIds] }, status: "IN_PROGRESS" },
    orderBy: { players: { _count: "desc" } },
    take: LIVE_LIMIT,
    select: { id: true, name: true, publicSlug: true },
  });

  const results = await Promise.all(
    tournaments.map(async (t): Promise<LiveStanding | null> => {
      const snap = await getStandingsSnapshot(t.id);
      // WAM groups and a grouped stage (open issues A12) have no overall top
      // three: their groups never played each other.
      if (snap.variant === "wam" || snap.variant === "grouped") return null;
      const top3 =
        snap.variant === "team"
          ? snap.rows.slice(0, 3).map((r) => ({ rank: r.rank, name: r.name, score: r.matchPoints }))
          : snap.rows.slice(0, 3).map((r) => ({ rank: r.rank, name: r.name, score: r.score }));
      return {
        tournamentName: t.name,
        publicSlug: t.publicSlug,
        currentRound: snap.round ?? 0,
        variant: snap.variant,
        top3,
      };
    }),
  );

  return results.filter((r): r is LiveStanding => r !== null);
}

interface TimeseriesRow {
  month: Date | string;
  count: bigint | number;
}

/** Format a Date or ISO/date string into a "YYYY-MM" month key (UTC). */
function monthKey(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

async function loadTournamentTimeseriesUncached(): Promise<
  TournamentTimeseriesPoint[]
> {
  // Bucket tournament creations by calendar month for the trailing 12 months.
  // The lower bound is `now() - 11 months` truncated to month, so the window
  // is exactly 12 buckets (11 prior months + the current month). Counts are
  // returned as bigint by Postgres COUNT(*) and coerced below.
  const rows = await db.$queryRaw<TimeseriesRow[]>`
    SELECT
      date_trunc('month', "createdAt" AT TIME ZONE 'UTC') AS month,
      COUNT(*)::bigint AS count
    FROM "Tournament" t
    WHERE ${Prisma.raw(mainSqlFragment("t"))} AND "createdAt" >= date_trunc('month', now() AT TIME ZONE 'UTC') - interval '11 months'
      AND "visibility" = 'PUBLISHED'
      AND "isTestCopy" = false
    GROUP BY month
    ORDER BY month ASC;
  `;

  const counts = new Map<string, number>();
  for (const r of rows) {
    counts.set(monthKey(r.month), Number(r.count));
  }

  // Gap-fill: build the contiguous list of the last 12 month keys ending at
  // the current month, defaulting missing months to 0. Ordered oldest→newest.
  const now = new Date();
  const points: TournamentTimeseriesPoint[] = [];
  for (let i = TIMESERIES_MONTHS - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = monthKey(d);
    points.push({ month: key, count: counts.get(key) ?? 0 });
  }
  return points;
}

export const loadLandingStats = unstable_cache(
  loadLandingStatsUncached,
  ["landing:stats:v1"],
  { tags: [STATS_TAG], revalidate: 300 },
);

export const loadLandingActivity = unstable_cache(
  loadLandingActivityUncached,
  ["landing:activity:v1"],
  { tags: [ACTIVITY_TAG], revalidate: 60 },
);

export const loadLandingLeaderboards = unstable_cache(
  loadLandingLeaderboardsUncached,
  ["landing:leaderboards:v1"],
  { tags: [LEADERBOARDS_TAG], revalidate: 300 },
);

export const loadLandingHighlights = unstable_cache(
  loadLandingHighlightsUncached,
  ["landing:highlights:v2"],
  { tags: [HIGHLIGHTS_TAG], revalidate: 60 },
);

export const loadLiveStandings = unstable_cache(
  loadLiveStandingsUncached,
  ["landing:live:v2"],
  { tags: [LIVE_STANDINGS_TAG], revalidate: 30 },
);

export const loadTournamentTimeseries = unstable_cache(
  loadTournamentTimeseriesUncached,
  ["landing:timeseries:v1"],
  { tags: [TIMESERIES_TAG], revalidate: 300 },
);

export const LANDING_CACHE_TAGS = {
  stats: STATS_TAG,
  activity: ACTIVITY_TAG,
  leaderboards: LEADERBOARDS_TAG,
  highlights: HIGHLIGHTS_TAG,
  live: LIVE_STANDINGS_TAG,
  timeseries: TIMESERIES_TAG,
} as const;

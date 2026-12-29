import { Navbar } from "@/components/nav/navbar";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingStats } from "@/components/landing/landing-stats";
import { LandingExplorer } from "@/components/landing/landing-explorer";
import { LandingSidebar } from "@/components/landing/landing-sidebar";
import { LiveTicker } from "@/components/landing/live-ticker";
import { SavedRow } from "@/components/landing/saved-row";
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import {
  PAGE_SIZE,
  parseFilter,
  parsePage,
  type FilterState,
} from "@/lib/landing/explorer-state";
import {
  loadLandingStats,
  loadLandingActivity,
  loadLandingLeaderboards,
  loadLandingHighlights,
  loadLiveStandings,
  loadTournamentTimeseries,
} from "@/lib/landing/loaders";
import type { Prisma } from "@/generated/prisma/client";
import type {
  PublicTournament,
  TournamentListResponse,
} from "@/lib/landing/types";

async function loadTournaments(
  filter: FilterState,
  page: number,
): Promise<TournamentListResponse> {
  const where: Prisma.TournamentWhereInput = { ...PUBLISHED_TOURNAMENT_WHERE };
  if (filter.q) {
    where.OR = [
      { name: { contains: filter.q, mode: "insensitive" } },
      { location: { contains: filter.q, mode: "insensitive" } },
      { organizer: { contains: filter.q, mode: "insensitive" } },
    ];
  }
  if (filter.types.length) where.type = { in: filter.types };
  if (filter.statuses.length) where.status = { in: filter.statuses };

  let orderBy: Prisma.TournamentOrderByWithRelationInput;
  switch (filter.sort) {
    case "date_asc":
      orderBy = { dateFrom: { sort: "asc", nulls: "last" } };
      break;
    case "name_asc":
      orderBy = { name: "asc" };
      break;
    case "size_desc":
      orderBy = { players: { _count: "desc" } };
      break;
    case "date_desc":
    default:
      orderBy = { dateFrom: { sort: "desc", nulls: "last" } };
  }

  const [items, total, byTypeRaw, byStatusRaw] = await Promise.all([
    db.tournament.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        type: true,
        status: true,
        location: true,
        latitude: true,
        longitude: true,
        dateFrom: true,
        dateTo: true,
        rounds: true,
        publicSlug: true,
        registrationOpen: true,
        registrationDeadline: true,
        timeControlType: true,
        federation: true,
        organizer: true,
        heroImageUrl: true,
        _count: { select: { players: true } },
        event: { select: { id: true, name: true, publicSlug: true } },
      },
    }),
    db.tournament.count({ where }),
    db.tournament.groupBy({
      by: ["type"],
      where: { ...where, type: undefined },
      _count: { _all: true },
    }),
    db.tournament.groupBy({
      by: ["status"],
      where: { ...where, status: undefined },
      _count: { _all: true },
    }),
  ]);

  const byType: Record<string, number> = {};
  for (const r of byTypeRaw) byType[r.type] = r._count._all;
  const byStatus: Record<string, number> = {};
  for (const r of byStatusRaw) byStatus[r.status] = r._count._all;

  return {
    items: items.map<PublicTournament>((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      status: t.status,
      location: t.location,
      latitude: t.latitude,
      longitude: t.longitude,
      dateFrom: t.dateFrom ? t.dateFrom.toISOString() : null,
      dateTo: t.dateTo ? t.dateTo.toISOString() : null,
      rounds: t.rounds,
      publicSlug: t.publicSlug,
      registrationOpen: t.registrationOpen,
      registrationDeadline: t.registrationDeadline ? t.registrationDeadline.toISOString() : null,
      timeControlType: t.timeControlType,
      federation: t.federation,
      organizer: t.organizer,
      heroImageUrl: t.heroImageUrl,
      playerCount: t._count.players,
      event: t.event,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
    facets: { byType, byStatus },
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") params.set(k, v);
    else if (Array.isArray(v) && v.length > 0) params.set(k, v.join(","));
  }
  const filter = parseFilter(params);
  const page = parsePage(params);

  const [stats, initialList, activity, leaderboards, highlights, live, timeseries] =
    await Promise.all([
      loadLandingStats(),
      loadTournaments(filter, page),
      loadLandingActivity(),
      loadLandingLeaderboards(),
      loadLandingHighlights(),
      loadLiveStandings(),
      loadTournamentTimeseries(),
    ]);

  return (
    <div className="bg">
      <Navbar variant="public" />
      <LandingHero totalTournaments={stats.totalTournaments} />
      <LiveTicker initial={live} />
      <LandingStats stats={stats} timeseries={timeseries} />
      <div className="bg-2col">
        <main className="main">
          <SavedRow />
          <LandingExplorer initial={initialList} />
        </main>
        <div className="side">
          <LandingSidebar activity={activity} leaderboards={leaderboards} highlights={highlights} />
        </div>
      </div>
    </div>
  );
}

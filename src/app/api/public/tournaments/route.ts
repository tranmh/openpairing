import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { loadLiveTournamentIds } from "@/lib/public/load-live";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { route } from "@/lib/api/route";

const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 60;

const SORTS = ["date_desc", "date_asc", "size_desc", "name_asc"] as const;
type Sort = (typeof SORTS)[number];

const STATUSES = ["SETUP", "IN_PROGRESS", "COMPLETED"] as const;

function clampInt(raw: string | null, def: number, min: number, max: number): number {
  const n = parseInt(raw ?? "", 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

function multiParam<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is T => (allowed as readonly string[]).includes(s));
}

function parseDate(raw: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const GET = route(
  "GET /api/public/tournaments",
  { ns: "apiError" },
  async (request) => {
    const { searchParams } = new URL(request.url);

    const q = (searchParams.get("q") ?? "").trim();
    const types = multiParam(searchParams.get("type"), TOURNAMENT_TYPES);
    const statuses = multiParam(searchParams.get("status"), STATUSES);
    const dateFrom = parseDate(searchParams.get("dateFrom"));
    const dateTo = parseDate(searchParams.get("dateTo"));
    const sortRaw = (searchParams.get("sort") ?? "date_desc") as Sort;
    const sort: Sort = (SORTS as readonly string[]).includes(sortRaw) ? sortRaw : "date_desc";
    const page = clampInt(searchParams.get("page"), 1, 1, 10_000);
    const pageSize = clampInt(searchParams.get("pageSize"), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);

    const where: Prisma.TournamentWhereInput = { ...PUBLISHED_TOURNAMENT_WHERE };
    if (q.length > 0) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { location: { contains: q, mode: "insensitive" } },
        { organizer: { contains: q, mode: "insensitive" } },
      ];
    }
    if (types.length > 0) where.type = { in: types };
    if (statuses.length > 0) where.status = { in: statuses };
    if (dateFrom || dateTo) {
      where.dateFrom = {};
      if (dateFrom) (where.dateFrom as Prisma.DateTimeNullableFilter).gte = dateFrom;
      if (dateTo) (where.dateFrom as Prisma.DateTimeNullableFilter).lte = dateTo;
    }

    let orderBy: Prisma.TournamentOrderByWithRelationInput;
    switch (sort) {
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
        skip: (page - 1) * pageSize,
        take: pageSize,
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
      // Facet counts: omit each filter from its own counter so the chip can
      // show "(N) Swiss" even after the user already selected another filter.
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

    const liveIds = await loadLiveTournamentIds(items.filter((t) => t.status === "IN_PROGRESS").map((t) => t.id));

    const byType: Record<string, number> = {};
    for (const row of byTypeRaw) byType[row.type] = row._count._all;
    const byStatus: Record<string, number> = {};
    for (const row of byStatusRaw) byStatus[row.status] = row._count._all;

    return NextResponse.json(
      {
        items: items.map((t) => ({
          id: t.id,
          name: t.name,
          type: t.type,
          status: t.status,
          live: liveIds.has(t.id),
          location: t.location,
          latitude: t.latitude,
          longitude: t.longitude,
          dateFrom: t.dateFrom,
          dateTo: t.dateTo,
          rounds: t.rounds,
          publicSlug: t.publicSlug,
          registrationOpen: t.registrationOpen,
          registrationDeadline: t.registrationDeadline,
          timeControlType: t.timeControlType,
          federation: t.federation,
          organizer: t.organizer,
          heroImageUrl: t.heroImageUrl,
          playerCount: t._count.players,
          event: t.event,
        })),
        total,
        page,
        pageSize,
        facets: { byType, byStatus },
      },
      {
        // Identical filter URLs are CDN-cacheable. The route issues 4 queries
        // per request (findMany + count + 2× groupBy); with thousands of
        // concurrent readers, this header is what stops Postgres falling over.
        // stale-while-revalidate keeps the page snappy during background
        // re-validation after writes.
        headers: {
          "Cache-Control":
            "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  },
);

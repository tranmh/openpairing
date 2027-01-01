import { LISTED_TOURNAMENT_WHERE, WHOLE_STATUS_SELECT, wholeStatus, wholeStatusWhere } from "@/lib/main-tournament/where";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { MAP_CAP, toMapTournament, type MapTournament } from "@/lib/landing/map-data";
import { loadLiveTournamentIds } from "@/lib/public/load-live";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { route } from "@/lib/api/route";

const STATUSES = ["SETUP", "IN_PROGRESS", "COMPLETED"] as const;

function multiParam<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is T => (allowed as readonly string[]).includes(s));
}

export const GET = route(
  "GET /api/public/tournaments/map",
  { ns: "apiError" },
  async (request) => {
    const { searchParams } = new URL(request.url);

    const q = (searchParams.get("q") ?? "").trim();
    const types = multiParam(searchParams.get("type"), TOURNAMENT_TYPES);
    const statuses = multiParam(searchParams.get("status"), STATUSES);

    // Mirror the list route's filter building, then require coordinates so the
    // map only ever loads pinned tournaments.
    const where: Prisma.TournamentWhereInput = {
      ...LISTED_TOURNAMENT_WHERE,
      latitude: { not: null },
      longitude: { not: null },
    };
    if (q.length > 0) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { location: { contains: q, mode: "insensitive" } },
        { organizer: { contains: q, mode: "insensitive" } },
      ];
    }
    if (types.length > 0) where.type = { in: types };
    if (statuses.length > 0) where.AND = wholeStatusWhere(statuses);

    const [rows, matched] = await Promise.all([
      db.tournament.findMany({
        where,
        take: MAP_CAP,
        select: {
          id: true,
          name: true,
          publicSlug: true,
          latitude: true,
          longitude: true,
          status: true,
          ...WHOLE_STATUS_SELECT,
          type: true,
        },
      }),
      db.tournament.count({ where }),
    ]);

    const liveIds = await loadLiveTournamentIds(rows.filter((t) => wholeStatus(t) === "IN_PROGRESS").map((t) => t.id));
    const points = rows
      .map((t) => toMapTournament({ ...t, status: wholeStatus(t), live: liveIds.has(t.id) }))
      .filter((p): p is MapTournament => p !== null);

    return NextResponse.json(
      {
        points,
        returned: points.length,
        matched,
        capped: matched > points.length,
      },
      {
        // Same CDN-cacheable contract as the list route: identical filter URLs
        // are absorbed by the edge so Postgres doesn't field every reader.
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
    );
  },
);

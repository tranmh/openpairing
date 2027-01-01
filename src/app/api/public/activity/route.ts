import { ALL_STAGES_COMPLETED, LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { route } from "@/lib/api/route";

// Runs on every request, as it always has. Until the route-helper sweep this
// file exported `revalidate = 60`, but the handler called getTranslations()
// first, which reads headers() and opted the route out of prerendering, so
// the revalidate never took effect and no Cache-Control was set. route()
// translates lazily, so without this marker the revalidate would start
// caching. Whether caching is wanted is an open follow-up
// (docs/plans/maintainability-refactoring.md, Issue 2).
export const dynamic = "force-dynamic";

export interface ActivityItem {
  type: "TOURNAMENT_CREATED" | "TOURNAMENT_COMPLETED" | "ROUND_COMPLETED" | "REGISTRATION_OPENED";
  at: string;
  tournamentId: string;
  tournamentName: string;
  publicSlug: string;
  /** Round number when the activity is round-related. */
  roundNumber?: number;
}

const LIMIT = 15;
const SCAN = 30;

export const GET = route(
  "GET /api/public/activity",
  { ns: "apiError" },
  async () => {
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
        take: SCAN,
      }),
      db.tournament.findMany({
        where: { ...LISTED_TOURNAMENT_WHERE, ...ALL_STAGES_COMPLETED },
        select: { id: true, name: true, publicSlug: true, updatedAt: true },
        orderBy: { updatedAt: "desc" },
        take: SCAN,
      }),
      db.round.findMany({
        where: { status: "COMPLETED", tournament: { ...PUBLISHED_TOURNAMENT_WHERE } },
        select: {
          updatedAt: true,
          roundNumber: true,
          tournament: { select: { id: true, name: true, publicSlug: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: SCAN,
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
    return NextResponse.json({ items: items.slice(0, LIMIT) });
  },
);

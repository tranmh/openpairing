/**
 * The public JSON of the league pages (docs/plans/team-leagues.md, Phase 6):
 * the routes under `/api/public/tournaments/[slugOrId]/…` and
 * `/api/public/events/[slug]/…` answer with exactly what the public pages
 * show — the same loaders, the same release rules, nothing else.
 *
 * Caching: like the other public JSON lists (`/api/public/tournaments`,
 * the map), a short shared cache — `public, s-maxage=60,
 * stale-while-revalidate=300`: a result approved appears within a minute.
 */
import { NextResponse } from "next/server";
import { notFound } from "next/navigation";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { loadPublicLeagueDivision, type PublicLeagueDivision } from "./public-division-load";

export const LEAGUE_JSON_CACHE = "public, s-maxage=60, stale-while-revalidate=300";

export function leagueJson(body: unknown): NextResponse {
  return NextResponse.json(body, { headers: { "Cache-Control": LEAGUE_JSON_CACHE } });
}

/** The published league division behind `slugOrId`; Next's 404 for anything else. */
export async function resolvePublicLeagueDivision(slugOrId: string): Promise<PublicLeagueDivision> {
  const tournament = await resolvePublicTournament(slugOrId);
  const division = await loadPublicLeagueDivision(tournament.id);
  if (!division) notFound();
  return division!;
}

/** The division as its public JSON names it (no setting beyond what the pages show). */
export function divisionHead(d: PublicLeagueDivision) {
  return { id: d.id, name: d.name, publicSlug: d.publicSlug, type: d.type, rounds: d.rounds, boardCount: d.boardCount };
}

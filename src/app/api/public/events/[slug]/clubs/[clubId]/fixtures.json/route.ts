import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { clubFixtures, fixtureJson } from "@/lib/league/fixtures";
import { loadPublicClubFixtures } from "@/lib/league/fixtures-public";

type Params = { slug: string; clubId: string };

/**
 * A club's matches across the published divisions of a season
 * (docs/plans/team-leagues.md, Phase 3), in calendar order; `?homeOnly=1`:
 * its home matches only. An unknown season or club: Next's empty 404.
 */
export const GET = route<Params>("GET /api/public/events/[slug]/clubs/[clubId]/fixtures.json", { ns: "common" }, async (request, { slug, clubId }) => {
  const loaded = await loadPublicClubFixtures(slug, clubId);
  if (!loaded) notFound();
  const { event, club, fixtures } = loaded!;
  const homeOnly = new URL(request.url).searchParams.get("homeOnly") === "1";
  return NextResponse.json({
    season: { id: event.id, name: event.name, publicSlug: event.publicSlug },
    club,
    fixtures: clubFixtures(fixtures, club.id, { homeOnly }).map((f) => fixtureJson(f, { remarks: "public", publicView: true })),
  });
});

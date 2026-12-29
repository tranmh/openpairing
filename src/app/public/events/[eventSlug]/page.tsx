import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { countEventParticipants, resolvePublicEvent } from "@/lib/public/resolve-event";
import { EventHub } from "@/components/public/event-hub";
import { isLeagueSeason } from "@/lib/league/season";
import { loadSeasonHub } from "@/lib/league/season-hub-load";
import { SeasonLigenplan } from "@/components/league/public/season-ligenplan";
import { LeagueOnlineOnly, leagueSeasonPagesOffline } from "@/components/league/public/online-only";

export default async function PublicEventPage({
  params,
}: {
  params: Promise<{ eventSlug: string }>;
}) {
  const { eventSlug } = await params;
  const event = await resolvePublicEvent(eventSlug);
  const participantCount = await countEventParticipants(event.tournaments);
  const hub = <EventHub event={event} participantCount={participantCount} />;
  if (!isLeagueSeason(event)) return hub;
  // A league season: the Ligenplan (Phase 6) and its clubs, each with its fixture list (Phase 3).
  const seasonKey = event.publicSlug ?? event.id;
  // The offline binary holds single divisions, not the season: its Ligenplan is online only.
  if (leagueSeasonPagesOffline()) {
    return (
      <>
        {hub}
        <LeagueOnlineOnly />
      </>
    );
  }
  const tree = await loadSeasonHub(event.id);
  return (
    <>
      {hub}
      <SeasonLigenplan tree={tree} statisticsHref={`/public/events/${seasonKey}/statistics`} />
      <SeasonClubs seasonKey={event.publicSlug ?? event.id} tournamentIds={event.tournaments.map((x) => x.id)} />
    </>
  );
}

/**
 * The clubs of a league season's published divisions, each linking to its
 * fixture list across the season (team leagues, Phase 3).
 */
async function SeasonClubs({ seasonKey, tournamentIds }: { seasonKey: string; tournamentIds: string[] }) {
  if (tournamentIds.length === 0) return null;
  const clubs = await db.leagueClub.findMany({
    where: { teams: { some: { tournamentId: { in: tournamentIds } } } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (clubs.length === 0) return null;
  const t = await getTranslations("fixtures");
  return (
    <section className="mx-auto max-w-6xl" style={{ padding: "0 32px 24px" }} aria-labelledby="season-clubs" data-testid="season-clubs">
      <h2 id="season-clubs" className="bg-h2" style={{ marginBottom: 10 }}>
        {t("clubsTitle")}
      </h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {clubs.map((c) => (
          <li key={c.id}>
            <Link href={`/public/events/${seasonKey}/clubs/${c.id}`} className="hover:underline">
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

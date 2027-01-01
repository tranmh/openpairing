import { MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { checkOwnership } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { EventForm } from "@/components/event/event-form";
import { EventMembersSection } from "@/components/event/event-members-section";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { SeasonPanel } from "@/components/league/season-panel";
import { isLeagueSeason, seasonDivisions } from "@/lib/league/season";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getEventMeta } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("pageTitle");
  const event = await getEventMeta(id);
  return {
    title: buildPageTitle({
      page: t("eventEdit"),
      contexts: event ? [event.name] : [],
    }),
  };
}

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const role = (session.user as { role?: string }).role ?? "";

  const event = await db.event.findUnique({
    where: { id },
    include: {
      tournaments: {
        where: MAIN_TOURNAMENT,
        select: {
          id: true,
          name: true,
          publicSlug: true,
          type: true,
          status: true,
          // A league season's divisions (team leagues, Phase 2).
          leagueLevel: true,
          promotionSlots: true,
          relegationSlots: true,
          parentDivisionId: true,
          playoffDivisionId: true,
          _count: { select: { teams: true } },
        },
        orderBy: { name: "asc" },
      },
      previousSeason: { select: { id: true, name: true } },
      nextSeason: { select: { id: true, name: true } },
    },
  });

  if (!event) notFound();
  // Same semantics as requireEventAccess on PUT /api/events/[id]: admin tier
  // always passes, ARBITER must own the event.
  if (!checkOwnership(role, session.user.id, event.createdById)) {
    redirect("/events");
  }

  const t = await getTranslations("event");

  const formData = {
    id: event.id,
    name: event.name,
    publicSlug: event.publicSlug,
    description: event.description ?? "",
    location: event.location ?? "",
    latitude: event.latitude,
    longitude: event.longitude,
    dateFrom: event.dateFrom?.toISOString().split("T")[0] ?? "",
    dateTo: event.dateTo?.toISOString().split("T")[0] ?? "",
    organizer: event.organizer ?? "",
    website: event.website ?? "",
    email: event.email ?? "",
    heroImageUrl: event.heroImageUrl ?? "",
    kind: event.kind,
    seasonLabel: event.seasonLabel ?? "",
  };

  return (
    <ContentWrapper>
      <h1 className="mb-6 text-2xl font-bold">{t("edit")}</h1>
      <div className="space-y-6">
        <EventForm
          initialData={formData}
          mode="edit"
          seasonLinked={event.kind === "LEAGUE_SEASON" && Boolean(event.previousSeason || event.nextSeason)}
        />
        {isLeagueSeason(event) && (
          <SeasonPanel
            season={{ id: event.id, name: event.name, seasonLabel: event.seasonLabel }}
            divisions={seasonDivisions(event.tournaments).map(({ _count, ...d }) => ({ ...d, teamCount: _count.teams }))}
            previousSeason={event.previousSeason}
            nextSeason={event.nextSeason}
          />
        )}
        <EventMembersSection eventId={event.id} members={event.tournaments} />
      </div>
    </ContentWrapper>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { ClubHeader } from "@/components/league/club-area/club-header";
import { EventForm } from "@/components/league/club-area/event-form";
import { canManageTournaments } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { leagueDay } from "@/lib/league/league-time";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { clubPageAccess } from "../../_access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tournament");
  return { title: buildPageTitle({ page: t("newTournament") }) };
}

/** A new tournament of the club, played by its members (a club admin who may run tournaments). */
export default async function NewClubTournamentPage({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const access = await clubPageAccess(clubId, "/tournaments/new", true);
  if (!canManageTournaments(access.role)) notFound();
  const members = await db.clubMember.findMany({ where: { clubId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const t = await getTranslations("tournament");
  return (
    <ContentWrapper>
      <ClubHeader access={access} active="tournaments" />
      <section className="bg-form-card" aria-labelledby="new-event">
        <h2 id="new-event">{t("newTournament")}</h2>
        <EventForm clubId={clubId} members={members} today={leagueDay(new Date())} />
      </section>
    </ContentWrapper>
  );
}

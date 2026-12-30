import Link from "next/link";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { ClubHeader } from "@/components/league/club-area/club-header";
import { EventFacts } from "@/components/league/club-area/event-facts";
import { canManageTournaments } from "@/lib/auth-helpers";
import { loadClubEvents } from "@/lib/club-rating/club-events";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { clubPageAccess } from "../_access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: t("tournaments") }) };
}

/** The club's own tournaments, for its members (docs/plans/club-rating.md, "Club area"). */
export default async function ClubTournamentsPage({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const access = await clubPageAccess(clubId, "/tournaments");
  const events = await loadClubEvents(clubId);
  const t = await getTranslations("clubRating");
  const tt = await getTranslations("tournament");
  const ta = await getTranslations("arbiterProfile.discovery");
  const groups = [
    { status: "IN_PROGRESS", title: tt("statusInProgress") },
    { status: "SETUP", title: ta("groupUpcoming") },
    { status: "COMPLETED", title: tt("statusCompleted") },
  ].map((g) => ({ ...g, events: events.filter((e) => e.status === g.status) }));

  return (
    <ContentWrapper>
      <ClubHeader access={access} active="tournaments" />
      {access.isAdmin && (
        <p className="mb-6 text-sm">
          {canManageTournaments(access.role) ? (
            <Link href={`/league/my/clubs/${clubId}/tournaments/new`} className="bg-btn acc" data-testid="club-new-tournament">
              {tt("newTournament")}
            </Link>
          ) : (
            t("errors.needsArbiter")
          )}
        </p>
      )}
      {events.length === 0 && <p className="text-sm text-muted-foreground">{tt("noTournaments")}</p>}
      {groups.map(
        (g) =>
          g.events.length > 0 && (
            <section key={g.status} className="bg-form-card" aria-labelledby={`events-${g.status}`}>
              <h2 id={`events-${g.status}`}>{g.title}</h2>
              <ul className="divide-y" data-testid={`club-events-${g.status}`}>
                {g.events.map((e) => (
                  <li key={e.id} className="py-3">
                    <Link href={`/league/my/clubs/${clubId}/tournaments/${e.id}`} className="block font-medium hover:underline">
                      {e.name}
                    </Link>
                    <EventFacts event={e} players={e.players} />
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </ContentWrapper>
  );
}

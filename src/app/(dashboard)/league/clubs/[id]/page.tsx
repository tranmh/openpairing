import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { ClubKindBadge } from "@/components/clubs/club-kind-badge";
import { canManageTournaments, checkOwnership, loadClubRatingAccess } from "@/lib/auth-helpers";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { ClubForm } from "@/components/league/club-form";
import { ClubVenues } from "@/components/league/club-venues";
import { OfficialsPanel } from "@/components/league/captain/officials-panel";
import { clubTeamDisplayName } from "@/lib/league/clubs";
import { loadLeagueClub, loadOfficialClubIds } from "@/lib/league/club-store";
import { clubAdminsPanelMode } from "@/lib/league/club-admins-panel";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("league");
  const session = await auth();
  const viewer = { id: session?.user?.id ?? "", role: (session?.user as { role?: string } | undefined)?.role ?? "" };
  const club = viewer.id ? await loadLeagueClub(id, viewer) : null;
  return { title: buildPageTitle({ page: club?.name ?? t("clubs.title") }) };
}

/**
 * One league club: its details and venues (editable by its creator or the
 * admin tier, read-only for other managers), its admins and the teams it
 * fields. The admins panel (team leagues, Phase 6 item 7) follows the club
 * officials routes (`clubAdminsPanelMode`): the club's admins and the
 * admin tier manage them; the creator gets a note (he appoints none, final
 * review B3); other organizers see no panel.
 */
export default async function LeagueClubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const role = (session.user as { role?: string }).role ?? "";
  if (!canManageTournaments(role)) redirect("/tournaments");

  // The club's own admins see its contact data too (`clubContactViewer`).
  const officialClubIds = await loadOfficialClubIds(session.user.id);
  const club = await loadLeagueClub(id, { id: session.user.id, role, officialClubIds });
  if (!club) notFound();
  const canEdit = checkOwnership(role, session.user.id, club.createdById);
  const adminsPanel = clubAdminsPanelMode({ role, userId: session.user.id, club, isClubAdmin: officialClubIds.has(club.id) });
  const rating = await loadClubRatingAccess(club.id, { id: session.user.id, role });
  const canUseRating = rating !== null && (rating.isAdmin || rating.member !== null);
  const t = await getTranslations("league");
  const tClubs = await getTranslations("clubs");
  const tr = await getTranslations("clubRating");
  const tc = await getTranslations("captain");
  const tApi = await getTranslations("leagueApi");

  return (
    <ContentWrapper>
      <p className="mb-2 text-sm">
        <Link href="/public/clubs?view=groups" className="hover:underline">
          ← {tClubs("viewGroups")}
        </Link>
      </p>
      <h1 className={canUseRating ? "mb-2 text-2xl font-bold" : "mb-6 text-2xl font-bold"}>
        {club.name} <ClubKindBadge kind="group" />
      </h1>
      {canUseRating && (
        <p className="mb-6 text-sm">
          <Link href={`/league/my/clubs/${club.id}/tournaments`} className="hover:underline" data-testid="club-area-link">
            {tr("tournaments")}, {tr("title")} →
          </Link>
        </p>
      )}
      <div className="space-y-6">
        <ClubForm
          mode="edit"
          readOnly={!canEdit}
          contactsHidden={club.contactsHidden}
          initialData={{
            id: club.id,
            name: club.name,
            shortName: club.shortName ?? "",
            zps: club.zps ?? "",
            contactName: club.contactName ?? "",
            contactEmail: club.contactEmail ?? "",
            contactPhone: club.contactPhone ?? "",
            website: club.website ?? "",
          }}
        />
        <ClubVenues
          clubId={club.id}
          canEdit={canEdit}
          venues={club.venues.map((v) => ({
            id: v.id,
            number: v.number,
            name: v.name,
            address: v.address ?? "",
            city: v.city ?? "",
            notes: v.notes ?? "",
          }))}
        />
        {adminsPanel !== "hidden" && (
          <section className="bg-form-card" aria-labelledby="club-admins" data-testid="club-admins-section">
            <h2 id="club-admins">{tc("clubAdminsTitle")}</h2>
            {adminsPanel === "creatorNote" ? (
              <p className="text-sm text-muted-foreground" data-testid="club-admins-locked">
                {tApi("officials.clubAdminsByAdmins")}
              </p>
            ) : (
              <OfficialsPanel target={{ kind: "club", clubId: club.id }} />
            )}
          </section>
        )}
        <section className="bg-form-card" aria-labelledby="club-teams">
          <h2 id="club-teams">{t("clubs.teamsTitle")}</h2>
          {club.teams.length === 0 ? (
            <p style={{ color: "var(--bg-muted)" }}>{t("clubs.noTeams")}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {club.teams.map((team) => (
                <li key={team.id}>
                  <Link href={`/tournaments/${team.tournament.id}/teams`} className="hover:underline">
                    {clubTeamDisplayName(club, team.clubTeamNumber)}
                  </Link>
                  {" — "}
                  {team.tournament.name}
                  {team.tournament.event?.seasonLabel ? ` (${team.tournament.event.seasonLabel})` : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </ContentWrapper>
  );
}

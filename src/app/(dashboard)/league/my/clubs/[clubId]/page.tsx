import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { ClubHeader } from "@/components/league/club-area/club-header";
import { ClubForm } from "@/components/league/club-form";
import { ClubVenues } from "@/components/league/club-venues";
import { OfficialsPanel } from "@/components/league/captain/officials-panel";
import { SquadEditor } from "@/components/league/squads/squad-editor";
import { clubTeamDisplayName } from "@/lib/league/clubs";
import { loadLeagueClub, loadOfficialClubIds } from "@/lib/league/club-store";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { requireCurrentLeagueSession } from "@/lib/page-guards/league";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("captain");
  return { title: buildPageTitle({ page: t("clubTitle") }) };
}

/**
 * A club as its admins maintain it (docs/plans/team-leagues.md, Phase 5):
 * the club's data and venues, its admins, the officials of the teams the
 * directors delegated to the club's admins, and its squad list per season
 * with such a team (entries wait for the director's approval; final review
 * B3). A user who is no admin of the club: 404.
 */
export default async function ClubAdminPage({ params, searchParams }: { params: Promise<{ clubId: string }>; searchParams: Promise<{ season?: string }> }) {
  const { clubId } = await params;
  const { season } = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=/league/my/clubs/${clubId}`);
  await requireCurrentLeagueSession();
  const officialClubIds = await loadOfficialClubIds(session.user.id);
  if (!officialClubIds.has(clubId)) notFound();
  const role = (session.user as { role?: string }).role ?? "";
  const club = await loadLeagueClub(clubId, { id: session.user.id, role, officialClubIds });
  if (!club) notFound();
  const t = await getTranslations("captain");
  const tl = await getTranslations("league");
  // Final review B3: the club's admins reach only the teams a director
  // delegated to them; the squad list only of a season with such a team that
  // is not over (`clubAdminsDelegatedInSeason`, the routes' rule).
  const delegatedTeams = club.teams.filter((team) => team.clubAdminsDelegated);
  const notDelegated = club.teams.length - delegatedTeams.length;
  // The seasons the club fields delegated teams in (newest first): the squad list's choice.
  const seasons = [
    ...new Map(
      delegatedTeams
        .map((team) => team.tournament.event)
        .filter((e): e is NonNullable<typeof e> => e !== null && !e.nextSeason)
        .map((e) => [e.id, e] as const),
    ).values(),
  ];
  const seasonId = season && seasons.some((s) => s.id === season) ? season : seasons[0]?.id;
  const isSeason = seasonId ? (await db.event.findUnique({ where: { id: seasonId }, select: { kind: true } }))?.kind === "LEAGUE_SEASON" : false;

  return (
    <ContentWrapper>
      <ClubHeader access={{ club, isAdmin: true, isOfficial: true }} active="club" />
      <div className="space-y-6">
        <ClubForm
          mode="edit"
          canDelete={false}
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
          canEdit
          venues={club.venues.map((v) => ({ id: v.id, number: v.number, name: v.name, address: v.address ?? "", city: v.city ?? "", notes: v.notes ?? "" }))}
        />
        <section className="bg-form-card" aria-labelledby="club-admins">
          <h2 id="club-admins">{t("clubAdminsTitle")}</h2>
          <OfficialsPanel target={{ kind: "club", clubId: club.id }} />
        </section>
        <section className="bg-form-card" aria-labelledby="club-team-officials">
          <h2 id="club-team-officials">{t("clubTeamsTitle")}</h2>
          {notDelegated > 0 && (
            <p className="mb-2 text-xs text-muted-foreground" data-testid="club-teams-not-delegated">
              {t("clubTeamsNotDelegated", { count: notDelegated })}
            </p>
          )}
          {delegatedTeams.length === 0 ? (
            <p className="text-sm text-muted-foreground">{tl("clubs.noTeams")}</p>
          ) : (
            <div className="space-y-4">
              {delegatedTeams.map((team) => (
                <div key={team.id} data-testid={`club-team-${team.id}`}>
                  <p className="font-medium">
                    {clubTeamDisplayName(club, team.clubTeamNumber)} — {team.tournament.name}
                    {team.tournament.event?.seasonLabel ? ` (${team.tournament.event.seasonLabel})` : ""}
                  </p>
                  <OfficialsPanel target={{ kind: "team", teamId: team.id }} />
                </div>
              ))}
            </div>
          )}
        </section>
        {seasonId && isSeason && (
          <section className="bg-form-card" aria-labelledby="club-squad">
            <h2 id="club-squad">{t("clubSquadTitle")}</h2>
            {seasons.length > 1 && (
              <p className="mb-2 flex flex-wrap gap-2 text-sm">
                {seasons.map((s) => (
                  <Link key={s.id} href={`/league/my/clubs/${club.id}?season=${s.id}`} className={s.id === seasonId ? "font-bold" : "hover:underline"}>
                    {s.seasonLabel ?? s.name}
                  </Link>
                ))}
              </p>
            )}
            <p className="mb-2 text-xs text-muted-foreground">{t("clubSquadHelp")}</p>
            <SquadEditor seasonId={seasonId} clubAdminOf={club.id} />
          </section>
        )}
      </div>
    </ContentWrapper>
  );
}

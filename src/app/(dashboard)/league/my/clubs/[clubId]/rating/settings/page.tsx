import { loadOpenJoinRequests } from "@/lib/clubs/join-requests";
import { JoinRequests } from "@/components/league/club-area/join-requests";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { MembersPanel } from "@/components/league/rating/members-panel";
import { RatingSettingsForm } from "@/components/league/rating/settings-form";
import { TournamentsPanel } from "@/components/league/rating/tournaments-panel";
import { loadAddableTournaments, loadClubRatings, loadClubTournaments } from "@/lib/club-rating/load";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { ClubHeader } from "@/components/league/club-area/club-header";
import { clubPageAccess } from "../../_access";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: t("manage") }) };
}

/** A club's rating settings, members and tournaments (the club's admins). */
export default async function ClubRatingSettingsPage({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const access = await clubPageAccess(clubId, "/rating/settings", true);
  const { config, members } = await loadClubRatings(clubId);
  const [tournaments, addable, requests] = await Promise.all([loadClubTournaments(clubId, members), loadAddableTournaments(access.userId), loadOpenJoinRequests(clubId)]);
  const t = await getTranslations("clubRating");
  const tt = await getTranslations("team");
  const tj = await getTranslations("clubJoin");
  return (
    <ContentWrapper>
      <ClubHeader access={access} active="settings" />
      {requests.length > 0 && (
        <section className="bg-form-card" aria-labelledby="club-join-requests">
          <h2 id="club-join-requests">{tj("title")}</h2>
          <JoinRequests
            clubId={clubId}
            requests={requests.map(({ user, ...r }) => ({ ...r, name: user.name }))}
            unlinked={members.filter((m) => m.active && m.userId === null).map(({ id, name }) => ({ id, name }))}
          />
        </section>
      )}
      <section className="bg-form-card" aria-labelledby="club-rating-rules">
        <h2 id="club-rating-rules">{t("settings")}</h2>
        <RatingSettingsForm clubId={clubId} settings={config} />
      </section>
      <section className="bg-form-card" aria-labelledby="club-members">
        <h2 id="club-members">{tt("members")}</h2>
        <MembersPanel clubId={clubId} members={members.map(({ userId: account, ...m }) => ({ ...m, hasAccount: account !== null }))} />
      </section>
      <section className="bg-form-card" aria-labelledby="club-tournaments">
        <h2 id="club-tournaments">{t("tournaments")}</h2>
        <TournamentsPanel clubId={clubId} tournaments={tournaments} addable={addable} members={members.map(({ id, name }) => ({ id, name }))} />
      </section>
    </ContentWrapper>
  );
}

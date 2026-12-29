import type { Metadata } from "next";
import { checkInviteAccess } from "@/lib/invite-token";
import { isTeamTournament } from "@/lib/tournament-types";
import { RegisterClient } from "./register-client";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("register"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function RegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<{ invite?: string }>;
}) {
  const { slugOrId } = await params;
  const { invite } = await searchParams;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const treg = await getTranslations("registration");

  const Chrome = (
    <PublicTournamentChrome
      activeTab="register"
      basePath={basePath}
      tournament={tournament}
      currentRound={chrome.currentRound}

      roundsPlayed={chrome.roundsPlayed}
      event={chrome.event}
      editHref={chrome.editHref}
      playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
    />
  );

  if (!tournament.registrationOpen) {
    return (
      <>
        {Chrome}
        <div className="mx-auto max-w-6xl" style={{ padding: "32px" }}>
          <div className="bg-empty">
            <h3>{treg("registrationClosed")}</h3>
            <p>{treg("registrationNotOpen")}</p>
          </div>
        </div>
      </>
    );
  }

  if (
    tournament.registrationDeadline &&
    new Date() > tournament.registrationDeadline
  ) {
    return (
      <>
        {Chrome}
        <div className="mx-auto max-w-6xl" style={{ padding: "32px" }}>
          <div className="bg-empty">
            <h3>{treg("deadlinePassed")}</h3>
            <p>{treg("deadlinePassedDescription")}</p>
          </div>
        </div>
      </>
    );
  }

  const inviteCheck = checkInviteAccess(tournament, invite);
  if (!inviteCheck.allowed) {
    return (
      <>
        {Chrome}
        <div className="mx-auto max-w-6xl" style={{ padding: "32px" }}>
          <div className="bg-empty">
            <h3>{treg("inviteRequired")}</h3>
            <p>{treg("inviteRequiredDescription")}</p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {Chrome}
      <div
        className="mx-auto max-w-6xl"
        style={{ padding: "32px", maxWidth: 760 }}
      >
        <RegisterClient
          slugOrId={tournament.publicSlug || tournament.id}
          tournamentName={tournament.name}
          inviteToken={tournament.isInviteOnly ? invite : undefined}
          teamRegistrationEnabled={
            isTeamTournament(tournament.type) && tournament.allowTeamRegistration
          }
          schoolTournament={tournament.isSchoolTournament}
          consentInfo={{
            privacyVersion: tournament.privacyVersion,
            rulesVersion: tournament.rulesVersion,
            rulesText: tournament.rulesText,
            rulesUrl: tournament.rulesUrl,
          }}
        />
      </div>
    </>
  );
}

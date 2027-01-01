import { loadStageLinks } from "@/lib/follow-up/links";
import type { Metadata } from "next";
import { RegistrationSection } from "@/components/public/registration-section";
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

  return (
    <>
      {Chrome}
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8">
        {tournament.status === "COMPLETED" && (await loadStageLinks(tournament.id)).every((s) => s.status === "COMPLETED") ? (
          <div className="bg-empty">
            <h3>{treg("registrationClosed")}</h3>
          </div>
        ) : (
          <RegistrationSection tournament={tournament} invite={invite} />
        )}
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PortalClient } from "./portal-client";
import { loadChromeData } from "@/lib/public/chrome-data";
import { ArmageddonBidSection } from "@/components/public/armageddon-bid-section";
import { SurveyCard } from "@/components/survey/survey-card";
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
      page: t("portal"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PortalPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;

  return (
    <>
      <PublicTournamentChrome
        activeTab="portal"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}

        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        <SurveyCard tournament={tournament} />
        <ArmageddonBidSection tournamentId={tournament.id} />
        <PortalClient
          slugOrId={tournament.publicSlug || tournament.id}
          tournamentName={tournament.name}
        />
      </div>
    </>
  );
}

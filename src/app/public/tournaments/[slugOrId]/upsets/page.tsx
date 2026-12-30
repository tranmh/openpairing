import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { UpsetsTable } from "@/components/reports/upsets-table";
import { loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadChromeData } from "@/lib/public/chrome-data";
import { loadUpsets } from "@/lib/reports/upsets-load";

export async function generateMetadata({ params }: { params: Promise<{ slugOrId: string }> }): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("upsets");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: t("title"), contexts: tournamentContexts(tournament) }) };
}

/**
 * The biggest upsets of a tournament, every format. A league division names
 * its players only as its lineup rule allows; its own statistics page stands
 * in (404 here, no tab).
 */
export default async function PublicUpsetsPage({ params }: { params: Promise<{ slugOrId: string }> }) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  if (await loadPublicLeagueDivision(tournament.id)) notFound();
  const [t, tk] = await Promise.all([getTranslations("upsets"), getTranslations("knockout")]);
  const upsets = await loadUpsets(tournament.id, tk, { publicView: true });
  return (
    <>
      <PublicTournamentChrome
        activeTab="upsets"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}
        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8">
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {t("title")}
        </h2>
        <UpsetsTable upsets={upsets} />
      </div>
    </>
  );
}

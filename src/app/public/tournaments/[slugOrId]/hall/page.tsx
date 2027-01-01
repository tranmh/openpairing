import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PublicHall } from "@/components/hall/public-hall";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { loadHallView } from "@/lib/hall/public-hall";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadChromeData } from "@/lib/public/chrome-data";

type Props = { params: Promise<{ slugOrId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slugOrId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("hallPlan"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** The hall plan: one's own table, or any board or name (docs/plans/tournament-day.md). */
export default async function PublicHallPage({ params }: Props) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const view = await loadHallView(tournament.id, true);
  if (view.layout.rooms.length === 0) notFound();
  const t = await getTranslations("hallPlan");
  return (
    <>
      <PublicTournamentChrome
        activeTab="hall"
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
        <PublicHall slugOrId={tournament.publicSlug ?? tournament.id} initial={view} />
      </div>
    </>
  );
}

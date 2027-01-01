import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FinalTable } from "@/components/follow-up/final-table";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { loadFinalTable } from "@/lib/follow-up/final-table";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadChromeData } from "@/lib/public/chrome-data";

type Props = { params: Promise<{ slugOrId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tournament = await getPublicTournamentMeta((await params).slugOrId);
  if (!tournament) return {};
  const t = await getTranslations("followUp");
  return { title: buildPageTitle({ page: t("finalTable"), contexts: tournamentContexts(tournament) }) };
}

/** The final table over all stages of the tournament. */
export default async function PublicFinalTablePage({ params }: Props) {
  const { basePath, tournament, firstStagePath: _first, ...chrome } = await loadChromeData((await params).slugOrId);
  if (!(await loadFinalTable(tournament.id, true))) notFound();
  return (
    <>
      <PublicTournamentChrome activeTab="final-table" basePath={basePath} tournament={tournament} {...chrome} />
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8">
        <FinalTable tournamentId={tournament.id} surface="public" />
      </div>
    </>
  );
}

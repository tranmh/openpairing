import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { auth } from "@/lib/auth";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { resolveVisitorPlayerIds } from "@/lib/online/visitor";
import { loadChromeData } from "@/lib/public/chrome-data";
import { DwzCalculator } from "@/components/dwz/dwz-calculator";
import { PlayerChoice } from "@/components/dwz/player-choice";
import { db } from "@/lib/db";
import { loadCalculator } from "@/lib/dwz/calculator-load";

type Props = { params: Promise<{ slugOrId: string }>; searchParams: Promise<{ player?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slugOrId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("dwzCalc"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** The DWZ calculator of a tournament rated for the DWZ (docs/plans/score-sheets-dwz-surveys-readability.md). */
export default async function DwzPage({ params, searchParams }: Props) {
  const { slugOrId } = await params;
  const { player: asked } = await searchParams;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  if (!tournament.ratedNational) notFound();
  const t = await getTranslations("dwzCalc");
  const [players, own] = await Promise.all([
    db.player.findMany({ where: { tournamentId: tournament.id }, orderBy: { name: "asc" }, select: { id: true, name: true, birthDate: true } }),
    resolveVisitorPlayerIds(tournament.id, (await auth())?.user?.id ?? null),
  ]);
  const chosen = players.find((p) => p.id === asked) ?? players.find((p) => own.has(p.id));
  const start = chosen ? await loadCalculator(tournament.id, chosen.id) : null;
  return (
    <>
      <PublicTournamentChrome
        activeTab="dwz"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}
        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8 grid grid-cols-1 gap-5">
        <h2 className="bg-h2">{t("title")}</h2>
        <PlayerChoice players={players.map((p) => ({ id: p.id, name: p.name }))} chosen={chosen?.id ?? ""} />
        {start && (
          <DwzCalculator
            key={start.player.id}
            start={start}
            // A date of birth is the player's own: anybody else enters the year.
            birthYear={own.has(start.player.id) ? (chosen?.birthDate?.getUTCFullYear() ?? null) : null}
            endYear={(tournament.dateTo ?? tournament.dateFrom ?? new Date()).getUTCFullYear()}
          />
        )}
      </div>
    </>
  );
}

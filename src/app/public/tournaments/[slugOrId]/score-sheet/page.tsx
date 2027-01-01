import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { auth } from "@/lib/auth";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { resolveVisitorPlayerIds } from "@/lib/online/visitor";
import { loadChromeData } from "@/lib/public/chrome-data";
import { OwnSheets } from "@/components/score-sheets/own-sheets";
import { sheetReader } from "@/lib/score-sheets/reader";
import { loadOwnSheets } from "@/lib/score-sheets/store";

type Props = { params: Promise<{ slugOrId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slugOrId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("scoreSheet"))("title"), contexts: tournamentContexts(tournament) }) };
}

/** The player's own score sheets (docs/plans/score-sheets-dwz-surveys-readability.md). */
export default async function ScoreSheetPage({ params }: Props) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const t = await getTranslations("scoreSheet");
  const players = await resolveVisitorPlayerIds(tournament.id, (await auth())?.user?.id ?? null);
  const sheets = await loadOwnSheets(tournament.id, players);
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
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8 grid grid-cols-1 gap-4">
        <h2 className="bg-h2">{t("title")}</h2>
        <p style={{ margin: 0 }}>{t("intro")}</p>
        {sheets.length > 0 ? (
          <OwnSheets slugOrId={tournament.publicSlug ?? tournament.id} initial={sheets} reader={sheetReader() !== null} />
        ) : (
          <p className="bg-panel" style={{ margin: 0, padding: 16 }}>
            {t(players.size > 0 ? "noGames" : "signIn")} {players.size === 0 && <Link href={`${basePath}/portal`} style={{ textDecoration: "underline" }}>{t("toPortal")}</Link>}
          </p>
        )}
      </div>
    </>
  );
}

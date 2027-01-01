import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { auth } from "@/lib/auth";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { resolveVisitorPlayerIds } from "@/lib/online/visitor";
import { loadChromeData } from "@/lib/public/chrome-data";
import { SurveyForm } from "@/components/survey/survey-form";
import { loadOpenSurvey, playerOfKey } from "@/lib/survey/store";

type Props = { params: Promise<{ slugOrId: string }>; searchParams: Promise<{ key?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slugOrId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: (await getTranslations("survey"))("title"), contexts: tournamentContexts(tournament) }), robots: { index: false }, referrer: "same-origin" };
}

/** The survey after the tournament: by the personal link of the mail, or signed in. */
export default async function SurveyPage({ params, searchParams }: Props) {
  const { slugOrId } = await params;
  const { key } = await searchParams;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const t = await getTranslations("survey");
  const byKey = playerOfKey(tournament.id, key);
  const players = byKey ? new Set([byKey]) : await resolveVisitorPlayerIds(tournament.id, (await auth())?.user?.id ?? null);
  const survey = await loadOpenSurvey(tournament, players);
  if (!survey) notFound();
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
      <div className="mx-auto max-w-3xl px-3 py-6 sm:px-8 grid grid-cols-1 gap-4">
        <h2 className="bg-h2">{t("title")}</h2>
        {survey.players.length > 0 ? (
          <SurveyForm slugOrId={tournament.publicSlug ?? tournament.id} survey={survey} keyOfMail={byKey ? key! : null} />
        ) : (
          <p className="bg-panel" style={{ margin: 0, padding: 16 }}>
            {t("participantsOnly")} <Link href={`${basePath}/portal`} style={{ textDecoration: "underline" }}>{t("toPortal")}</Link>
          </p>
        )}
      </div>
    </>
  );
}

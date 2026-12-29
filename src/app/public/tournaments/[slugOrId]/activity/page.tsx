import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PublicAuditList } from "@/components/public/public-audit-list";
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
      page: t("activity"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PublicActivityPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const t = await getTranslations("audit");

  return (
    <>
      <PublicTournamentChrome
        activeTab="activity"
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
        <h2 className="bg-h2" style={{ marginBottom: 6 }}>
          {t("title")}
        </h2>
        <p
          style={{
            color: "var(--bg-muted)",
            fontSize: 12,
            fontFamily: "var(--bg-mono)",
            letterSpacing: ".04em",
            marginBottom: 18,
          }}
        >
          {t("subtitle")}
        </p>
        <div
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--bg-rule)",
            padding: "8px 4px",
          }}
        >
          <PublicAuditList slugOrId={slugOrId} showLoadMore />
        </div>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { hasKnockoutBracket } from "@/lib/stages/public-surface";
import { getKoBracketSnapshot } from "@/lib/kiosk/snapshots";
import { KioskKoBracketView } from "@/components/kiosk/views/ko-bracket-view";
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
      page: t("bracket"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

/**
 * Public-facing KO bracket. Lives at /public/tournaments/[slug]/bracket and
 * is only reachable from the Board Grid tabs row when the tournament is a
 * KNOCKOUT or KNOCKOUT_TEAM or has a knockout stage. Reuses the existing snapshot builder
 * (`getKoBracketSnapshot`) and the kiosk bracket renderer so we don't
 * reimplement winner/loser-bracket layout — both grand-final modes (SINGLE
 * and BRACKET_RESET) and both bracket formats (SINGLE/DOUBLE elim) flow
 * through the same snapshot. Tournaments without a bracket return 404 so we never
 * surface an empty bracket for Swiss/RR/WAM.
 */
export default async function PublicBracketPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;

  if (!(await hasKnockoutBracket(tournament))) {
    // The bracket tab is only rendered for KNOCKOUT / KNOCKOUT_TEAM and for a
    // pipeline with a knockout stage (a Swiss → KO pipeline, or a conversion to
    // knockout mid-event — `type` stays stage 0's system); direct hits on this
    // URL for a tournament without a bracket 404 cleanly. The snapshot draws the
    // bracket stage's rounds only.
    notFound();
  }

  const snapshot = await getKoBracketSnapshot(tournament.id);
  const tp = await getTranslations("pairing");

  return (
    <>
      <PublicTournamentChrome
        activeTab="bracket"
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
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {tp("bracketView")}
        </h2>
        {snapshot.rounds.length === 0 ? (
          <div className="bg-empty">
            <h3>{tp("noPairings")}</h3>
          </div>
        ) : (
          <KioskKoBracketView snapshot={snapshot} />
        )}
      </div>
    </>
  );
}

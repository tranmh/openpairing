import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { hasKnockoutBracket } from "@/lib/stages/public-surface";
import { WamGroupBar } from "@/components/wam/group-bar";
import { GroupTrees } from "@/components/wam/group-trees";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { loadWamGroupView } from "@/lib/wam/group-view";
import { PublicBracketSection } from "@/components/public/public-bracket-section";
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
 * KNOCKOUT or KNOCKOUT_TEAM or has a knockout stage. The same view of the
 * matches as the arbiter's bracket (src/lib/knockout/match-view.ts), drawn on
 * the server without any control, and fetched again every few seconds
 * (docs/plans/knockout-live-tree.md). Tournaments without a bracket return 404 so we never
 * surface an empty bracket for Swiss/RR/WAM.
 */
export default async function PublicBracketPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams?: Promise<{ group?: string }>;
}) {
  const { slugOrId } = await params;
  const { group } = (await searchParams) ?? {};
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;

  // A later knockout stage has the page; else the groups of a WAM with a knockout each.
  const ownBracket = await hasKnockoutBracket(tournament);
  if (!ownBracket && !isGroupKnockout(tournament)) {
    // The bracket tab is only rendered for KNOCKOUT / KNOCKOUT_TEAM and for a
    // pipeline with a knockout stage (a Swiss → KO pipeline, or a conversion to
    // knockout mid-event — `type` stays stage 0's system); direct hits on this
    // URL for a tournament without a bracket 404 cleanly. The loader reads the
    // bracket stage's rounds only.
    notFound();
  }

  const view = ownBracket ? { groups: [], selected: null } : await loadWamGroupView(tournament.id, group);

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
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-8">
        {ownBracket ? (
          <PublicBracketSection tournamentId={tournament.id} />
        ) : (
          <>
            <WamGroupBar view={view} />
            <GroupTrees tournamentId={tournament.id} group={view.selected} />
          </>
        )}
      </div>
    </>
  );
}

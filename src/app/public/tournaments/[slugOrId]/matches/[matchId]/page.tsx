import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { loadChromeData } from "@/lib/public/chrome-data";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { loadPublicLeagueDivision } from "@/lib/league/public-division-load";
import { loadPublicMatchCard } from "@/lib/league/match-card-load";
import { LeagueChrome } from "@/components/league/public/league-chrome";
import { MatchCardView } from "@/components/league/public/match-card-view";

type Params = { slugOrId: string; matchId: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slugOrId, matchId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  // The metadata of a page that answers 404 names nothing (review m8): a league division and a match of it only.
  if (!tournament || !(await loadPublicLeagueDivision(tournament.id))) return {};
  const match = await db.teamPairing.findFirst({
    where: { id: matchId, round: { tournamentId: tournament.id } },
    select: { homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } },
  });
  if (!match) return {};
  const page = `${match.homeTeam.name} – ${match.awayTeam?.name ?? "–"}`;
  return { title: buildPageTitle({ page, contexts: tournamentContexts(tournament) }) };
}

/**
 * One league match (docs/plans/team-leagues.md, Phase 6): the public match
 * card — teams, date, venue, boards, results, marks — by the release flags.
 * League divisions only; 404 otherwise.
 */
export default async function PublicMatchCardPage({ params }: { params: Promise<Params> }) {
  const { slugOrId, matchId } = await params;
  const chrome = await loadChromeData(slugOrId);
  const division = await loadPublicLeagueDivision(chrome.tournament.id);
  if (!division) notFound();
  const card = await loadPublicMatchCard(division, matchId);
  if (!card) notFound();

  return (
    <>
      <LeagueChrome chrome={chrome} activeTab="division" />
      <div className="mx-auto max-w-4xl" style={{ padding: "24px 32px" }}>
        <MatchCardView card={card} basePath={chrome.basePath} />
      </div>
    </>
  );
}

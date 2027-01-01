import { loadPlayerCard } from "@/lib/player-card";
import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { loadPublicPlayersOf } from "@/lib/league/public-lineup-players";
import { PlayerDetailView } from "@/components/dwz/player-detail-view";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta } from "@/lib/metadata/tournament-meta";
import { pushEnabled } from "@/lib/push/config";
import { FollowPlayerLink } from "@/components/public/push/follow-player-link";

const getPlayerName = cache(
  async (tournamentId: string, playerId: string): Promise<string | null> => {
    const row = await db.player.findFirst({
      where: { id: playerId, tournamentId },
      select: {
        name: true,
        tournament: { select: { id: true, type: true, leagueLineups: true, leagueReleaseLineups: true, leagueReleaseResults: true } },
      },
    });
    if (!row) return null;
    // A lineup division's player without a publicly named board has no public page (team leagues, Phase 6 review M1).
    if (!(await loadPublicPlayersOf(row.tournament)).isPublic(tournamentId, playerId)) return null;
    return row.name;
  },
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string; playerId: string }>;
}): Promise<Metadata> {
  const { slugOrId, playerId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  const playerName = await getPlayerName(tournament.id, playerId);
  if (!playerName) return {};
  const contexts = [playerName, tournament.name, tournament.event?.name].filter(
    (s): s is string => Boolean(s),
  );
  return { title: buildPageTitle({ contexts }) };
}

export default async function PublicPlayerDetailPage({
  params,
}: {
  params: Promise<{ slugOrId: string; playerId: string }>;
}) {
  const { slugOrId, playerId } = await params;
  const tournament = await resolvePublicTournament(slugOrId);
  // A lineup division's player without a publicly named board: not found (team leagues, Phase 6 review M1).
  if (!(await loadPublicPlayersOf(tournament)).isPublic(tournament.id, playerId)) notFound();

  // Public: held captain results are left out (team leagues, Phase 6 item 7).
  const payload = await loadPlayerDwzHistory(tournament.id, playerId, { publicView: true });
  if (!payload) notFound();

  const basePath = `/public/tournaments/${tournament.publicSlug ?? tournament.id}`;
  return (
    <div className="mx-auto w-full max-w-6xl" style={{ padding: "24px 32px" }}>
      <PlayerDetailView
        payload={payload}
        card={await loadPlayerCard(tournament.id, playerId, { publicView: true })}
        backHref={basePath}
        headerAction={
          pushEnabled() ? (
            <FollowPlayerLink
              playerPagePath={`${basePath}/players/${playerId}`}
              playerId={playerId}
              playerName={payload.player.name}
            />
          ) : undefined
        }
      />
    </div>
  );
}

import { loadPlayerCard } from "@/lib/player-card";
import type { Metadata } from "next";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { PlayerDetailView } from "@/components/dwz/player-detail-view";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

const getPlayerName = cache(
  async (
    tournamentId: string,
    playerId: string,
  ): Promise<string | null> => {
    const player = await db.player.findFirst({
      where: { id: playerId, tournamentId },
      select: { name: true },
    });
    return player?.name ?? null;
  },
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; playerId: string }>;
}): Promise<Metadata> {
  const { id, playerId } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  const playerName = await getPlayerName(id, playerId);
  if (!playerName) return {};

  const contexts = [playerName, tournament.name, tournament.event?.name].filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  );

  return {
    title: buildPageTitle({
      page: t("tournamentPlayers"),
      contexts,
    }),
  };
}

export default async function PlayerDetailPage({
  params,
}: {
  params: Promise<{ id: string; playerId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { id, playerId } = await params;
  await requireTournamentPage(id);
  // The dashboard sees every entered captain result (team leagues, Phase 6 item 7).
  const payload = await loadPlayerDwzHistory(id, playerId, { publicView: false });
  if (!payload) notFound();

  return (
    <PlayerDetailView
      payload={payload}
      card={await loadPlayerCard(id, playerId)}
      // A knockout's standings address leads on to its pairings.
      backHref={`/tournaments/${id}/standings`}
    />
  );
}

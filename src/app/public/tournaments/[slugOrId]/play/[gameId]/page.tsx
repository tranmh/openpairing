import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { GameRoom } from "@/components/online/game-room";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";

// The player's screen of an online game (docs/plans/online-play.md). Personal:
// the seat comes from the portal cookie or the signed-in account, so the page
// is never indexed and never cached by the service worker
// (`PERSONAL_TOURNAMENT_PAGES`).

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string; gameId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("online.play");
  const tournament = await getPublicTournamentMeta(slugOrId);
  return {
    title: tournament ? buildPageTitle({ page: t("pageTitle"), contexts: tournamentContexts(tournament) }) : t("pageTitle"),
    robots: { index: false, follow: false },
  };
}

export default async function PlayGamePage({
  params,
}: {
  params: Promise<{ slugOrId: string; gameId: string }>;
}) {
  const { slugOrId, gameId } = await params;
  const tournament = await resolvePublicTournament(slugOrId);
  const t = await getTranslations("online.play");
  const slug = tournament.publicSlug || tournament.id;

  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 lg:px-8">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="min-w-0 truncate text-lg font-semibold">{tournament.name}</h1>
        <Link
          href={`/public/tournaments/${encodeURIComponent(slug)}/portal`}
          className="text-sm underline underline-offset-2"
        >
          {t("toPortal")}
        </Link>
      </div>
      <GameRoom slugOrId={slug} gameId={gameId} />
    </div>
  );
}

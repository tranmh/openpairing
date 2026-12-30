import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { OnlineTab } from "@/components/online/arbiter/online-tab";
import { isTeamTournament } from "@/lib/tournament-types";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("online.arbiter");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({ page: t("title"), contexts: tournamentContexts(tournament) }),
  };
}

/**
 * The arbiter's Online tab (docs/plans/online-play.md): start a round's
 * games, watch every board live, control one game. A foreign arbiter
 * (read-only) may watch; the controls and the chat input are hidden for them
 * (and refused by the API).
 */
export default async function OnlinePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { id } = await params;
  await requireTournamentPage(id);

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      publicSlug: true,
      rounds: true,
      timeControlType: true,
      federation: true,
      registrationOpen: true,
      checkInEnabled: true,
      onlinePlay: true,
      onlineChatEnabled: true,
      _count: { select: { players: true, teams: true } },
    },
  });
  if (!tournament) notFound();

  // The same request-cached, DB-authoritative gate as the tournament layout.
  const access = await getTournamentAccess(id);
  if (!access) redirect(`/tournaments/${id}`);

  const t = await getTranslations("online.arbiter");
  const isTeam = isTeamTournament(tournament.type);

  return (
    <div>
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        totalRounds={tournament.rounds}
        playerCount={tournament._count.players}
        teamCount={isTeam ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        {tournament.onlinePlay ? (
          <OnlineTab
            tournamentId={tournament.id}
            readOnly={access.readOnly}
            chatEnabled={tournament.onlineChatEnabled}
          />
        ) : (
          <div className="max-w-prose space-y-2 rounded-md border border-dashed p-6" data-testid="online-off">
            <h2 className="text-lg font-semibold">{t("offTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("offBody")}</p>
            <Link href={`/tournaments/${tournament.id}/edit`} className="text-sm underline underline-offset-2">
              {t("offLink")}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

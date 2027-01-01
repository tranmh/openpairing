import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { TournamentMediaManager } from "@/components/tournament/tournament-media-manager";
import { serializeImage } from "@/lib/images/service";
import type { StatusKind } from "@/components/board-grid";
import { isTeamTournament } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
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
  const t = await getTranslations("tournamentNav");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({ page: t("media"), contexts: tournamentContexts(tournament) }),
  };
}

export default async function MediaPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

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
      _count: { select: { players: true, teams: true } },
    },
  });

  if (!tournament) notFound();

  // Media is config-tier — foreign arbiters (read-only) are redirected.
  const access = await getTournamentAccess(id);
  if (access?.readOnly) redirect(`/tournaments/${id}`);

  const images = await db.tournamentImage.findMany({
    where: { tournamentId: id },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });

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
        <TournamentMediaManager
          tournamentId={tournament.id}
          initialImages={images.map(serializeImage)}
        />
      </div>
    </div>
  );
}

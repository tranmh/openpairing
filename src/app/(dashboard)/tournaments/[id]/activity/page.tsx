import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { getTranslations } from "next-intl/server";
import { AuditTable } from "@/components/tournament/audit-table";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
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
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("activity"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function TournamentActivityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireTournamentPage(id);
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      createdById: true,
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

  // Access resolves through the request-cached, DB-authoritative
  // getTournamentAccess. Read-only (foreign arbiter) and no-access visitors
  // never reach the audit log — send them back to the tournament overview.
  // Defense in depth: the API 403s too. Using the resolver (not a JWT-role
  // recompute) keeps a stale-token admin from being wrongly bounced.
  const access = await getTournamentAccess(id);
  if (!access || access.readOnly) redirect(`/tournaments/${id}`);

  const t = await getTranslations("audit");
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
        <h2 className="bg-h2" style={{ marginBottom: 6 }}>
          {t("title")}
        </h2>
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", marginBottom: 18 }}>
          {t("subtitle")}
        </p>
        <AuditTable tournamentId={id} canExportCsv={access.access === "OWNER"} />
      </div>
    </div>
  );
}

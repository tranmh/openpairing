import type { Metadata } from "next";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { WaitlistPanel, type WaitlistHistoryEntry } from "@/components/tournament/waitlist-panel";
import { countEntrants, mayChangeRegistration } from "@/lib/registration/state";
import { entrantName, loadWaiting } from "@/lib/registration/waitlist";
import { RegistrationTable } from "@/components/tournament/registration-table";
import { TeamRegistrationTable } from "@/components/tournament/team-registration-table";
import { SectionHelp } from "@/components/ui/section-help";
import { getTournamentAccess } from "@/lib/tournament-access";
import { DashboardPrintRow } from "@/components/print/dashboard-print-row";
import { TournamentHero } from "@/components/tournament/tournament-hero";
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
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("registrations"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function RegistrationsPage({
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
    include: {
      registrations: {
        orderBy: { createdAt: "desc" },
        omit: { manageTokenHash: true, promotionTokenHash: true },
        include: {
          registeredBy: { select: { name: true } },
          player: { select: { id: true, name: true, startingRank: true } },
        },
      },
      teamRegistrations: {
        orderBy: { createdAt: "desc" },
        include: {
          team: { select: { id: true, name: true, startingRank: true } },
        },
      },
      _count: { select: { players: true, teams: true } },
    },
  });

  if (!tournament) notFound();

  // Read-only (foreign arbiter) access: registrations carry contact data and
  // approve/reject actions — redirect to the overview. APIs already 403.
  const access = await getTournamentAccess(id);
  if (access?.readOnly) redirect(`/tournaments/${id}`);

  const queue = await loadWaiting(db, id);
  const [history, entrants] = await Promise.all([db.waitlistEvent.findMany({ where: { tournamentId: id }, orderBy: { createdAt: "desc" }, take: 500 }), countEntrants(db, tournament)]);
  const free = tournament.registrationMaxPlayers === null ? queue.length : Math.max(0, tournament.registrationMaxPlayers - entrants);

  const registrations = tournament.registrations.map(({ feeAmount: _feeAmount, feeTier: _feeTier, ...r }) => ({
    ...r,
    playerData: r.playerData as Record<string, unknown>,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  const teamRegistrations = tournament.teamRegistrations.map((r) => ({
    ...r,
    teamData: r.teamData as Record<string, unknown>,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  const t = await getTranslations("registration");
  const th = await getTranslations("arbiterHelp");
  const isTeam = isTeamTournament(tournament.type);
  const pendingCount = registrations.filter((r) => r.status === "PENDING").length;
  const pendingTeamCount = teamRegistrations.filter(
    (r) => r.status === "PENDING"
  ).length;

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
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <DashboardPrintRow
          slugOrId={tournament.publicSlug ?? tournament.id}
          surface="registrations"
        />
        {isTeam && (
          <>
            <h2 className="bg-h2">
              {t("teamRegistrations")}{" "}
              <span className="count">
                {teamRegistrations.length}
                {pendingTeamCount > 0 && ` · ${pendingTeamCount} ${t("pending")}`}
              </span>
            </h2>
            <SectionHelp text={th("registrations.teamSection")} />
            <TeamRegistrationTable
              teamRegistrations={teamRegistrations}
              tournamentId={id}
              isSchoolTournament={tournament.isSchoolTournament}
            />
          </>
        )}
        {(queue.length > 0 || history.length > 0) && (
          <WaitlistPanel
            tournamentId={id}
            entries={queue.map((r) => ({ id: r.id, name: entrantName(r), club: (r.playerData as { club?: string }).club ?? null }))}
            history={history.map((h) => ({ id: h.id, name: h.name, kind: h.kind as WaitlistHistoryEntry["kind"], actor: h.actor, at: h.createdAt.toISOString() }))}
            free={free}
            automatic={mayChangeRegistration(tournament)}
          />
        )}
        <h2 className="bg-h2">
          {t("registrations")}{" "}
          <span className="count">
            {registrations.length}
            {pendingCount > 0 && ` · ${pendingCount} ${t("pending")}`}
          </span>
        </h2>
        <SectionHelp text={th("registrations.section")} />
        <RegistrationTable
          registrations={registrations}
          tournamentId={id}
          isSchoolTournament={tournament.isSchoolTournament}
        />
      </div>
    </div>
  );
}

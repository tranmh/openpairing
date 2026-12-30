import type { Metadata } from "next";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { redirect, notFound } from "next/navigation";
import { ResultSubmissionsTable } from "@/components/tournament/result-submissions-table";
import { getTournamentAccess } from "@/lib/tournament-access";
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
      page: t("results"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function ResultSubmissionsPage({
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
      _count: { select: { players: true, teams: true } },
    },
  });

  if (!tournament) notFound();

  // Read-only (foreign arbiter) access: submissions carry the submitter's
  // contact email plus an Approve action — redirect to the overview, same
  // rule as the sibling registrations/check-in/media pages. APIs already 403
  // the approve mutation, but the page must not leak the email either.
  const access = await getTournamentAccess(id);
  if (access?.readOnly) redirect(`/tournaments/${id}`);

  const submissions = await db.resultSubmission.findMany({
    where: {
      pairing: {
        round: { tournamentId: id },
      },
    },
    include: {
      pairing: {
        include: {
          round: { select: { roundNumber: true } },
          whitePlayer: { select: { id: true, name: true } },
          blackPlayer: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const serialized = submissions.map((s) => ({
    ...s,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  }));

  // Open (unentered) games: pairings whose result is still NOT_PLAYED. These
  // have no ResultSubmission, so they are sourced separately to power the
  // "Open" filter. Byes (BYE/HALF_POINT_BYE/ZERO_POINT_BYE) are not NOT_PLAYED
  // and so are correctly excluded — nothing is pending for them.
  const openPairingRows = await db.pairing.findMany({
    where: {
      round: { tournamentId: id },
      result: "NOT_PLAYED",
    },
    select: {
      id: true,
      result: true,
      round: { select: { roundNumber: true } },
      whitePlayer: { select: { id: true, name: true } },
      blackPlayer: { select: { id: true, name: true } },
    },
    orderBy: [{ round: { roundNumber: "asc" } }, { boardNumber: "asc" }, { koMatchNumber: "asc" }],
  });
  const openPairings = openPairingRows.map((p) => ({
    id: p.id,
    result: p.result,
    roundNumber: p.round.roundNumber,
    whitePlayer: p.whitePlayer,
    blackPlayer: p.blackPlayer,
  }));

  const t = await getTranslations("resultSubmissions");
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
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <h2 className="bg-h2">
          {t("title")}{" "}
          <span className="count">{submissions.length}</span>
        </h2>
        <ResultSubmissionsTable
          submissions={serialized}
          openPairings={openPairings}
          tournamentId={id}
          resultEntryMode={tournament.resultEntryMode}
        />
      </div>
    </div>
  );
}

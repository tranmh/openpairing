import type { Metadata } from "next";
import { db } from "@/lib/db";
import { notFound, redirect } from "next/navigation";
import { TeamTable } from "@/components/tournament/team-table";
import { SectionHelp } from "@/components/ui/section-help";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { getTranslations } from "next-intl/server";
import { getTournamentAccess } from "@/lib/tournament-access";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { TEAM_TYPES, hasLeagueTableZones, isSystem, isTeamSystem } from "@/lib/tournament-types";
import { DrawNumbersPanel } from "@/components/league/match-facts/draw-numbers-panel";
import { TeamPenaltiesPanel } from "@/components/league/team-penalties";
import { loadTeamPenalties } from "@/lib/league/penalties";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { lastDecidedRoundByTeam } from "@/lib/league/withdrawal-round";
import { loadWithdrawalBadges } from "@/lib/league/struck-matches";
import { inLeagueSeason } from "@/lib/league/season-fact";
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
      page: t("teams"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function TeamsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireTournamentPage(id);

  const tournament = await db.tournament.findUnique({
    where: { id },
    omit: { remoteLeagueSeason: false },
    include: {
      teams: {
        include: {
          members: {
            include: {
              player: {
                select: {
                  id: true,
                  name: true,
                  ratingNational: true,
                  ratingInternational: true,
                },
              },
            },
            orderBy: { boardNumber: "asc" },
          },
          // Team leagues: the club the team plays for.
          leagueClub: { select: { id: true, name: true, shortName: true, zps: true } },
          // League WTO port, phase 2: a joint team's second club (SVW WTO § 7).
          secondLeagueClub: { select: { id: true, name: true, shortName: true, zps: true } },
        },
        orderBy: { startingRank: "asc" },
      },
      // The season fact (`inLeagueSeason`): the event kind here, the offline binary's
      // `remoteLeagueSeason` through the `omit` below (an include takes relations only).
      event: { select: { kind: true } },
      // Only non-PENDING rounds mean "started" (same gate as the resort API
      // and the players page) — drives the pre-R1 team-order notice.
      roundsList: {
        where: { status: { not: "PENDING" } },
        select: { id: true },
        take: 1,
      },
      _count: { select: { players: true } },
    },
  });

  if (!tournament) {
    notFound();
  }

  if (!isTeamSystem(tournament.type)) {
    redirect(`/tournaments/${id}`);
  }

  // Layout already guarantees access is non-null; readOnly hides every
  // mutating control for foreign arbiters (defense in depth — the APIs 403).
  const access = await getTournamentAccess(id);
  const readOnly = access?.readOnly ?? true;

  // Serialize dates for client component
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a withdrawn team's treatment.
  const withdrawalBadges = await loadWithdrawalBadges(db, id, tournament.teams);
  const teams = tournament.teams.map((t) => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(withdrawalBadges.has(t.id) ? { withdrawalTreatment: withdrawalBadges.get(t.id) } : {}),
  }));

  // The withdraw dialog (P7, review finding 2): its bound, the latest
  // completed round and — a league division — each team's last decided round.
  const league = inLeagueSeason(tournament);
  const [lastRound, latestCompleted, leagueMatches] = await Promise.all([
    db.round.findFirst({ where: { tournamentId: id }, orderBy: { roundNumber: "desc" }, select: { roundNumber: true } }),
    db.round.findFirst({
      where: { tournamentId: id, status: "COMPLETED" },
      orderBy: { roundNumber: "desc" },
      select: { roundNumber: true },
    }),
    league
      ? db.teamPairing.findMany({
          where: { round: { tournamentId: id } },
          select: {
            homeTeamId: true,
            awayTeamId: true,
            round: { select: { roundNumber: true, status: true } },
            boardPairings: { select: { result: true, blackPlayerId: true } },
            reportStatus: true,
          },
        })
      : Promise.resolve([]),
  ]);
  const suggestedWithdrawalRounds = Object.fromEntries(
    lastDecidedRoundByTeam(leagueMatches.map((m) => ({ ...m, roundNumber: m.round.roundNumber, roundStatus: m.round.status }))),
  );

  // League WTO port, phase 6: the other divisions of the season a team can
  // move to — offered only while this division has no round (the route checks
  // both sides again under its locks).
  const moveTargets =
    league && !readOnly && tournament.eventId && !tournament.isTestCopy && lastRound === null
      ? await db.tournament.findMany({
          where: {
            eventId: tournament.eventId,
            id: { not: id },
            isTestCopy: false,
            type: { in: [...TEAM_TYPES] },
            roundsList: { none: {} },
          },
          select: { id: true, name: true },
          orderBy: [{ leagueLevel: { sort: "asc", nulls: "last" } }, { name: "asc" }],
        })
      : [];

  const t = await getTranslations("team");
  const th = await getTranslations("arbiterHelp");
  // Point deductions (team leagues, Phase 2b): a team table only (team round robin / Swiss).
  const penalties = hasLeagueTableZones(tournament.type) ? await loadTeamPenalties(tournament.id) : null;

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
        teamCount={tournament.teams.length}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <h2 className="bg-h2">
          {t("teams")}{" "}
          <span className="count">{tournament.teams.length}</span>
        </h2>
        <SectionHelp text={th("teams.section")} />
        <TeamTable
          tournamentId={tournament.id}
          initialTeams={teams as never}
          boardCount={tournament.boardCount}
          sortingDisplay={tournament.sortingDisplay}
          readOnly={readOnly}
          tournamentType={tournament.type}
          rrSortOrder={tournament.rrSortOrder}
          rrMode={tournament.rrMode}
          hasRounds={tournament.roundsList.length > 0}
          fideRatingType={tournament.fideRatingType}
          showClubs={league}
          leagueLineups={isLineupDivision(tournament)}
          maxRound={Math.max(tournament.rounds, lastRound?.roundNumber ?? 0)}
          latestCompletedRound={latestCompleted?.roundNumber ?? 0}
          suggestedWithdrawalRounds={suggestedWithdrawalRounds}
          moveTargets={moveTargets}
        />
        {/* Draw numbers (team leagues, Phase 3): the Berger positions of a team round robin. */}
        {isSystem(tournament.type, "RR_TEAM") && tournament.rrMode !== "manual" && (
          <DrawNumbersPanel tournamentId={tournament.id} readOnly={readOnly} hasRounds={tournament.roundsList.length > 0} />
        )}
        {penalties && (
          <TeamPenaltiesPanel
            tournamentId={tournament.id}
            teams={tournament.teams.map((team) => ({ id: team.id, name: team.name }))}
            penalties={penalties}
            readOnly={readOnly}
          />
        )}
      </div>
    </div>
  );
}

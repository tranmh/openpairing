import { mainIdOf } from "@/lib/follow-up/links";
import { MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import type { Metadata } from "next";
import { isSeededByClubRating } from "@/lib/club-rating/seeding";
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import Link from "next/link";
import { PlayerTable } from "@/components/tournament/player-table";
import { WamGroupDialog } from "@/components/tournament/wam-group-dialog";
import { PlannedRoundsNote } from "@/components/tournament/planned-rounds-note";
import { SectionHelp } from "@/components/ui/section-help";
import { DashboardPrintRow } from "@/components/print/dashboard-print-row";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { isSystem, isTeamTournament } from "@/lib/tournament-types";
import { getTournamentAccess } from "@/lib/tournament-access";
import { dashboardPlayerRows } from "@/lib/player-read-only";
import { effectiveAgeClassCutoff } from "@/lib/category/age-class";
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
      page: t("tournamentPlayers"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PlayersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireTournamentPage(id);

  const tournament = await db.tournament.findUnique({
    where: { id },
    include: {
      players: { orderBy: { startingRank: "asc" } },
      // Match the API gate: only non-PENDING rounds count as "tournament
      // running". PENDING placeholders from import/restore must NOT trigger
      // the mid-tournament danger-zone dialog.
      roundsList: {
        where: { status: { not: "PENDING" } },
        select: { id: true },
        take: 1,
      },
      categoryConfigs: {
        orderBy: [{ type: "asc" }, { priority: "asc" }],
        select: { id: true, type: true, name: true, maxValue: true, minValue: true, genderFilter: true },
      },
      // Swiss subgroups — pairing preference for point-tied players
      // (individual Swiss + bbpPairings only; see PlayerTable).
      subgroups: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          players: {
            select: { id: true, name: true, startingRank: true },
            orderBy: { startingRank: "asc" },
          },
        },
      },
      _count: { select: { teams: true } },
    },
  });

  if (!tournament) {
    notFound();
  }

  // Sibling tournaments in the same event that players may be moved to —
  // every one, before or after its start (docs/plans/arbiter-flexibility.md,
  // Phase 4): a started target (a non-PENDING round) takes the players as
  // late entrants, and the dialog labels it. Standalone tournaments (no
  // eventId) have none.
  let moveTargets: Array<{ id: string; name: string; type: string; started: boolean }> = [];
  if (tournament.eventId) {
    const siblings = await db.tournament.findMany({
      where: {
        eventId: tournament.eventId,
        ...MAIN_TOURNAMENT,
        id: { not: await mainIdOf(tournament.id) },
      },
      select: {
        id: true,
        name: true,
        type: true,
        _count: { select: { roundsList: { where: { status: { not: "PENDING" } } } } },
      },
      orderBy: { name: "asc" },
    });
    moveTargets = siblings.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      started: s._count.roundsList > 0,
    }));
  }

  // Layout already guarantees access is non-null; readOnly hides every
  // mutating control for foreign arbiters (defense in depth — the APIs 403).
  const access = await getTournamentAccess(id);
  const readOnly = access?.readOnly ?? true;

  // The rows this viewer may see (a foreign arbiter loses email,
  // registeredBy, claimCode and staffRemark, as on the API), dates serialized
  // for the client component.
  const players = dashboardPlayerRows(tournament.players, access?.access);
  const clubSeeded = await isSeededByClubRating(tournament.id, tournament.players);

  // Parse age groups from comma-separated string
  const ageGroups = tournament.ageGroups
    ? tournament.ageGroups.split(",").map((g) => g.trim()).filter(Boolean)
    : [];
  // The cutoff date (Stichtag) of the age-class column: the stored one, else
  // 1 January of the start year (UTC, src/lib/category/age-class.ts).
  const ageClassCutoff = effectiveAgeClassCutoff(tournament.cutoffDate, tournament.dateFrom).toISOString();

  const t = await getTranslations("player");
  const th = await getTranslations("arbiterHelp");
  // The heading shares the page-title key so the tab title and h2 never drift.
  const tTitle = await getTranslations("pageTitle");
  const activeCount = tournament.players.filter((p) => p.active).length;
  const totalCount = tournament.players.length;
  const hasRounds = tournament.roundsList.length > 0;
  // Round 1 is paired in the first stage; with StageGroups the grouped RR
  // branch applies rrSortOrder for every rrMode (pre-R1 notice scope).
  const firstStage = await db.stage.findFirst({
    where: { tournamentId: tournament.id },
    orderBy: { index: "asc" },
    select: { _count: { select: { groups: true } } },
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
        playerCount={activeCount}
        teamCount={isTeam ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <DashboardPrintRow
          slugOrId={tournament.publicSlug ?? tournament.id}
          surface="players"
        />
        {/* Access slips (docs/plans/offline-single-binary.md, Phase 4 C): managers only. */}
        {!readOnly && (
          <div className="flex justify-end print:hidden">
            <Link href={`/tournaments/${tournament.id}/players/access-slips`} className="text-sm underline" data-testid="players-access-slips-link">
              {t("accessSlipsLink")}
            </Link>
          </div>
        )}
        <h2 className="bg-h2">
          {tTitle("tournamentPlayers")}{" "}
          <span className="count">
            {t("activeCount", { active: activeCount, total: totalCount })}
          </span>
        </h2>
        <SectionHelp text={th("players.section")} />
        {isSystem(tournament.type, "WAM") && !readOnly && (
          <WamGroupDialog tournamentId={tournament.id} playerCount={activeCount} started={tournament.status !== "SETUP"} prominent />
        )}
        <PlannedRoundsNote tournamentId={tournament.id} />
        <PlayerTable
          tournamentId={tournament.id}
          tournamentType={tournament.type}
          isSchoolTournament={tournament.isSchoolTournament}
          publicSlug={tournament.publicSlug}
          initialPlayers={players as never}
          ageGroups={ageGroups}
          ageClassCutoff={ageClassCutoff}
          categories={tournament.categoryConfigs.map((c) => ({
            ...c,
            // GENDER modifier ("female U18"): without it the group filter
            // counted every U18 player in a female-only category.
            genderFilter: c.genderFilter === "F" || c.genderFilter === "M" ? c.genderFilter : null,
          }))}
          sortingDisplay={tournament.sortingDisplay}
          rrMode={(tournament as { rrMode?: string }).rrMode ?? "standard"}
          rrSortOrder={tournament.rrSortOrder}
          rrGrouped={(firstStage?._count.groups ?? 0) > 0}
          clubSeeded={clubSeeded}
          hasRounds={hasRounds}
          fideRatingType={tournament.fideRatingType}
          readOnly={readOnly}
          moveTargets={moveTargets}
          hasEvent={!!tournament.eventId}
          initialSubgroups={tournament.subgroups}
          pairingEngine={tournament.pairingEngine}
          fideModeActive={tournament.fideMode === "ACTIVE"}
        />
      </div>
    </div>
  );
}

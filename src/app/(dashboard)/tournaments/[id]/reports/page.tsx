import { loadReportRoundNumbers } from "@/lib/stages/completed-rounds";
import "./print.css";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";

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
      page: t("reports"),
      contexts: tournamentContexts(tournament),
    }),
  };
}
import { isTeamTournament as _isTeamTournament } from "@/lib/tournament-types";
import { isSystem, isTeamTournament } from "@/lib/tournament-types";
import { WamGroupBar } from "@/components/wam/group-bar";
import { GroupTrees } from "@/components/wam/group-trees";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { wamGroupView } from "@/lib/wam/group-view";
import { getPlayerRating } from "@/lib/pairing/converter";
import { parseLayoutColumns } from "@/lib/reports/layout";
import { isCustomizable } from "@/lib/reports/column-defaults";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import type { ReportType } from "@/lib/reports/format";
import type { SortingDisplay } from "@/generated/prisma/client";
import { ReportToolbar } from "@/components/reports/report-toolbar";
import {
  reportsTournamentInclude,
  type ReportViewContext,
  type ReportViewTarget,
} from "./_views/context";
import { getReportView } from "./_views/registry";
import { renderBulkEntry } from "./_views/bulk-entry";
import { playerListExtrasFor, playerListOptionalColumns } from "@/lib/reports/player-list-extras";
import { viewerIsSuperAdmin as loadViewerIsSuperAdmin } from "@/lib/reports/viewer";
import { parseOfficialDwzAlgorithm } from "@/lib/dwz/official/evaluate-tournament";
import { inLeagueSeason } from "@/lib/league/season-fact";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    type?: string;
    round?: string;
    bulk?: string;
    reports?: string;
    algorithm?: string;
    group?: string;
  }>;
}) {
  const session = await auth();
  if (!session) redirect("/login");

  const { id } = await params;
  await requireTournamentPage(id);
  const {
    type: typeParam,
    round: roundParam,
    bulk: bulkParam,
    reports: reportsParam,
    algorithm: algorithmParam,
    group: groupParam,
  } = await searchParams;

  // The SUPER_ADMIN-only report (the DWZ engine test), by the database role.
  const viewerIsSuperAdmin = await loadViewerIsSuperAdmin();

  const reportType = (typeParam ?? "starting-rank") as ReportType;

  const tournament = await db.tournament.findUnique({
    where: { id },
    include: reportsTournamentInclude,
    // The offline binary's season fact (`inLeagueSeason`, team leagues review m1).
    omit: { remoteLeagueSeason: false },
  });

  if (!tournament) redirect("/tournaments");

  const isTeam = isTeamTournament(tournament.type);

  // The played rounds (a league round robin's table rounds too: the one
  // loader of every table surface, Phase 3 review finding 2).
  const completedRounds = await loadReportRoundNumbers(id, tournament, tournament.roundsList);

  const selectedRound = roundParam
    ? parseInt(roundParam, 10)
    : completedRounds.length > 0
      ? completedRounds[completedRounds.length - 1]
      : 1;

  const extrasOf = playerListExtrasFor(tournament);
  const playerRows = tournament.players.map((p) => ({
    ...p,
    rating: getPlayerRating(
      p.ratingNational,
      p.ratingInternational,
      tournament.sortingDisplay as SortingDisplay,
    ),
    ...extrasOf(p),
  }));
  const playerListColumns = playerListOptionalColumns(tournament, playerRows);

  const tournamentInfo = {
    name: tournament.name,
    type: tournament.type,
    dateFrom: tournament.dateFrom,
    dateTo: tournament.dateTo,
    location: tournament.location,
  };

  let activeColumns: LayoutColumn[] | null = null;
  let layoutFontSize = 12;
  let layoutFontFamily = "sans-serif";

  if (isCustomizable(reportType)) {
    const activeLayout = await db.reportLayout.findFirst({
      where: { tournamentId: id, reportType, isDefault: true },
    });
    if (activeLayout) {
      activeColumns = parseLayoutColumns(activeLayout.columns);
      layoutFontSize = activeLayout.fontSize;
      layoutFontFamily = activeLayout.fontFamily;
    }
  }

  const needsStats = reportType === "statistics" ||
    (bulkParam === "true" && reportsParam?.includes("statistics"));
  const allPlayersForStats = needsStats
    ? await db.player.findMany({
        where: { tournamentId: id },
        select: {
          title: true,
          ratingInternational: true,
          ratingNational: true,
          federation: true,
          sex: true,
          active: true,
        },
      })
    : [];

  const selectedRoundData = tournament.roundsList.find(
    (r) => r.roundNumber === selectedRound,
  );

  const isTeamReport = _isTeamTournament(tournament.type);
  const completedCount = completedRounds.length;

  // WAM: the crosstable of one group (`?group=`), as in the pairings and the standings.
  const wamView = isSystem(tournament.type, "WAM") && reportType === "crosstable" && bulkParam !== "true" ? wamGroupView(tournament.players, groupParam) : null;

  const ctx: ReportViewContext = {
    id,
    tournament,
    tournamentInfo,
    playerRows,
    playerListColumns,
    isTeam,
    allPlayersForStats,
    viewerIsSuperAdmin,
    officialDwzAlgorithm: parseOfficialDwzAlgorithm(algorithmParam),
    wamGroup: wamView?.selected ?? null,
  };

  return (
    <div
      style={{
        "--report-font-size": `${layoutFontSize}px`,
        "--report-font-family": layoutFontFamily,
      } as React.CSSProperties}
    >
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
        publicSlug={tournament.publicSlug}
        currentRound={completedCount}
        totalRounds={tournament.rounds}
        playerCount={tournament.players.length}
        teamCount={isTeamReport ? tournament.teams.length : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />
      <div className="px-4 py-6 sm:px-6 lg:px-8">
      <ReportToolbar
        tournamentId={id}
        publicSlugOrId={tournament.publicSlug ?? id}
        completedRounds={completedRounds}
        tournamentType={tournament.type}
        ratedFide={tournament.ratedFide}
        // Omitted for everyone else (an omitted flag hides the admin-only reports).
        viewerIsSuperAdmin={viewerIsSuperAdmin || undefined}
        // Omitted outside a league season (the league reports stay hidden).
        leagueSeason={inLeagueSeason(tournament) || undefined}
      />

      {wamView && <WamGroupBar view={wamView} tournamentId={id} knockout={isGroupKnockout(tournament)} />}
      {bulkParam === "true" && reportsParam ? (
        <BulkPrintContent reportsParam={reportsParam} ctx={ctx} />
      ) : wamView && isGroupKnockout(tournament) ? (
        <GroupTrees tournamentId={id} group={wamView.selected} />
      ) : (
        <>
          {getReportView(reportType)?.render(ctx, {
            mode: "single",
            round: selectedRound,
            roundData: selectedRoundData,
            columns: activeColumns,
          })}
        </>
      )}
      </div>
    </div>
  );
}

async function BulkPrintContent({
  reportsParam,
  ctx,
}: {
  reportsParam: string;
  ctx: ReportViewContext;
}) {
  const entries = reportsParam.split(",").map((entry) => {
    const [type, roundStr] = entry.split(":");
    return { type: type as ReportType, round: roundStr ? parseInt(roundStr, 10) : undefined };
  });

  return (
    <>
      {entries.map((entry, idx) => {
        const roundData = entry.round
          ? ctx.tournament.roundsList.find((r) => r.roundNumber === entry.round)
          : undefined;
        const view = getReportView(entry.type);
        const target: ReportViewTarget = {
          mode: "bulk",
          round: entry.round,
          roundData,
          columns: undefined,
        };

        return (
          <div
            key={`${entry.type}-${entry.round ?? "all"}-${idx}`}
            style={idx > 0 ? { pageBreakBefore: "always" } : undefined}
          >
            {/* Round-specific entries need a `type:round` suffix; without one the wrapper stays empty. */}
            {renderBulkEntry(entry.type, view, ctx, target)}
          </div>
        );
      })}
    </>
  );
}

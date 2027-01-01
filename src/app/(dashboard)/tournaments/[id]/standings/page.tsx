import { roundPhasesOf } from "@/lib/round-phases/phases";
import { PhaseTables } from "@/components/round-phases/phase-tables";
import { PhaseOverallNote } from "@/components/round-phases/phase-ranges";
import { PlayerName } from "@/components/pairing/player-card";
import { GroupComparisons, LiveStageTable, StageMark } from "@/components/follow-up/stage-outlook";
import { TiebreakLabel } from "@/components/tournament/tiebreak-label";
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { loadClassicStandings } from "@/lib/standings/classic-standings";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadReportFirstStage } from "@/lib/reports/stage-scopes";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import { playedRoundsOf, TABLE_ROUND_STAGE_SELECT, tableRuleOf, type TableRule } from "@/lib/league/played-matches";
import { tableRoundsWhere } from "@/lib/league/played-matches-load";
import { loadCategoryPlayerMap } from "@/lib/category/load-filter";
import type { StandingsResult } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import type { WamStandingsResult } from "@/lib/wam/wam-calculator";
import type { KoStandingsResult } from "@/lib/knockout/ko-calculator";
import { calculateBoardPerformanceFromData } from "@/lib/tiebreak/board-performance";
import { isKnockoutTournament, canHaveStageGroups, isSystem, isTeamTournament } from "@/lib/tournament-types";
import { showsDivisionZones } from "@/lib/league/zones";
import { ZoneLegend, ZoneMarker, zoneMarksByTeam, zoneRowClass, type ZoneLabels } from "@/components/league/zone-marker";
import type { ZoneSlots } from "@/lib/league/zones";
import { leagueTableNotes, rowHasDeduction, type LeagueTableNote } from "@/lib/league/table-notes";
import { loadTeamPenalties } from "@/lib/league/penalties";
import { DeductionMark, LeagueTableNotes } from "@/components/league/table-notes";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getPlayerRating } from "@/lib/pairing/converter";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import type { SortingDisplay, CategoryType } from "@/generated/prisma/client";
import {
  RatingPreviewCell,
  anyPlayerHasRatingPreview,
} from "@/components/dwz/rating-preview-cell";
import { DashboardPrintRow } from "@/components/print/dashboard-print-row";
import { SectionHelp } from "@/components/ui/section-help";
import { WamGroupBar } from "@/components/wam/group-bar";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { inGroupOnShow, loadWamGroupView } from "@/lib/wam/group-view";
import { HallLinks } from "@/components/hall/hall-links";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { withdrawnRowClass } from "@/lib/withdrawn-row";
import { SEASON_FACT_SELECT } from "@/lib/league/season-fact";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ round?: string; category?: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const sp = (await searchParams) ?? {};
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};

  const qualifiers: string[] = [];
  if (sp.round) qualifiers.push(t("round", { n: sp.round }));
  if (sp.category) {
    const cat = tournament.categoryConfigs.find((c) => c.id === sp.category);
    if (cat) qualifiers.push(cat.name);
  }

  return {
    title: buildPageTitle({
      page: t("standings"),
      qualifiers,
      contexts: tournamentContexts(tournament),
    }),
  };
}

function RoundSelector({
  completedRounds,
  selectedRound,
  tournamentId,
  categoryParam,
  roundLabel,
}: {
  completedRounds: { roundNumber: number }[];
  selectedRound: number;
  tournamentId: string;
  categoryParam?: string;
  roundLabel: string;
}) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {completedRounds.map((r) => (
        <Link
          key={r.roundNumber}
          href={`/tournaments/${tournamentId}/standings?round=${r.roundNumber}${categoryParam ? `&category=${categoryParam}` : ""}`}
          className={`inline-flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
            r.roundNumber === selectedRound
              ? "bg-primary text-primary-foreground"
              : "border bg-background hover:bg-accent"
          }`}
        >
          {roundLabel} {r.roundNumber}
        </Link>
      ))}
    </div>
  );
}

/**
 * One table of the page: the whole field (`group` null), or one group of a
 * grouped round-robin stage (open issues A12) — headed by the group's name,
 * which names its table.
 */
interface StandingsTable<S> {
  group: { id: string; label: string } | null;
  standings: S;
}

function groupHeadingId(groupId: string): string {
  return `standings-group-${groupId}`;
}

/** A group's section: its heading, then its table (named by the heading). */
function GroupSection({ group, children }: { group: { id: string; label: string }; children: React.ReactNode }) {
  return (
    <section data-testid="standings-group" className="space-y-1">
      <h3 id={groupHeadingId(group.id)} className="bg-h3" style={{ breakAfter: "avoid" }}>
        {group.label}
      </h3>
      {children}
    </section>
  );
}

async function TeamStandingsView({
  tournamentId,
  tables,
  tournament,
  completedRounds,
  selectedRound,
  tableRule,
  translations,
  zoneSlots,
  zoneLabels,
  withdrawnLast = false,
}: {
  tournamentId: string;
  /** Team leagues (Phase 2b): the division ranks withdrawn teams last (a footnote says so). */
  withdrawnLast?: boolean;
  /** One table, or one per group of a grouped stage. */
  tables: StandingsTable<TeamStandingsResult>[];
  /** Team leagues: the division's promotion / relegation slots (null: no zones). */
  zoneSlots: ZoneSlots | null;
  zoneLabels: ZoneLabels;
  tournament: {
    name: string;
    sortingDisplay: string;
    boardCount: number;
  };
  completedRounds: { roundNumber: number }[];
  selectedRound: number;
  /** The division's table rule (`tableRuleOf`): which rounds the board performance counts. */
  tableRule: TableRule;
  translations: {
    rank: string;
    team: string;
    avgRtg: string;
    mp: string;
    gp: string;
    boardPerformance: string;
    board: string;
    player: string;
    rtg: string;
    games: string;
    score: string;
    percent: string;
    /** Preformatted "after round X of Y rounds (Z completed)" line. */
    footer: string;
    round: string;
    withdrawn: string;
  };
}) {
  // Load board pairing data for board performance: the rounds the table
  // counts (a league round robin's decided matches of rounds not completed
  // too — `playedRoundsOf`, the one rule of every table surface).
  const boardRounds = await db.round.findMany({
    where: tableRoundsWhere(tournamentId, tableRule, { upToRound: selectedRound }),
    include: {
      // A league division's rounds by their stage's system (`roundCountsPlayed`).
      ...(tableRule.league ? TABLE_ROUND_STAGE_SELECT : {}),
      teamPairings: {
        include: {
          homeTeam: { select: { id: true, name: true } },
          awayTeam: { select: { id: true, name: true } },
          boardPairings: {
            include: {
              whitePlayer: {
                select: {
                  id: true,
                  name: true,
                  ratingNational: true,
                  ratingInternational: true,
                },
              },
              blackPlayer: {
                select: {
                  id: true,
                  name: true,
                  ratingNational: true,
                  ratingInternational: true,
                },
              },
            },
          },
        },
      },
    },
  });
  const dbRounds = playedRoundsOf(boardRounds, tableRule);
  // Final review: the matches the table strikes are no board performance
  // either, and a board counts with its official result (as the league
  // statistics' best boards).
  const struck = new Set(tables.flatMap((tb) => tb.standings.struckTeamIds ?? []));

  const flatBoardPairings = dbRounds.flatMap((r) =>
    r.teamPairings.filter((tp) => !struck.has(tp.homeTeam.id) && !(tp.awayTeam && struck.has(tp.awayTeam.id))).flatMap((tp) =>
      tp.boardPairings.map((bp) => ({
        boardNumber: bp.boardNumber,
        whitePlayerId: bp.whitePlayer.id,
        blackPlayerId: bp.blackPlayer?.id ?? null,
        result: bp.officialResult ?? bp.result,
        whitePlayerName: bp.whitePlayer.name,
        blackPlayerName: bp.blackPlayer?.name ?? null,
        whitePlayerRating: getPlayerRating(
          bp.whitePlayer.ratingNational,
          bp.whitePlayer.ratingInternational,
          tournament.sortingDisplay as SortingDisplay,
        ),
        blackPlayerRating: bp.blackPlayer
          ? getPlayerRating(
              bp.blackPlayer.ratingNational,
              bp.blackPlayer.ratingInternational,
              tournament.sortingDisplay as SortingDisplay,
            )
          : 0,
        homeTeamId: tp.homeTeam.id,
        homeTeamName: tp.homeTeam.name,
        awayTeamId: tp.awayTeam?.id ?? null,
        awayTeamName: tp.awayTeam?.name ?? null,
        whiteIsHome: bp.whiteIsHome,
      })),
    ),
  );

  const boardPerformance = calculateBoardPerformanceFromData(
    flatBoardPairings,
    tournament.boardCount,
  );

  // Team leagues (Phase 2b): the footnotes of the table — point deductions
  // with reason and date, the § 15 (6) deduction, withdrawn teams last.
  const penalties = tables.some((tb) => tb.standings.rows.some((r) => r.penalty))
    ? await loadTeamPenalties(tournamentId)
    : [];
  const tn = await getTranslations("league.notes");
  const format = await getFormat();
  const noteText = (note: LeagueTableNote) => tn(note.key, note.params);

  return (
    <>
      <div className="print:hidden">
        <RoundSelector
          completedRounds={completedRounds}
          selectedRound={selectedRound}
          tournamentId={tournamentId}
          roundLabel={translations.round}
        />
      </div>

      {/* Team standings table (one per group of a grouped stage) */}
      {tables.map(({ group, standings: teamStandings }) => {
        const zones = zoneMarksByTeam(teamStandings.rows, zoneSlots);
        const table = (
      <div key={group?.id ?? "all"} className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm" aria-labelledby={group ? groupHeadingId(group.id) : undefined}>
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium">{translations.rank}</th>
              <th className="px-3 py-2 text-left font-medium">{translations.team}</th>
              <th className="px-3 py-2 text-right font-medium">{translations.avgRtg}</th>
              <th className="px-3 py-2 text-right font-medium">{translations.mp}</th>
              <th className="px-3 py-2 text-right font-medium">{translations.gp}</th>
              {teamStandings.tiebreakColumns.map((col) => (
                <th
                  key={col.type}
                  className="px-3 py-2 text-right font-medium"
                >
                  <TiebreakLabel column={col} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {teamStandings.rows.map((row, i) => (
              <tr key={row.teamId} className={withdrawnRowClass(`border-b ${zoneRowClass(zones.get(row.teamId))}`.trim(), row.withdrawn)}>
                <td className="px-3 py-2">
                  {row.rank}
                  <ZoneMarker mark={zones.get(row.teamId)} labels={zoneLabels} />
                </td>
                <td className="px-3 py-2 font-medium whitespace-nowrap">
                  {row.name}
                  {row.withdrawn && (
                    <span className="ml-2 text-xs text-muted-foreground">({translations.withdrawn})</span>
                  )}
                  <StageMark surface="dashboard" tournamentId={tournamentId} entrantId={row.teamId} place={i + 1} />
                </td>
                <td className="px-3 py-2 text-right">{row.averageRating}</td>
                <td className="px-3 py-2 text-right font-semibold">
                  {format.score(row.matchPoints)}
                  <DeductionMark show={rowHasDeduction(row)} label={tn("markLabel")} />
                </td>
                <td className="px-3 py-2 text-right">
                  {format.score(row.gamePoints)}
                </td>
                {row.tiebreaks.map((tb, i) => (
                  <td key={i} className="px-3 py-2 text-right">
                    {format.tiebreak(tb.value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <ZoneLegend marks={zones} labels={zoneLabels} />
        <LeagueTableNotes
          notes={leagueTableNotes(teamStandings.rows, penalties, { withdrawnLast, upToRound: selectedRound, reports: teamStandings.reportCounts })}
          title={tn("title")}
          text={noteText}
        />
      </div>
        );
        return group ? (
          <GroupSection key={group.id} group={group}>
            {table}
          </GroupSection>
        ) : (
          table
        );
      })}

      {/* Board performance */}
      <h2 className="text-xl font-bold mt-6">{translations.boardPerformance}</h2>
      {boardPerformance.map((board) => (
        <div key={board.boardNumber} className="space-y-1">
          <h3 className="text-sm font-semibold">{translations.board} {board.boardNumber}</h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-1.5 text-left font-medium">#</th>
                  <th className="px-3 py-1.5 text-left font-medium">{translations.team}</th>
                  <th className="px-3 py-1.5 text-left font-medium">{translations.player}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{translations.rtg}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{translations.games}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{translations.score}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{translations.percent}</th>
                </tr>
              </thead>
              <tbody>
                {board.entries.map((entry, idx) => (
                  <tr key={entry.playerId} className="border-b">
                    <td className="px-3 py-1.5">{idx + 1}</td>
                    <td className="px-3 py-1.5">{entry.teamName}</td>
                    <td className="px-3 py-1.5 font-medium">
                      {entry.playerName}
                    </td>
                    <td className="px-3 py-1.5 text-right">{entry.rating}</td>
                    <td className="px-3 py-1.5 text-right">
                      {entry.gamesPlayed}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {format.score(entry.score)}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {format.number(entry.percentage, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <p className="text-xs text-muted-foreground">{translations.footer}</p>
    </>
  );
}

export default async function StandingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ round?: string; category?: string; group?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { id } = await params;
  await requireTournamentPage(id);
  const { round: roundParam, category: categoryParam, group: groupParam } = await searchParams;

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      // Team leagues: the zone markers of a division's table.
      promotionSlots: true,
      relegationSlots: true,
      promotionPlayoff: true,
      relegationPlayoff: true,
      leagueWithdrawnLast: true,
      rounds: true,
      roundPhases: true,
      timeControlType: true,
      federation: true,
      registrationOpen: true,
      checkInEnabled: true,
      publicSlug: true,
      sortingDisplay: true,
      boardCount: true,
      // The table rule (team leagues, Phase 3 part C): a league season's kind.
      ...SEASON_FACT_SELECT,
      _count: { select: { players: true, teams: true } },
      roundsList: {
        where: { status: "COMPLETED" },
        orderBy: { roundNumber: "asc" },
        select: { roundNumber: true, stageId: true },
      },
      stages: { orderBy: { index: "asc" }, select: { id: true } },
      categoryConfigs: {
        orderBy: [{ type: "asc" }, { priority: "asc" }],
        select: {
          id: true,
          type: true,
          name: true,
          maxValue: true,
          minValue: true,
          genderFilter: true,
        },
      },
    },
  });

  if (!tournament) {
    return <p className="text-muted-foreground">Tournament not found.</p>;
  }

  // A knockout has no table, its matches are the bracket.
  if (isKnockoutTournament(tournament.type)) redirect(`/tournaments/${id}/pairings`);

  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const th = await getTranslations("arbiterHelp");

  // A multi-stage pipeline (e.g. a knockout stage appended by a mid-event
  // conversion, docs/plans/arbiter-flexibility.md Phase 3): this score table
  // is the first stage's — `tournament.type` is stage 0's system, and the
  // bracket's games must not fold into its Buchholz. Round numbers are
  // continuous, so limiting the rounds limits the table. The bracket is on
  // the pairings page and in the public standings' stage tabs.
  const stageRows = tournament.stages ?? [];
  const multiStage = stageRows.length > 1;
  // The table's rounds: a division of a league season reads the one loader
  // of every table surface (its round robin's rounds with a decided match
  // count too — Phase 3 review finding 2); any other tournament its
  // completed rounds, as read above.
  const tableRule = tableRuleOf(tournament);
  const completedRounds = tableRule.league
    ? await loadCompletedRounds(id, multiStage ? stageRows[0].id : undefined, db, { rule: tableRule })
    : multiStage
      ? tournament.roundsList.filter((r) => r.stageId === stageRows[0].id)
      : tournament.roundsList;

  const isTeam = isTeamTournament(tournament.type);
  const heroProps = {
    id: tournament.id,
    name: tournament.name,
    type: tournament.type,
    status: tournament.status as StatusKind,
    publicSlug: tournament.publicSlug,
    currentRound: completedRounds.length,
    totalRounds: tournament.rounds,
    playerCount: tournament._count.players,
    teamCount: isTeam ? tournament._count.teams : undefined,
    timeControlType: tournament.timeControlType,
    federation: tournament.federation,
    registrationOpen: tournament.registrationOpen,
    checkInEnabled: tournament.checkInEnabled,
  };

  const wamView = isSystem(tournament.type, "WAM") ? await loadWamGroupView(id, groupParam) : null;

  if (completedRounds.length === 0) {
    return (
      <div>
        <TournamentHero {...heroProps} />
        <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
          <h2 className="bg-h2">{ts("standings")}</h2>
          <SectionHelp text={th("standings.section")} />
          <LiveStageTable tournamentId={id} surface="dashboard" />
          <GroupComparisons tournamentId={id} surface="dashboard" />
          {wamView && <WamGroupBar view={wamView} tournamentId={id} knockout={isGroupKnockout(tournament)} />}
          <div className="bg-empty">
            <h3>{ts("noCompletedRounds")}</h3>
          </div>
          <Link
            href={`/tournaments/${id}`}
            className="bg-btn ghost sm print:hidden"
          >
            {ts("backToTournament")}
          </Link>
        </div>
      </div>
    );
  }

  const selectedRound = roundParam
    ? parseInt(roundParam, 10)
    : completedRounds[completedRounds.length - 1].roundNumber;

  // A grouped round-robin stage (open issues A12): one table per StageGroup,
  // scoped like the public pages and `GET /standings?stageId=`
  // (`resolveStageScope`, groups perGroup, via the reports' stage loader). Only
  // a round robin whose rounds carry a stage can be grouped; every other
  // tournament reads as before, without a stage query.
  const groupedStage =
    canHaveStageGroups(tournament.type) && tournament.roundsList.some((r) => r.stageId)
      ? await loadReportFirstStage(
          id,
          tournament.roundsList.map((r) => ({ roundNumber: r.roundNumber, status: "COMPLETED", stageId: r.stageId })),
          tournament.type,
        )
      : null;
  const groups = groupedStage?.groups ?? null;

  // Type-specific calculators: WAM groups, knockout rankings, and the score
  // tables (with the selected round) for team and individual tournaments.
  const loaded = groups
    ? isTeam
      ? {
          category: "team" as const,
          tables: await Promise.all(
            groups.map(async (g) => ({
              group: { id: g.id, label: g.label },
              standings: await loadScoreStandings(id, true, selectedRound, g.scope),
            })),
          ),
        }
      : {
          category: "individual" as const,
          tables: await Promise.all(
            groups.map(async (g) => ({
              group: { id: g.id, label: g.label },
              standings: await loadScoreStandings(id, false, selectedRound, g.scope),
            })),
          ),
        }
    : await loadClassicStandings(id, tournament.type, {
        round: selectedRound,
      });

  const teamTranslations = {
    rank: ts("rank"),
    team: tc("name"),
    avgRtg: ts("avgRtg"),
    mp: ts("mp"),
    gp: ts("gp"),
    boardPerformance: ts("boardPerformance"),
    board: tc("board"),
    player: tc("name"),
    rtg: ts("rtg"),
    games: ts("games"),
    score: tc("score"),
    percent: ts("percent"),
    footer: ts("teamStandingsFooter", {
      round: selectedRound,
      total: tournament.rounds,
      completed: completedRounds.length,
    }),
    round: tc("round"),
    withdrawn: ts("withdrawn"),
  };
  const tl = await getTranslations("league");
  const zoneLabels: ZoneLabels = {
    promotion: tl("zones.promotion"),
    relegation: tl("zones.relegation"),
    undecided: tl("zones.undecided"),
    legendTitle: tl("zones.legend"),
    playoffPromotion: tl("zones.playoffPromotion"),
    playoffRelegation: tl("zones.playoffRelegation"),
  };
  // Zones: a division's own league table (`showsDivisionZones`, shared with
  // the public page and the kiosk).
  const zoneSlots = showsDivisionZones({ type: tournament.type, multiStage, grouped: Boolean(groups), bracketRanked: false })
    ? tournament
    : null;

  const individualTranslations = {
    rank: ts("rank"),
    name: tc("name"),
    rating: tc("rating"),
    score: tc("score"),
    overall: ts("overall"),
    footer: ts("standingsFooter", {
      round: selectedRound,
      total: tournament.rounds,
      completed: completedRounds.length,
    }),
    round: tc("round"),
    players: tc("players"),
    withdrawn: ts("withdrawn"),
    dwzPreview: ts("dwzPreview"),
    dwzPreviewTooltip: ts("dwzPreviewTooltip"),
    ratingCurrentTooltip: tc("ratingCurrentTooltip"),
  };

  return (
    <div>
      <TournamentHero {...heroProps} />
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <DashboardPrintRow
          slugOrId={tournament.publicSlug ?? tournament.id}
          surface="standings"
        />
        <div className="bg-toolbar" style={{ marginBottom: 14 }}>
          <h2 className="bg-h2">{ts("standings")}</h2>
          <span style={{ flex: 1 }} />
          <HallLinks tournamentId={id} view="standings" round={selectedRound} category={categoryParam} />
          <Link
            href={`/tournaments/${id}`}
            className="bg-btn ghost sm print:hidden"
          >
            {ts("backToTournament")}
          </Link>
        </div>
        <SectionHelp text={th("standings.section")} />
        {multiStage && (
          <p className="bg-panel" style={{ fontSize: "0.75rem", padding: 8 }} data-testid="standings-first-stage-only">
            {ts("firstStageOnly")}
          </p>
        )}

      <LiveStageTable tournamentId={id} surface="dashboard" />
      <GroupComparisons tournamentId={id} surface="dashboard" />
      {wamView && <WamGroupBar view={wamView} tournamentId={id} knockout={isGroupKnockout(tournament)} />}
      <PhaseOverallNote phases={roundPhasesOf(tournament)} />
      {loaded.category === "wam" ? (
        <WamStandingsView
          tournamentId={id}
          result={{ ...loaded.standings, groups: inGroupOnShow(loaded.standings.groups, wamView, (g) => g.groupName) }}
          translations={{
            rank: individualTranslations.rank,
            name: individualTranslations.name,
            rating: individualTranslations.rating,
            score: individualTranslations.score,
          }}
        />
      ) : loaded.category === "ko" ? (
        <KoStandingsView
          result={loaded.standings}
          translations={individualTranslations}
        />
      ) : loaded.category === "ko-team" ? (
        <KoTeamStandingsView
          result={loaded.standings}
          translations={teamTranslations}
        />
      ) : loaded.category === "team" ? (
        <TeamStandingsView
          tournamentId={id}
          tables={"tables" in loaded ? loaded.tables : [{ group: null, standings: loaded.standings }]}
          tournament={{
            name: tournament.name,
            sortingDisplay: tournament.sortingDisplay,
            boardCount: tournament.boardCount,
          }}
          completedRounds={completedRounds}
          selectedRound={selectedRound}
          tableRule={tableRule}
          translations={teamTranslations}
          zoneSlots={zoneSlots}
          zoneLabels={zoneLabels}
          withdrawnLast={tournament.leagueWithdrawnLast}
        />
      ) : (
        <IndividualStandingsView
          tournamentId={id}
          tables={"tables" in loaded ? loaded.tables : [{ group: null, standings: loaded.standings }]}
          tournament={tournament}
          completedRounds={completedRounds}
          selectedRound={selectedRound}
          categoryParam={categoryParam}
          translations={individualTranslations}
        />
      )}
      <PhaseTables tournament={tournament} round={selectedRound} groups={groups} group={wamView?.selected} />
      </div>
    </div>
  );
}

async function IndividualStandingsView({
  tournamentId,
  tables,
  tournament,
  completedRounds,
  selectedRound,
  categoryParam,
  translations,
}: {
  tournamentId: string;
  /** One table, or one per group of a grouped stage. */
  tables: StandingsTable<StandingsResult>[];
  tournament: {
    name: string;
    sortingDisplay: string;
    categoryConfigs: { id: string; type: CategoryType; name: string; maxValue: number | null; minValue: number | null; genderFilter: string | null }[];
  };
  completedRounds: { roundNumber: number }[];
  selectedRound: number;
  categoryParam?: string;
  translations: {
    rank: string;
    name: string;
    rating: string;
    score: string;
    overall: string;
    /** Preformatted "after round X of Y rounds (Z completed)" line. */
    footer: string;
    round: string;
    players: string;
    withdrawn: string;
    dwzPreview: string;
    dwzPreviewTooltip: string;
    ratingCurrentTooltip: string;
  };
}) {
  const format = await getFormat();
  const categories = tournament.categoryConfigs;
  // Each table keeps the rows of the selected category (a group without one is
  // omitted, open issues A12); ranks are renumbered per table.
  let displayTables = tables.map((table) => ({ ...table, rows: table.standings.rows }));
  let activeCategoryName: string | null = null;

  if (categories.length > 0 && categoryParam) {
    const selectedCategory = categories.find((c) => c.id === categoryParam);
    if (selectedCategory) {
      // Only the player map is shared with the public page and the kiosk: the
      // category comes from the preloaded `tournament.categoryConfigs`.
      const playerMap = await loadCategoryPlayerMap(
        tournamentId,
        tournament.sortingDisplay as SortingDisplay,
      );

      const { filterStandingsByCategory } = await import(
        "@/lib/category/filter"
      );
      const filter = {
        type: selectedCategory.type,
        maxValue: selectedCategory.maxValue ?? 0,
        minValue: selectedCategory.minValue,
        genderFilter: (selectedCategory.genderFilter ?? null) as
          | "F"
          | "M"
          | null,
      };
      displayTables = displayTables
        .map((table) => ({ ...table, rows: filterStandingsByCategory(table.standings.rows, filter, playerMap) }))
        .filter((table) => table.group === null || table.rows.length > 0);
      activeCategoryName = selectedCategory.name;
    }
  }

  return (
    <>
      <div className="print:hidden">
        <RoundSelector
          completedRounds={completedRounds}
          selectedRound={selectedRound}
          tournamentId={tournamentId}
          categoryParam={categoryParam}
          roundLabel={translations.round}
        />
      </div>

      {/* Category tabs */}
      {categories.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap print:hidden">
          <Link
            href={`/tournaments/${tournamentId}/standings?round=${selectedRound}`}
            className={`inline-flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              !categoryParam
                ? "bg-primary text-primary-foreground"
                : "border bg-background hover:bg-accent"
            }`}
          >
            {translations.overall}
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`/tournaments/${tournamentId}/standings?round=${selectedRound}&category=${cat.id}`}
              className={`inline-flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                categoryParam === cat.id
                  ? "bg-primary text-primary-foreground"
                  : "border bg-background hover:bg-accent"
              }`}
            >
              {cat.name}
            </Link>
          ))}
        </div>
      )}

      {/* Standings table (one per group of a grouped stage) */}
      {displayTables.map(({ group, standings, rows: displayRows }) => {
        const showDwz = anyPlayerHasRatingPreview(standings.rows);
        const table = (
      <div key={group?.id ?? "all"} className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm" aria-labelledby={group ? groupHeadingId(group.id) : undefined}>
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium">{translations.rank}</th>
              <th className="px-3 py-2 text-left font-medium">{translations.name}</th>
              <th className="px-3 py-2 text-right font-medium">{translations.rating}</th>
              <th className="px-3 py-2 text-right font-medium">{translations.score}</th>
              {showDwz && (
                <th
                  className="px-3 py-2 text-right font-medium"
                  title={translations.dwzPreviewTooltip}
                >
                  {translations.dwzPreview}
                </th>
              )}
              {standings.tiebreakColumns.map((col) => (
                <th
                  key={col.type}
                  className="px-3 py-2 text-right font-medium"
                >
                  <TiebreakLabel column={col} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {displayRows.map((row) => (
              <tr key={row.playerId} className={withdrawnRowClass("border-b", row.withdrawn)}>
                <td className="px-3 py-2">{row.rank}</td>
                <td className="px-3 py-2 font-medium whitespace-nowrap">
                  <Link
                    href={`/tournaments/${tournamentId}/players/${row.playerId}`}
                    className="hover:underline"
                  >
                    {row.name}
                  </Link>
                  {row.withdrawn && <span className="ml-2 text-xs text-muted-foreground">({translations.withdrawn})</span>}
                  {/* The place in the whole table, also under a category filter. */}
                  <StageMark surface="dashboard" tournamentId={tournamentId} entrantId={row.playerId} place={standings.rows.findIndex((r) => r.playerId === row.playerId) + 1} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {row.rating}
                  {row.currentRating !== row.rating && (
                    <span
                      className="ml-1 text-xs text-muted-foreground"
                      title={translations.ratingCurrentTooltip}
                    >
                      ({row.currentRating})
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right font-semibold">
                  {format.score(row.score)}
                </td>
                {showDwz && (
                  <td className="px-3 py-2 text-right">
                    <RatingPreviewCell
                      dwz={row.dwz}
                      elo={row.elo}
                      order={standings.ratingPreviewOrder}
                    />
                  </td>
                )}
                {row.tiebreaks.map((tb, i) => (
                  <td key={i} className="px-3 py-2 text-right">
                    {format.tiebreak(tb.value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
        );
        return group ? (
          <GroupSection key={group.id} group={group}>
            {table}
          </GroupSection>
        ) : (
          table
        );
      })}

      <p className="text-xs text-muted-foreground">
        {activeCategoryName ? `${activeCategoryName}: ` : ""}
        {translations.footer}
        {activeCategoryName && ` (${displayTables.reduce((n, t) => n + t.rows.length, 0)} ${translations.players})`}
      </p>
    </>
  );
}

function KoStandingsView({
  result,
  translations,
}: {
  result: KoStandingsResult;
  translations: { rank: string; name: string };
}) {

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="px-3 py-2 text-left font-medium">{translations.rank}</th>
            <th className="px-3 py-2 text-left font-medium">{translations.name}</th>
          </tr>
        </thead>
        <tbody>
          {result.entries.map((entry) => (
            <tr key={entry.playerId} className="border-b">
              <td className="px-3 py-2">{entry.rank}</td>
              <td className="px-3 py-2 font-medium whitespace-nowrap"><PlayerName id={entry.playerId} name={entry.playerName} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function KoTeamStandingsView({
  result,
  translations,
}: {
  result: KoStandingsResult;
  translations: { rank: string; team: string };
}) {

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="px-3 py-2 text-left font-medium">{translations.rank}</th>
            <th className="px-3 py-2 text-left font-medium">{translations.team}</th>
          </tr>
        </thead>
        <tbody>
          {result.entries.map((entry) => (
            <tr key={entry.playerId} className="border-b">
              <td className="px-3 py-2">{entry.rank}</td>
              <td className="px-3 py-2 font-medium whitespace-nowrap">{entry.playerName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function WamStandingsView({
  tournamentId,
  result,
  translations,
}: {
  tournamentId: string;
  result: WamStandingsResult;
  translations: {
    rank: string;
    name: string;
    rating: string;
    score: string;
  };
}) {
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const format = await getFormat();

  const dwzPreviewLabel = ts("dwzPreview");
  const dwzPreviewTooltip = ts("dwzPreviewTooltip");

  return (
    <div className="space-y-6">
      {result.groups.map((group) => {
        const showDwz = anyPlayerHasRatingPreview(group.standings.rows);
        return (
        <div key={group.groupName} className="space-y-2">
          <h3 className="text-lg font-semibold">
            {tc("group")} {group.groupName}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              (
              {ts("groupRoundsHeader", {
                completed: group.completedRounds,
                total: group.totalRounds,
              })}
              )
            </span>
          </h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium">{translations.rank}</th>
                  <th className="px-3 py-2 text-left font-medium">{translations.name}</th>
                  <th className="px-3 py-2 text-right font-medium">{translations.rating}</th>
                  <th className="px-3 py-2 text-right font-medium">{translations.score}</th>
                  {showDwz && (
                    <th
                      className="px-3 py-2 text-right font-medium"
                      title={dwzPreviewTooltip}
                    >
                      {dwzPreviewLabel}
                    </th>
                  )}
                  {group.standings.tiebreakColumns.map((col) => (
                    <th
                      key={col.type}
                      className="px-3 py-2 text-right font-medium"
                    >
                      <TiebreakLabel column={col} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.standings.rows.map((row, i) => (
                  <tr key={row.playerId} className={withdrawnRowClass("border-b", row.withdrawn)}>
                    <td className="px-3 py-2">{row.rank}</td>
                    <td className="px-3 py-2 font-medium whitespace-nowrap">
                      <PlayerName id={row.playerId} name={row.name} />
                      {row.withdrawn && <span className="ml-2 text-xs text-muted-foreground">({ts("withdrawn")})</span>}
                      <StageMark surface="dashboard" tournamentId={tournamentId} entrantId={row.playerId} place={i + 1} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {row.rating}
                      {row.currentRating !== row.rating && (
                        <span
                          className="ml-1 text-xs text-muted-foreground"
                          title={tc("ratingCurrentTooltip")}
                        >
                          ({row.currentRating})
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {format.score(row.score)}
                    </td>
                    {showDwz && (
                      <td className="px-3 py-2 text-right">
                        <RatingPreviewCell
                          dwz={row.dwz}
                          elo={row.elo}
                          order={group.standings.ratingPreviewOrder}
                        />
                      </td>
                    )}
                    {row.tiebreaks.map((tb, i) => (
                      <td key={i} className="px-3 py-2 text-right">
                        {format.tiebreak(tb.value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        );
      })}
    </div>
  );
}

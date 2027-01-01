import { roundPhasesOf } from "@/lib/round-phases/phases";
import { PhaseTables } from "@/components/round-phases/phase-tables";
import { PhaseOverallNote } from "@/components/round-phases/phase-ranges";
import { runningStage } from "@/lib/main-tournament/running";
import { isWholeAddress, loadStageLinks, publicStagePath } from "@/lib/follow-up/links";
import { permanentRedirect, redirect } from "next/navigation";
import { TimeControlText } from "@/components/match-format/time-control-text";
import { ExpectedStageField, GroupComparisons, LiveStageTable, StageMark } from "@/components/follow-up/stage-outlook";
import { TiebreakLabel } from "@/components/tournament/tiebreak-label";
import type { ReactNode } from "react";
import Link from "next/link";
import { db } from "@/lib/db";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { loadBracketRanks, rankRowsByBracket } from "@/lib/standings/bracket-ranks";
import { WamGroupBar } from "@/components/wam/group-bar";
import { GroupTrees } from "@/components/wam/group-trees";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { loadWamGroupView, inGroupOnShow, wamGroupView } from "@/lib/wam/group-view";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { isKnockoutTournament, isTeamTournament, isTeamContext, isSystem, isBracketSystem, isKnockoutSystem } from "@/lib/tournament-types";
import { showsDivisionZones } from "@/lib/league/zones";
import { ZoneLegend, ZoneMarker, zoneMarksByTeam, zoneRowClass, type ZoneLabels } from "@/components/league/zone-marker";
import { DeductionMark, LeagueTableNotes } from "@/components/league/table-notes";
import { leagueTableNotes, rowHasDeduction, type LeagueTableNote } from "@/lib/league/table-notes";
import { loadTeamPenalties } from "@/lib/league/penalties";
import type { ZoneSlots } from "@/lib/league/zones";
import { filterRowsByCategoryId } from "@/lib/category/load-filter";
import type { SortingDisplay } from "@/generated/prisma/client";
import { getTranslations, getLocale } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import {
  RatingPreviewCell,
  anyPlayerHasRatingPreview,
} from "@/components/dwz/rating-preview-cell";
import { sanitize } from "@/lib/description/sanitize";
import { loadChromeData } from "@/lib/public/chrome-data";
import { Accommodations } from "@/components/public/accommodations";
import { RegistrationSection } from "@/components/public/registration-section";
import { PublicBracketSection } from "@/components/public/public-bracket-section";
import { SurveyCard } from "@/components/survey/survey-card";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { RoundChips } from "@/components/board-grid/round-chips";
import { fideFlavor, ratingPreviewLabelKey, type FideFlavor } from "@/lib/public/fide-flavor";
import type { StandingsScope } from "@/lib/tiebreak/types";
import type { Tournament } from "@/generated/prisma/client";
import { StageTabs } from "@/components/tournament/stage-tabs";
// Server-safe: `stage-tabs.tsx` is a client module and its exports cannot be
// CALLED from a Server Component (only rendered).
import {
  buildStageTabs,
  categoryChipHref,
  stageTabHref,
} from "@/lib/stages/stage-tabs-model";
import {
  loadPublicStagePipeline,
  resolvePublicStageScope,
  resolveSingleStageGroups,
  resolveStageView,
} from "@/lib/stages/public-surface";
import { loadStageStandings } from "@/lib/stages/standings";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { withdrawnRowClass } from "@/lib/withdrawn-row";

/** In-page sub-views of the standings landing. Standings is the default. */
type StandingsView = "standings" | "description";

/** Resolve the active sub-view from the ?view= query param. Anything other
 *  than an explicit "description" falls back to the default Standings view. */
function resolveStandingsView(viewParam: string | undefined): StandingsView {
  return viewParam === "description" ? "description" : "standings";
}

/**
 * The address of a tournament in several stages opens the stage being played,
 * after the last one the final table; "~1" and an address with a view asked
 * for stay. The address a stage had as a tournament of its own moves on.
 */
async function openRunningStage(slugOrId: string, id: string, viewAsked: boolean) {
  if (!isWholeAddress(slugOrId)) return;
  const links = await loadStageLinks(id, true);
  const own = links.find((l) => l.id === id);
  if (links.length < 2 || !own) return;
  if (own.depth > 0) {
    if (own.slug && own.slug !== slugOrId && slugOrId !== id && !viewAsked) permanentRedirect(publicStagePath(own));
    return;
  }
  if (viewAsked) return;
  const all = await loadStageLinks(id);
  if (all.every((l) => l.status === "COMPLETED")) redirect(`${publicStagePath(own)}/final-table`);
  const open = runningStage(links);
  if (open.id !== id) redirect(publicStagePath(open));
}

export default async function PublicStandingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<{
    round?: string;
    view?: string;
    category?: string;
    stage?: string;
    group?: string;
    invite?: string;
  }>;
}) {
  const { slugOrId } = await params;
  const {
    group: groupParam,
    round: roundParam,
    view: viewParam,
    category: categoryRaw,
    stage: stageParam,
    invite,
  } = await searchParams;
  const chrome = await loadChromeData(slugOrId);
  await openRunningStage(slugOrId, chrome.tournament.id, Object.keys(await searchParams).length > 0);

  const { tournament, basePath } = chrome;
  const ts = await getTranslations("standings");
  const tStages = await getTranslations("stages");
  const view: StandingsView = resolveStandingsView(viewParam);
  const hasDescription = await tournamentHasDescription(tournament);

  // Multi-stage pipeline (docs/plans/multi-stage-pipeline.md §Public/kiosk).
  // `multiStage: false` for every classic tournament after ONE `stage.findMany`, so
  // no tab strip is built and every branch below reduces to what it was.
  const pipeline = await loadPublicStagePipeline(tournament.id);
  const stageView = resolveStageView(pipeline, stageParam);
  const selectedStage = stageView.view === "stage" ? stageView.stage : null;
  const showFinalRanking = stageView.view === "final";
  const isWamType = isSystem(tournament.type, "WAM");
  const isTeamType = isTeamTournament(tournament.type);
  // Categories only filter individual (non-WAM, non-team) standings — that's
  // where the dashboard exposes them too.
  const categories =
    isWamType || isTeamType
      ? []
      : await db.categoryConfig.findMany({
          where: { tournamentId: tournament.id },
          orderBy: { priority: "asc" },
          select: { id: true, name: true },
        });
  const categoryParam = categories.some((c) => c.id === categoryRaw)
    ? categoryRaw
    : undefined;

  // Built AFTER the category resolution on purpose (M8): a stage tab must carry
  // the sub-view and the category the visitor is reading over to the new stage —
  // only the round resets, because round numbers are pipeline-global.
  const stageTabs = pipeline.multiStage
    ? buildStageTabs({
        stages: pipeline.stages,
        hrefFor: (key) =>
          stageTabHref({
            path: basePath,
            stageKey: key,
            ...(view === "description" ? { view } : {}),
            ...(categoryParam ? { category: categoryParam } : {}),
          }),
        // The Endstand only exists once the terminal stage is COMPLETED — offering
        // the tab earlier would show a table the plan explicitly calls partial.
        ...(pipeline.finalRankingAvailable
          ? { finalLabel: tStages("tabs.finalRanking") }
          : {}),
      })
    : [];
  const stageTabStrip =
    stageTabs.length > 0 ? (
      <StageTabs
        items={stageTabs}
        activeKey={showFinalRanking ? "final" : (selectedStage?.id ?? null)}
        data-testid="stage-standings-tabs"
      />
    ) : null;

  // A knockout has no table: the tournament's address shows its bracket.
  if (isKnockoutTournament(tournament.type) && !pipeline.multiStage) {
    const onDescription = view === "description" && hasDescription;
    return (
      <>
        <PublicTournamentChrome
          activeTab={onDescription ? "description" : "bracket"}
          basePath={basePath}
          tournament={tournament}
          currentRound={chrome.currentRound}
          roundsPlayed={chrome.roundsPlayed}
          event={chrome.event}
          editHref={chrome.editHref}
          playerCount={chrome.playerCount}
          hasBroadcastGames={chrome.hasBroadcastGames}
        />
        <div className="bracket-wide px-3 py-6 sm:px-8">
          <SurveyCard tournament={tournament} />
          {!onDescription && <RegistrationSection tournament={tournament} invite={invite} />}
          {onDescription ? <TournamentDescription tournament={tournament} /> : <PublicBracketSection tournamentId={tournament.id} />}
          <div style={{ marginTop: 24 }}>
            <TournamentInfo tournament={tournament} />
          </div>
        </div>
      </>
    );
  }

  // A public table (team leagues, Phase 5 review M1): captain reports the
  // division does not release before approval are held back.
  const completedRounds = await loadCompletedRounds(tournament.id, selectedStage?.id, undefined, {
    type: selectedStage?.pairingSystem ?? tournament.type,
    publicView: true,
  });

  // A stage decides its own table's flavour; `tournament.type` is pinned to stage
  // 0's system and would send a KNOCKOUT stage through the Swiss table.
  const isWam = selectedStage ? isSystem(selectedStage.pairingSystem, "WAM") : isWamType;
  const groupKnockout = isGroupKnockout(tournament, selectedStage?.pairingSystem);
  const isTeam = isTeamContext(tournament, selectedStage);
  const isBracketStage = selectedStage
    ? isBracketSystem(selectedStage.pairingSystem)
    : false;
  // A single-stage knockout: the score table's rows, the bracket's ranks
  // (follow-up F-A8, like standings.json and the kiosk). A bracket stage of a
  // pipeline has its own table (StageBracketStandingsTable).
  const bracketSystem = !selectedStage && isKnockoutSystem(tournament.type) ? tournament.type : undefined;

  // A bracket stage has no score table and a completed pipeline has an Endstand, so
  // neither depends on a COMPLETED round of the selected stage existing.
  if (completedRounds.length === 0 && !showFinalRanking && !isBracketStage) {
    return (
      <>
        <PublicTournamentChrome
          activeTab={view === "description" ? "description" : "standings"}
          basePath={basePath}
          tournament={tournament}
          currentRound={chrome.currentRound}

          roundsPlayed={chrome.roundsPlayed}
          event={chrome.event}
          editHref={chrome.editHref}
          playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
        />
        <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
          {view === "description" && hasDescription ? (
            <TournamentDescription tournament={tournament} />
          ) : (
            <>
              <SurveyCard tournament={tournament} />
              <RegistrationSection tournament={tournament} invite={invite} />
              <h2 className="bg-h2" style={{ marginBottom: 14 }}>
                {ts("standings")}
              </h2>
              {stageTabStrip}
              <LiveStageTable tournamentId={tournament.id} surface="public" />
              <GroupComparisons tournamentId={tournament.id} surface="public" />
              <ExpectedStageField tournamentId={tournament.id} surface="public" />
              {groupKnockout ? (
                <WamTrees tournamentId={tournament.id} group={groupParam} />
              ) : (
                <div className="bg-empty">
                  <h3>{ts("noCompletedRounds")}</h3>
                </div>
              )}
            </>
          )}
          <TournamentInfo tournament={tournament} />
        </div>
      </>
    );
  }

  const selectedRound = roundParam
    ? parseInt(roundParam, 10)
    : (completedRounds[completedRounds.length - 1]?.roundNumber ?? 0);

  // Scoping a score stage's table (`resolvePublicStageScope`, shared with the
  // crosstable page): one table per StageGroup of a grouped stage, else the
  // stage's scope (none for ungrouped stage 0).
  // A single-stage round robin can be grouped too (`resolveSingleStageGroups`).
  const resolvedScope =
    selectedStage && !isBracketStage
      ? await resolvePublicStageScope(selectedStage, isTeam ? "team" : "individual")
      : !pipeline.multiStage
        ? await resolveSingleStageGroups(tournament.id, tournament.type, isTeam ? "team" : "individual")
        : null;
  const stageScope: StandingsScope | undefined =
    resolvedScope?.variant === "single" ? resolvedScope.scope : undefined;
  const groupedScopes: { id: string; label: string; scope: StandingsScope }[] =
    resolvedScope?.variant === "grouped"
      ? resolvedScope.groups.map(({ group, scope }) => ({ id: group.id, label: group.label, scope }))
      : [];

  return (
    <>
      <PublicTournamentChrome
        activeTab={view === "description" ? "description" : "standings"}
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}

        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        {view === "description" && hasDescription ? (
          <TournamentDescription tournament={tournament} />
        ) : (
          <>
            <SurveyCard tournament={tournament} />
            <RegistrationSection tournament={tournament} invite={invite} />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                marginBottom: 14,
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <h2 className="bg-h2">
                {ts("standings")}{" "}
                <span className="count">
                  {ts("standingsFooter", {
                    round: selectedRound,
                    total: tournament.rounds,
                    completed: completedRounds.length,
                  })}
                </span>
              </h2>
            </div>

            {stageTabStrip}
            <LiveStageTable tournamentId={tournament.id} surface="public" />
            <GroupComparisons tournamentId={tournament.id} surface="public" />

            {!isWam && !showFinalRanking && !isBracketStage && completedRounds.length > 0 && (
              <div className="print:hidden" data-testid="round-selector" style={{ marginBottom: 16 }}>
                <RoundChips
                  total={tournament.rounds}
                  played={completedRounds[completedRounds.length - 1].roundNumber}
                  current={selectedRound}
                  hrefFor={(r) =>
                    selectedStage
                      ? `${basePath}?stage=${selectedStage.id}&round=${r}${categoryParam ? `&category=${categoryParam}` : ""}`
                      : `${basePath}?round=${r}${categoryParam ? `&category=${categoryParam}` : ""}`
                  }
                  {...(selectedStage
                    ? {
                        numbers: selectedStage.completedRoundNumbers,
                        completed: selectedStage.completedRoundNumbers,
                      }
                    : {})}
                />
              </div>
            )}

            {categories.length > 0 && !showFinalRanking && !isBracketStage && (
              <CategorySelector
                basePath={basePath}
                round={selectedRound}
                categories={categories}
                activeCategoryId={categoryParam}
                stageId={selectedStage?.id}
              />
            )}

            {!showFinalRanking && !isBracketStage && !groupKnockout && <PhaseOverallNote phases={roundPhasesOf(tournament)} />}
            {showFinalRanking ? (
              <FinalRankingTable tournament={tournament} />
            ) : isBracketStage && selectedStage ? (
              <StageBracketStandingsTable
                tournament={tournament}
                stageId={selectedStage.id}
              />
            ) : groupedScopes.length > 0 ? (
              <>
                {groupedScopes.map((group) =>
                  isTeam ? (
                    <GroupBlock key={group.id} label={group.label}>
                      <TeamStandingsTable
                        tournamentId={tournament.id}
                        round={selectedRound}
                        flavor={fideFlavor(tournament)}
                        scope={group.scope}
                      />
                    </GroupBlock>
                  ) : (
                    // The category filter applies per group (a group without
                    // a member of the category renders nothing).
                    <IndividualStandingsTable
                      key={group.id}
                      tournamentId={tournament.id}
                      basePath={basePath}
                      round={selectedRound}
                      flavor={fideFlavor(tournament)}
                      tournamentSortingDisplay={tournament.sortingDisplay}
                      categoryId={categoryParam}
                      scope={group.scope}
                      heading={group.label}
                    />
                  ),
                )}
              </>
            ) : groupKnockout ? (
              <>
                <WamTrees tournamentId={tournament.id} group={groupParam} />
                <WamStandingsTable tournamentId={tournament.id} basePath={basePath} flavor={fideFlavor(tournament)} group={groupParam} bar={false} />
              </>
            ) : isWam ? (
              <WamStandingsTable tournamentId={tournament.id} basePath={basePath} flavor={fideFlavor(tournament)} group={groupParam} />
            ) : isTeam ? (
              <TeamStandingsTable
                tournamentId={tournament.id}
                round={selectedRound}
                flavor={fideFlavor(tournament)}
                scope={stageScope}
                bracketSystem={bracketSystem}
                // Team leagues: a division's table shows its promotion / relegation zones.
                zoneSlots={
                  showsDivisionZones({
                    type: tournament.type,
                    multiStage: pipeline.multiStage,
                    grouped: groupedScopes.length > 0,
                    bracketRanked: Boolean(bracketSystem),
                  })
                    ? tournament
                    : null
                }
                withdrawnLast={tournament.leagueWithdrawnLast}
              />
            ) : (
              <IndividualStandingsTable
                tournamentId={tournament.id}
                basePath={basePath}
                round={selectedRound}
                flavor={fideFlavor(tournament)}
                tournamentSortingDisplay={tournament.sortingDisplay}
                categoryId={categoryParam}
                scope={stageScope}
                bracketSystem={bracketSystem}
              />
            )}
            {!showFinalRanking && !isBracketStage && !groupKnockout && (
              <PhaseTables tournament={tournament} round={selectedRound} groups={groupedScopes} group={groupParam} playerPath={`${basePath}/players`} />
            )}
          </>
        )}

        <div style={{ marginTop: 24 }}>
          <TournamentInfo tournament={tournament} />
        </div>
      </div>
    </>
  );
}

async function resolveDescriptionBody(tournament: {
  descriptionDe: string | null;
  descriptionEn: string | null;
}): Promise<string> {
  const locale = await getLocale();
  const primary = locale === "de" ? tournament.descriptionDe : tournament.descriptionEn;
  const fallback = locale === "de" ? tournament.descriptionEn : tournament.descriptionDe;
  const body = primary && primary.trim() ? primary : fallback ?? "";
  return body && body.trim() ? body : "";
}

async function tournamentHasDescription(tournament: {
  descriptionDe: string | null;
  descriptionEn: string | null;
}): Promise<boolean> {
  return (await resolveDescriptionBody(tournament)).length > 0;
}

async function TournamentDescription({
  tournament,
}: {
  tournament: { descriptionDe: string | null; descriptionEn: string | null };
}) {
  const body = await resolveDescriptionBody(tournament);
  if (!body) return null;
  // Defense-in-depth: sanitize at the render boundary as well as the write
  // boundary (tournament-data.ts). Legacy rows from before the write-side
  // sanitizer was wired, restored backups, or any direct Prisma update that
  // bypasses toTournamentDbData would otherwise reach this public route as
  // raw HTML and execute on every visitor.
  return (
    <section
      className="prose prose-sm max-w-none"
      data-testid="tournament-description"
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--bg-rule)",
        padding: 18,
        marginBottom: 18,
      }}
      dangerouslySetInnerHTML={{ __html: sanitize(body) }}
    />
  );
}

async function TournamentInfo({
  tournament,
}: {
  tournament: {
    organizer: string | null;
    chiefArbiter: string | null;
    director: string | null;
    federation: string | null;
    location: string | null;
    timeControl: string | null;
    timeControlType: string;
    matchSections?: string | null;
    encounterSections?: string | null;
    roundPhases?: string | null;
    ratedFide: boolean;
    ratedNational: boolean;
    rounds: number;
    remarks: string | null;
    accommodations: string | null;
  };
}) {
  const tt = await getTranslations("tournament");
  const tTimeControl = await getTranslations("timeControlType");
  const tc = await getTranslations("common");

  return (
    <>
    <div
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--bg-rule)",
        padding: "14px 18px",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "6px 24px",
          fontSize: "0.75rem",
        }}
      >
        {tournament.organizer && (
          <div>
            <span style={{ color: "var(--bg-muted)" }}>{tt("organizer")}:</span>{" "}
            {tournament.organizer}
          </div>
        )}
        {tournament.chiefArbiter && (
          <div>
            <span style={{ color: "var(--bg-muted)" }}>{tt("chiefArbiterLabel")}:</span>{" "}
            {tournament.chiefArbiter}
          </div>
        )}
        {tournament.director && (
          <div>
            <span style={{ color: "var(--bg-muted)" }}>{tt("directorLabel")}:</span>{" "}
            {tournament.director}
          </div>
        )}
        {tournament.federation && (
          <div>
            <span style={{ color: "var(--bg-muted)" }}>{tt("federationLabel")}:</span>{" "}
            {tournament.federation}
          </div>
        )}
        {tournament.location && (
          <div>
            <span style={{ color: "var(--bg-muted)" }}>{tt("locationLabel")}:</span>{" "}
            {tournament.location}
          </div>
        )}
        {tournament.timeControl && (
          <div>
            <span style={{ color: "var(--bg-muted)" }}>{tt("timeControlLabel")}:</span>{" "}
            <TimeControlText tournament={tournament}>{tournament.timeControl} ({tTimeControl(tournament.timeControlType)})</TimeControlText>
          </div>
        )}
        <div>
          <span style={{ color: "var(--bg-muted)" }}>{tt("roundsInfoLabel")}:</span>{" "}
          {tournament.rounds}
        </div>
        <div>
          <span style={{ color: "var(--bg-muted)" }}>{tt("ratedFideLabel")}:</span>{" "}
          {tournament.ratedFide ? tc("yes") : tc("no")}
        </div>
      </div>
      {tournament.remarks && (
        (() => {
          const displayLines = tournament.remarks
            .split("\n")
            .filter((line) => line.trim().startsWith("#"))
            .map((line) => line.trim().slice(1).trim());
          return displayLines.length > 0 ? (
            <div
              style={{
                marginTop: 14,
                borderLeft: "3px solid var(--bg-info)",
                paddingLeft: 12,
                background: "var(--bg-bg2)",
                padding: "10px 12px",
                fontSize: "0.75rem",
              }}
            >
              {displayLines.map((line, i) => (
                <p key={i} style={{ margin: 0 }}>
                  {line}
                </p>
              ))}
            </div>
          ) : null;
        })()
      )}
    </div>
    <Accommodations text={tournament.accommodations} />
    </>
  );
}

async function CategorySelector({
  basePath,
  round,
  categories,
  activeCategoryId,
  stageId,
}: {
  basePath: string;
  round: number;
  categories: { id: string; name: string }[];
  activeCategoryId?: string;
  /**
   * The stage tab the visitor is on, carried through every chip (M4). Without it
   * a category click silently jumped back to the pipeline's default stage — the
   * chips would filter a table from a different stage than the one on screen.
   */
  stageId?: string;
}) {
  const ts = await getTranslations("standings");
  return (
    <nav
      aria-label={ts("standings")}
      className="print:hidden"
      data-testid="category-selector"
      style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}
    >
      <Link
        href={categoryChipHref({ path: basePath, round, stage: stageId })}
        aria-current={!activeCategoryId ? "page" : undefined}
        className={`bg-chip ${!activeCategoryId ? "on" : ""}`}
      >
        {ts("overall")}
      </Link>
      {categories.map((cat) => (
        <Link
          key={cat.id}
          href={categoryChipHref({
            path: basePath,
            round,
            category: cat.id,
            stage: stageId,
          })}
          aria-current={activeCategoryId === cat.id ? "page" : undefined}
          className={`bg-chip ${activeCategoryId === cat.id ? "on" : ""}`}
        >
          {cat.name}
        </Link>
      ))}
    </nav>
  );
}

/**
 * A bracket stage's table (knockout, team knockout, placement). There is no score
 * column at all — the RANK is the result — so this is deliberately a two-column
 * table rather than a score table with a column of zeroes. Mid-bracket the engine
 * reports shared ranks (elimination depth, or the place range a placement entrant
 * is still competing in) and they are shown as-is: "3." twice is the truth about two
 * semi-final losers.
 */
async function StageBracketStandingsTable({
  tournament,
  stageId,
}: {
  tournament: Tournament;
  stageId: string;
}) {
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const tStages = await getTranslations("stages");
  const stage = await db.stage.findUnique({ where: { id: stageId } });
  if (!stage) {
    return (
      <div className="bg-empty">
        <h3>{ts("noCompletedRounds")}</h3>
      </div>
    );
  }
  // Public: a team knockout match whose captain report the division holds
  // back has no winner yet (team leagues, Phase 6 item 7).
  const payload = await loadStageStandings(tournament, stage, { publicView: true });
  if (payload.variant !== "bracket" || payload.rows.length === 0) {
    return (
      <div className="bg-empty">
        <h3>{ts("noCompletedRounds")}</h3>
      </div>
    );
  }

  return (
    <div
      style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
      data-testid="stage-bracket-standings"
    >
      {!payload.decided && (
        <p className="bg-panel" style={{ fontSize: "0.75rem", margin: 0, padding: 8 }}>
          {tStages("tabs.bracketInProgress")}
        </p>
      )}
      <table className="bg-table">
        <thead>
          <tr>
            <th className="rank">{ts("rank")}</th>
            <th>{tc("name")}</th>
          </tr>
        </thead>
        <tbody>
          {payload.rows.map((row) => (
            <tr key={row.entrantId}>
              <td className="rank">{row.rank}</td>
              <td>{row.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The Endstand — one table over the whole pipeline
 * (src/lib/stages/final-ranking.ts). Each row names the stage the entrant left the
 * event in, because that is what its place actually means: "5. — Vorrunde" reads
 * "reached the qualifier's cut and no further", and without it a reader cannot tell
 * a beaten quarter-finalist from somebody who never made the bracket.
 *
 * Rendered only when `FinalRanking.status === "FINAL"` — the page gates the tab on
 * `finalRankingAvailable`, and this component refuses a partial ranking as a second
 * line of defence, because publishing a provisional table AS the final standings is
 * exactly the mistake that must never happen.
 */
async function FinalRankingTable({ tournament }: { tournament: Tournament }) {
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const tStages = await getTranslations("stages");
  // Public: held captain results decide no knockout match (Phase 6 item 7).
  const ranking = await loadFinalRanking(tournament, undefined, { publicView: true });

  if (ranking.status !== "FINAL" || ranking.entries.length === 0) {
    return (
      <div className="bg-empty">
        <h3>{tStages("tabs.finalRankingPending")}</h3>
      </div>
    );
  }

  const names = ranking.kind === "team"
    ? Object.fromEntries(
        (
          await db.team.findMany({
            where: { tournamentId: tournament.id },
            select: { id: true, name: true },
          })
        ).map((team) => [team.id, team.name]),
      )
    : Object.fromEntries(
        (
          await db.player.findMany({
            where: { tournamentId: tournament.id },
            select: { id: true, name: true },
          })
        ).map((player) => [player.id, player.name]),
      );

  return (
    <div
      style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
      data-testid="final-ranking-table"
    >
      <table className="bg-table">
        <thead>
          <tr>
            <th className="rank">{ts("rank")}</th>
            <th>{tc("name")}</th>
            <th>{tStages("tabs.exitStage")}</th>
          </tr>
        </thead>
        <tbody>
          {ranking.entries.map((entry) => (
            <tr
              key={entry.entrantId}
              data-testid="final-ranking-row"
              className={entry.withdrawn ? "row-withdrawn" : undefined}
            >
              <td className="rank">{entry.rank}</td>
              <td>{names[entry.entrantId] ?? entry.entrantId}</td>
              <td>{entry.exitStageName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function IndividualStandingsTable({
  tournamentId,
  basePath,
  round,
  flavor,
  tournamentSortingDisplay,
  categoryId,
  scope,
  bracketSystem,
  heading,
}: {
  tournamentId: string;
  basePath: string;
  round: number;
  flavor: FideFlavor;
  tournamentSortingDisplay: SortingDisplay;
  categoryId?: string;
  /**
   * Stage scope (`{ stageId, entrantIds }`) for a MULTI-STAGE pipeline. Undefined
   * for every classic tournament, which keeps the original two-argument call.
   */
  scope?: StandingsScope;
  /** A single-stage knockout's system: the rows ranked by the bracket (F-A8). */
  bracketSystem?: string;
  /**
   * A group table of a grouped stage: the group's name above the table, and
   * nothing at all when the category leaves the group without a row.
   */
  heading?: string;
}) {
  const standings = await loadScoreStandings(tournamentId, false, round, scope);
  const bracketRanks = bracketSystem ? await loadBracketRanks(tournamentId, bracketSystem, { upToRound: round }) : null;
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const tT = await getTranslations("tournament");
  const format = await getFormat();

  // Public standings honor the same ?category= filter as the dashboard,
  // reusing filterStandingsByCategory so both surfaces classify identically.
  // An unknown or foreign category id leaves the full table.
  const rows = await filterRowsByCategoryId(
    bracketRanks ? rankRowsByBracket(standings.rows, (row) => row.playerId, bracketRanks) : standings.rows,
    tournamentId,
    categoryId,
    tournamentSortingDisplay,
  );
  const showDwz = anyPlayerHasRatingPreview(rows);
  const table = (
    <div
      style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
      data-testid="standings-table"
    >
      <table className="bg-table">
        <thead>
          <tr>
            <th className="rank">{ts("rank")}</th>
            <th>{tc("name")}</th>
            <th className="right">{tT("ratingHeaderFide", { fideType: flavor })}</th>
            <th className="right">{tc("score")}</th>
            {showDwz && (
              <th className="right" title={ts(`${ratingPreviewLabelKey(flavor)}Tooltip`)}>
                {ts(ratingPreviewLabelKey(flavor))}
              </th>
            )}
            {standings.tiebreakColumns.map((col) => (
              <th key={col.type} className="right">
                <TiebreakLabel column={col} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr
              key={row.playerId}
              className={withdrawnRowClass(idx < 3 ? "lead" : "", row.withdrawn)}
            >
              <td className="num">
                <span className="rank">{row.rank}</span>
              </td>
              <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>
                <Link href={`${basePath}/players/${row.playerId}`} style={{ color: "inherit" }}>
                  {row.name}
                </Link>
                {row.withdrawn && (
                  <span
                    style={{
                      marginLeft: 8,
                      fontSize: "0.6875rem",
                      color: "var(--bg-muted)",
                    }}
                  >
                    ({ts("withdrawn")})
                  </span>
                )}
                <StageMark surface="public" tournamentId={tournamentId} entrantId={row.playerId} place={standings.rows.findIndex((r) => r.playerId === row.playerId) + 1} />
              </td>
              <td className="num right" style={{ color: "var(--bg-muted)" }}>
                {row.rating}
              </td>
              <td className="num right" style={{ fontWeight: 700 }}>
                {format.score(row.score)}
              </td>
              {showDwz && (
                <td className="num right">
                  <RatingPreviewCell
                    dwz={row.dwz}
                    elo={row.elo}
                    order={standings.ratingPreviewOrder}
                  />
                </td>
              )}
              {row.tiebreaks.map((tb, i) => (
                <td key={i} className="num right">
                  {format.tiebreak(tb.value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (heading === undefined) return table;
  if (rows.length === 0 && standings.rows.length > 0) return null;
  return <GroupBlock label={heading}>{table}</GroupBlock>;
}

/** The groups that play a knockout: the choice of group and the trees. */
async function WamTrees({ tournamentId, group }: { tournamentId: string; group?: string }) {
  const view = await loadWamGroupView(tournamentId, group);
  return (
    <>
      <WamGroupBar view={view} />
      <GroupTrees tournamentId={tournamentId} group={view.selected} />
    </>
  );
}

async function WamStandingsTable({
  tournamentId,
  basePath,
  flavor,
  group: groupParam,
  bar = true,
}: {
  tournamentId: string;
  basePath: string;
  flavor: FideFlavor;
  /** `?group=` */
  group?: string;
  /** The choice of group stands above already. */
  bar?: boolean;
}) {
  const result = await calculateWamStandings(tournamentId);
  const view = wamGroupView(result.groups.map((g) => ({ group: g.groupName })), groupParam);
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const tT = await getTranslations("tournament");
  const format = await getFormat();
  const previewKey = ratingPreviewLabelKey(flavor);
  const dwzPreviewLabel = ts(previewKey);
  const dwzPreviewTooltip = ts(`${previewKey}Tooltip`);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {bar && <WamGroupBar view={view} />}
      {inGroupOnShow(result.groups, view, (g) => g.groupName).map((group) => {
        const showDwz = anyPlayerHasRatingPreview(group.standings.rows);
        return (
          <div key={group.groupName}>
            <h3 className="bg-h3" style={{ marginBottom: 10 }}>
              {tc("group")} {group.groupName} (
              {ts("groupRoundsHeader", {
                completed: group.completedRounds,
                total: group.totalRounds,
              })}
              )
            </h3>
            <div
              style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
              data-testid="standings-table"
            >
              <table className="bg-table">
                <thead>
                  <tr>
                    <th className="rank">{ts("rank")}</th>
                    <th>{tc("name")}</th>
                    <th className="right">{tT("ratingHeaderFide", { fideType: flavor })}</th>
                    <th className="right">{tc("score")}</th>
                    {showDwz && (
                      <th className="right" title={dwzPreviewTooltip}>
                        {dwzPreviewLabel}
                      </th>
                    )}
                    {group.standings.tiebreakColumns.map((col) => (
                      <th key={col.type} className="right">
                        <TiebreakLabel column={col} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {group.standings.rows.map((row, idx) => (
                    <tr
                      key={row.playerId}
                      className={withdrawnRowClass(idx < 3 ? "lead" : "", row.withdrawn)}
                    >
                      <td className="num">
                        <span className="rank">{row.rank}</span>
                      </td>
                      <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>
                        <Link
                          href={`${basePath}/players/${row.playerId}`}
                          style={{ color: "inherit" }}
                        >
                          {row.name}
                        </Link>
                        {row.withdrawn && (
                          <span
                            style={{
                              marginLeft: 8,
                              fontSize: "0.6875rem",
                              color: "var(--bg-muted)",
                            }}
                          >
                            ({ts("withdrawn")})
                          </span>
                        )}
                        <StageMark surface="public" tournamentId={tournamentId} entrantId={row.playerId} place={idx + 1} />
                      </td>
                      <td className="num right" style={{ color: "var(--bg-muted)" }}>
                        {row.rating}
                      </td>
                      <td className="num right" style={{ fontWeight: 700 }}>
                        {format.score(row.score)}
                      </td>
                      {showDwz && (
                        <td className="num right">
                          <RatingPreviewCell
                            dwz={row.dwz}
                            elo={row.elo}
                            order={group.standings.ratingPreviewOrder}
                          />
                        </td>
                      )}
                      {row.tiebreaks.map((tb, i) => (
                        <td key={i} className="num right">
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

async function TeamStandingsTable({
  tournamentId,
  round,
  flavor,
  scope,
  bracketSystem,
  zoneSlots = null,
  withdrawnLast = false,
}: {
  tournamentId: string;
  round: number;
  flavor: FideFlavor;
  /** Team leagues (Phase 2b): the division ranks withdrawn teams last (a footnote says so). */
  withdrawnLast?: boolean;
  /** Team leagues: the division's promotion / relegation slots (null: no zones). */
  zoneSlots?: ZoneSlots | null;
  /**
   * Stage scope (`{ stageId, entrantIds }`) for a MULTI-STAGE pipeline. Undefined
   * for every classic tournament, which keeps the original two-argument call —
   * literally the same query path as before the pipeline existed.
   */
  scope?: StandingsScope;
  /** A single-stage team knockout: the rows ranked by the bracket (F-A8). */
  bracketSystem?: string;
}) {
  // Public (Phase 5 review M1): unreleased captain results held back.
  const scoreStandings = await loadScoreStandings(tournamentId, true, round, scope, { publicView: true });
  // A held captain result decides no bracket match here either (Phase 6 item 7).
  const bracketRanks = bracketSystem
    ? await loadBracketRanks(tournamentId, bracketSystem, { upToRound: round, publicView: true })
    : null;
  const teamStandings = bracketRanks
    ? { ...scoreStandings, rows: rankRowsByBracket(scoreStandings.rows, (row) => row.teamId, bracketRanks) }
    : scoreStandings;
  const ts = await getTranslations("standings");
  const tt = await getTranslations("team");
  const tT = await getTranslations("tournament");
  const tl = await getTranslations("league");
  const zones = zoneMarksByTeam(teamStandings.rows, zoneSlots);
  const zoneLabels: ZoneLabels = {
    promotion: tl("zones.promotion"),
    relegation: tl("zones.relegation"),
    undecided: tl("zones.undecided"),
    legendTitle: tl("zones.legend"),
    playoffPromotion: tl("zones.playoffPromotion"),
    playoffRelegation: tl("zones.playoffRelegation"),
  };
  // Team leagues (Phase 2b): the table's footnotes (deductions, withdrawn last).
  const tn = await getTranslations("league.notes");
  const format = await getFormat();
  const penalties = teamStandings.rows.some((r) => r.penalty) ? await loadTeamPenalties(tournamentId) : [];
  const notes = leagueTableNotes(teamStandings.rows, penalties, { withdrawnLast, upToRound: round, reports: scoreStandings.reportCounts });

  return (
    <>
    <div
      style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
      data-testid="standings-table"
    >
      <table className="bg-table">
        <thead>
          <tr>
            <th className="rank">{ts("rank")}</th>
            <th>{tt("team")}</th>
            <th className="right">{tT("avgRatingHeaderShortFide", { fideType: flavor })}</th>
            <th className="right">{ts("mp")}</th>
            <th className="right">{ts("gp")}</th>
            {teamStandings.tiebreakColumns.map((col) => (
              <th key={col.type} className="right">
                <TiebreakLabel column={col} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {teamStandings.rows.map((row, idx) => (
            <tr
              key={row.teamId}
              className={withdrawnRowClass(`${idx < 3 ? "lead" : ""} ${zoneRowClass(zones.get(row.teamId))}`.trim(), row.withdrawn)}
            >
              <td className="num">
                <span className="rank">{row.rank}</span>
                <ZoneMarker mark={zones.get(row.teamId)} labels={zoneLabels} />
              </td>
              <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                {row.name}
                {row.withdrawn && (
                  <span style={{ marginLeft: 8, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
                    ({ts("withdrawn")})
                  </span>
                )}
                <StageMark surface="public" tournamentId={tournamentId} entrantId={row.teamId} place={idx + 1} />
              </td>
              <td className="num right" style={{ color: "var(--bg-muted)" }}>
                {row.averageRating}
              </td>
              <td className="num right" style={{ fontWeight: 700 }}>
                {format.score(row.matchPoints)}
                <DeductionMark show={rowHasDeduction(row)} label={tn("markLabel")} />
              </td>
              <td className="num right">
                {format.score(row.gamePoints)}
              </td>
              {row.tiebreaks.map((tb, i) => (
                <td key={i} className="num right">
                  {format.tiebreak(tb.value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <ZoneLegend marks={zones} labels={zoneLabels} />
    <LeagueTableNotes notes={notes} title={tn("title")} text={(note: LeagueTableNote) => tn(note.key, note.params)} />
    </>
  );
}

/** One group of a grouped stage: its name above its table (open issues A12). */
function GroupBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <h3 className="bg-h3" style={{ marginBottom: 8 }}>
        {label}
      </h3>
      {children}
    </div>
  );
}

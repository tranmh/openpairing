import { PlayerName } from "@/components/pairing/player-card";
import { loadLeagueTableNotes } from "@/lib/league/penalties";
import { TranslatedDeductionMark, TranslatedLeagueTableNotes } from "@/components/league/translated-table-notes";
import type { Metadata } from "next";
import { loadScoreStandings } from "@/lib/standings/score-standings";
import { rankStandingsByBracket } from "@/lib/standings/bracket-ranks";
import {
  buildCrosstableMatrix,
  buildTeamCrosstableMatrix,
} from "@/lib/reports/crosstable";
import {
  loadCrosstableRounds,
  loadTeamCrosstableRounds,
} from "@/lib/reports/crosstable-rounds";
import { formatTeamCrosstableResult, teamCrosstableHasStruck } from "@/lib/reports/crosstable";
import { teamProgressHasStruck } from "@/lib/reports/progress";
import { StruckLegend, StruckText, TeamCrosstableResults } from "@/components/reports/struck-result";
import { isKnockoutTournament, isRoundRobinSystem, isSystem, isTeamTournament, isTeamSystem, isBracketSystem } from "@/lib/tournament-types";
import Link from "next/link";
import { db } from "@/lib/db";
import { loadGroupStandings } from "@/lib/reports/group-standings";
import { WamGroupBar } from "@/components/wam/group-bar";
import { GroupTrees } from "@/components/wam/group-trees";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import { loadWamGroupView, inGroupOnShow, wamGroupView } from "@/lib/wam/group-view";
import {
  loadProgressTable,
  loadTeamProgressTable,
} from "@/lib/reports/progress-data";
import {
  formatProgressCell,
  formatProgressPoints,
  formatTeamProgressCell,
} from "@/lib/reports/progress";
import { loadKnockoutProgressTable } from "@/lib/reports/knockout-progress-data";
import { formatKnockoutProgressCell, knockoutProgressColumnLabel } from "@/lib/reports/knockout-progress";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { fideFlavor, type FideFlavor } from "@/lib/public/fide-flavor";
import type { StandingsScope } from "@/lib/tiebreak/types";
import { StageTabs } from "@/components/tournament/stage-tabs";
// Server-safe: `stage-tabs.tsx` is a client module and its exports cannot be
// CALLED from a Server Component (only rendered).
import { buildStageTabs, stageTabHref, withQuery } from "@/lib/stages/stage-tabs-model";
import { loadCompletedRounds } from "@/lib/stages/completed-rounds";
import {
  loadPublicStagePipeline,
  resolvePublicStageScope,
  resolveSingleStageGroups,
  resolveStageView,
} from "@/lib/stages/public-surface";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams?: Promise<{ view?: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const view = (await searchParams)?.view;
  const t = await getTranslations("pageTitle");
  const tReports = await getTranslations("reports");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      // The ?view=progress toggle renders the Fortschrittstabelle — the tab
      // title must say so rather than "Kreuztabelle".
      page: view === "progress" ? tReports("progressTable") : t("crosstable"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PublicCrosstablePage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams?: Promise<{ stage?: string; view?: string; group?: string }>;
}) {
  const { slugOrId } = await params;
  const { stage: stageParam, view: viewParam, group: groupParam } = (await searchParams) ?? {};
  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const crosstablePath = `${basePath}/crosstable`;
  const tr = await getTranslations("reports");
  const ts = await getTranslations("standings");
  const tStages = await getTranslations("stages");
  // `?view=progress` swaps the N×N crosstable for the progress table
  // (Fortschrittstabelle) — same data scope, same stage tabs.
  const wantsProgress = viewParam === "progress";

  // Multi-stage pipeline (docs/plans/multi-stage-pipeline.md §Public/kiosk). Zero
  // extra markup for a classic tournament: `multiStage: false` after one query.
  const pipeline = await loadPublicStagePipeline(tournament.id);
  const stageView = resolveStageView(pipeline, stageParam, { allowFinal: false });
  const selectedStage = stageView.view === "stage" ? stageView.stage : null;
  const stageTabs = pipeline.multiStage
    ? buildStageTabs({
        stages: pipeline.stages,
        hrefFor: (key) =>
          stageTabHref({
            path: crosstablePath,
            stageKey: key,
            view: wantsProgress ? "progress" : undefined,
          }),
      })
    : [];
  const stageTabStrip =
    stageTabs.length > 0 ? (
      <StageTabs
        items={stageTabs}
        activeKey={selectedStage?.id ?? null}
        data-testid="stage-crosstable-tabs"
      />
    ) : null;

  const isTeam = selectedStage
    ? isTeamSystem(selectedStage.pairingSystem)
    : isTeamTournament(tournament.type);
  // A bracket stage has no crosstable: every entrant met at most one opponent per
  // round and the matrix would be a diagonal of blanks. The plan says hide it — the
  // bracket itself is the readable artefact, and the standings tab carries the ranks.
  const isBracketStage = selectedStage
    ? isBracketSystem(selectedStage.pairingSystem)
    : false;
  // Every system has a progress table: a bracket (a KO tournament or a
  // bracket stage of a pipeline) its own, bracket round by bracket round
  // (F-C3, src/lib/reports/knockout-progress.ts).
  const bracketProgress = selectedStage ? isBracketStage : isKnockoutTournament(tournament.type);
  const showProgress = wantsProgress;
  const stageKey = selectedStage?.id;
  const viewToggle = (
    <nav
      aria-label={tr("progressViewToggle")}
      className="print:hidden"
      data-testid="crosstable-view-toggle"
      style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}
    >
      <Link
        href={withQuery(crosstablePath, { stage: stageKey, group: groupParam })}
        aria-current={showProgress ? undefined : "page"}
        className={`bg-chip ${showProgress ? "" : "on"}`}
      >
        {tr("crosstable")}
      </Link>
      <Link
        href={withQuery(crosstablePath, { stage: stageKey, view: "progress", group: groupParam })}
        aria-current={showProgress ? "page" : undefined}
        className={`bg-chip ${showProgress ? "on" : ""}`}
      >
        {tr("progressTable")}
      </Link>
    </nav>
  );

  // A public table (team leagues, Phase 5 review M1): captain reports the
  // division does not release before approval are held back.
  const completedRounds = await loadCompletedRounds(tournament.id, selectedStage?.id, undefined, {
    type: selectedStage?.pairingSystem ?? tournament.type,
    publicView: true,
  });

  const ChromeBar = (
    <PublicTournamentChrome
      activeTab={isGroupKnockout(tournament) ? "bracket" : "crosstable"}
      basePath={basePath}
      tournament={tournament}
      currentRound={chrome.currentRound}

      roundsPlayed={chrome.roundsPlayed}
      event={chrome.event}
      editHref={chrome.editHref}
      playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
    />
  );

  // The groups of a WAM play a knockout each: their trees instead of tables.
  if (isGroupKnockout(tournament, selectedStage?.pairingSystem)) {
    const view = await loadWamGroupView(tournament.id, groupParam);
    return (
      <>
        {ChromeBar}
        <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
          {stageTabStrip}
          <WamGroupBar view={view} />
          <GroupTrees tournamentId={tournament.id} group={view.selected} />
        </div>
      </>
    );
  }

  // A round robin's table is there before its first round: everybody, with
  // empty fields (docs/plans/live-preview-group-knockout-slips-stats.md, 3).
  const system = selectedStage?.pairingSystem ?? tournament.type;
  const emptyTable = !showProgress && (isRoundRobinSystem(system) || isSystem(system, "WAM"));
  if ((completedRounds.length === 0 && !emptyTable) || (isBracketStage && !showProgress)) {
    return (
      <>
        {ChromeBar}
        <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
          <h2 className="bg-h2" style={{ marginBottom: 14 }}>
            {showProgress ? tr("progressTable") : tr("crosstable")}
          </h2>
          {stageTabStrip}
          {/* A bracket stage with played rounds: no crosstable, but its progress table (F-C3). */}
          {completedRounds.length > 0 ? viewToggle : null}
          <div className="bg-empty">
            <h3>
              {isBracketStage && !showProgress
                ? tStages("tabs.noCrosstableForBracket")
                : ts("noCompletedRounds")}
            </h3>
          </div>
        </div>
      </>
    );
  }

  const lastRound = completedRounds.at(-1)?.roundNumber ?? 0;

  // Same scoping rules as the standings page (`resolvePublicStageScope`): one
  // table per StageGroup of a grouped stage (open issues A12), a stage past
  // index 0 needs both the round filter and the roster filter, ungrouped stage 0
  // neither. A bracket stage needs no scope (its progress table is the bracket's).
  // A single-stage round robin can be grouped too (`resolveSingleStageGroups`).
  const resolvedScope =
    selectedStage && !isBracketStage
      ? await resolvePublicStageScope(selectedStage, isTeam ? "team" : "individual")
      : !pipeline.multiStage
        ? await resolveSingleStageGroups(tournament.id, tournament.type, isTeam ? "team" : "individual")
        : null;
  const stageScope: StandingsScope | undefined =
    resolvedScope?.variant === "single" ? resolvedScope.scope : undefined;
  // A WAM's groups are its players' labels, a table each like in the reports.
  const isWam = isSystem(selectedStage?.pairingSystem ?? tournament.type, "WAM");
  const wamStageId = isWam ? (selectedStage?.id ?? (await loadImplicitStageId(tournament.id))) : null;
  const wamScopes = isWam && (wamStageId || completedRounds.length === 0) ? await loadWamGroupScopes(tournament.id, wamStageId) : null;
  const wamView = wamScopes ? wamGroupView(wamScopes.map((g) => ({ group: g.label })), groupParam) : null;
  const groupScopes = wamScopes
    ? inGroupOnShow(wamScopes, wamView, (g) => g.label)
    : resolvedScope?.variant === "grouped"
      ? resolvedScope.groups.map(({ group, scope }) => ({ id: group.id, label: group.label, scope }))
      : [];

  return (
    <>
      {ChromeBar}
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        <style>{`@media print { @page { size: A4 landscape; } }`}</style>
        {stageTabStrip}
        {viewToggle}
        {wamView && <WamGroupBar view={wamView} />}
        {groupScopes.length > 0 ? (
          // A grouped stage: one table per group, in StageGroup.index order,
          // each headed (and named) by the group's label.
          <>
            <h2 className="bg-h2" style={{ marginBottom: 14 }}>
              {showProgress ? tr("progressTable") : tr("crosstable")}
            </h2>
            {groupScopes.map((g) => (
              <section
                key={g.id}
                data-testid="crosstable-group"
                style={{ marginBottom: 24 }}
              >
                {showProgress ? (
                  isTeam ? (
                    <TeamProgress tournamentId={tournament.id} round={lastRound} scope={g.scope} group={g.label} groupId={g.id} />
                  ) : (
                    <IndividualProgress tournamentId={tournament.id} round={lastRound} scope={g.scope} group={g.label} groupId={g.id} />
                  )
                ) : isTeam ? (
                  <TeamCrosstable
                    tournamentId={tournament.id}
                    system={selectedStage?.pairingSystem ?? tournament.type}
                    round={lastRound}
                    scope={g.scope}
                    stageId={selectedStage?.id}
                    group={g.label}
                    groupId={g.id}
                  />
                ) : (
                  <IndividualCrosstable
                    tournamentId={tournament.id}
                    system={selectedStage?.pairingSystem ?? tournament.type}
                    round={lastRound}
                    flavor={fideFlavor(tournament)}
                    scope={g.scope}
                    stageId={selectedStage?.id}
                    group={g.label}
                    groupId={g.id}
                  />
                )}
              </section>
            ))}
          </>
        ) : showProgress && bracketProgress ? (
          <KnockoutProgress
            tournamentId={tournament.id}
            system={selectedStage?.pairingSystem ?? tournament.type}
            round={lastRound}
            stageId={selectedStage?.id}
          />
        ) : showProgress ? (
          isTeam ? (
            <TeamProgress tournamentId={tournament.id} round={lastRound} scope={stageScope} />
          ) : (
            <IndividualProgress tournamentId={tournament.id} round={lastRound} scope={stageScope} />
          )
        ) : isTeam ? (
          <TeamCrosstable
            tournamentId={tournament.id}
            system={selectedStage?.pairingSystem ?? tournament.type}
            round={lastRound}
            scope={stageScope}
            stageId={selectedStage?.id}
          />
        ) : (
          <IndividualCrosstable
            tournamentId={tournament.id}
            system={selectedStage?.pairingSystem ?? tournament.type}
            round={lastRound}
            flavor={fideFlavor(tournament)}
            scope={stageScope}
            stageId={selectedStage?.id}
          />
        )}
      </div>
    </>
  );
}

/** The one stage of a single-stage tournament (none: rounds without a stage). */
async function loadImplicitStageId(tournamentId: string): Promise<string | null> {
  return (await db.stage.findFirst({ where: { tournamentId }, orderBy: { index: "asc" }, select: { id: true } }))?.id ?? null;
}

async function IndividualCrosstable({
  tournamentId,
  system,
  round,
  flavor,
  scope,
  stageId,
  group,
  groupId,
}: {
  tournamentId: string;
  /**
   * The selected stage's system, else the tournament's type: a single-stage
   * knockout ranks its rows by the bracket (F-B6). A bracket stage of a
   * pipeline prints no crosstable.
   */
  system: string;
  round: number;
  flavor: FideFlavor;
  /** Stage scope for a multi-stage pipeline; undefined for a classic tournament. */
  scope?: StandingsScope;
  /** Restricts the games folded into the matrix to one stage's rounds. */
  stageId?: string;
  /** A group of a grouped stage: its label heads the table. */
  group?: string;
  groupId?: string;
}) {
  const scoreStandings =
    group && scope && isSystem(system, "WAM")
      ? await loadGroupStandings(tournamentId, system, { label: group, scope }, round)
      : await loadScoreStandings(tournamentId, false, round, scope);
  const standings = await rankStandingsByBracket(scoreStandings, tournamentId, system, { stageId, upToRound: round });
  const roundPairings = await loadCrosstableRounds(tournamentId, { upToRound: round, stageId });

  const rows = buildCrosstableMatrix(standings.rows, roundPairings);
  const tr = await getTranslations("reports");
  const tCount = await getTranslations("count");
  const tc = await getTranslations("common");
  const ts = await getTranslations("standings");
  const tT = await getTranslations("tournament");
  const format = await getFormat();

  return (
    <>
      {group && groupId ? (
        <GroupHeading group={group} groupId={groupId}>
          {tCount("players", { count: rows.length })}
        </GroupHeading>
      ) : (
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {tr("crosstable")} <span className="count">{tCount("players", { count: rows.length })}</span>
        </h2>
      )}
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.75rem" }} {...labelledBy(groupId)}>
          <thead>
            <tr>
              <th className="rank">#</th>
              <th>{tc("name")}</th>
              <th className="right">{tT("ratingHeaderShortFide", { fideType: flavor })}</th>
              <th className="right">{ts("pts")}</th>
              {rows.length > 0 &&
                rows[0].cells.map((_, i) => (
                  <th key={i} className="center" style={{ width: 34 }}>
                    {i + 1}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.playerId}>
                <td className="num">{row.rank}</td>
                <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}><PlayerName id={row.playerId} name={row.name} /></td>
                <td className="num right" style={{ color: "var(--bg-muted)" }}>
                  {row.rating}
                </td>
                <td className="num right" style={{ fontWeight: 700 }}>
                  {format.score(row.score)}
                </td>
                {row.cells.map((cell, colIdx) => (
                  <td
                    key={colIdx}
                    className="num center"
                    style={
                      cell === null
                        ? { background: "var(--bg-bg2)", color: "var(--bg-muted)" }
                        : undefined
                    }
                  >
                    {cell === null ? "X" : cell.results.map((r) => r.score).join(" ")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

async function TeamCrosstable({
  tournamentId,
  system,
  round,
  scope,
  stageId,
  group,
  groupId,
}: {
  tournamentId: string;
  /** The system ranking the rows (see `IndividualCrosstable`). */
  system: string;
  round: number;
  /** Stage scope for a multi-stage pipeline; undefined for a classic tournament. */
  scope?: StandingsScope;
  /** Restricts the matches folded into the matrix to one stage's rounds. */
  stageId?: string;
  /** A group of a grouped stage: its label heads the table. */
  group?: string;
  groupId?: string;
}) {
  const scoreStandings = await loadScoreStandings(tournamentId, true, round, scope, { publicView: true });
  const teamStandings = await rankStandingsByBracket(scoreStandings, tournamentId, system, { stageId, upToRound: round });
  const teamRoundPairings = await loadTeamCrosstableRounds(tournamentId, {
    upToRound: round,
    stageId,
    type: system,
    holdBackUnreleased: (scoreStandings.reportCounts?.held ?? 0) > 0,
  });

  const teamRows = buildTeamCrosstableMatrix(teamStandings.rows, teamRoundPairings);
  // The league footnotes of the table (Phase 2b review finding 12).
  const notes = await loadLeagueTableNotes(tournamentId, teamStandings.rows, round, undefined, scoreStandings.reportCounts);
  const tr = await getTranslations("reports");
  const tCount = await getTranslations("count");
  const tt = await getTranslations("team");
  const ts = await getTranslations("standings");
  const format = await getFormat();

  return (
    <>
      {group && groupId ? (
        <GroupHeading group={group} groupId={groupId}>
          {tCount("teams", { count: teamRows.length })}
        </GroupHeading>
      ) : (
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {tr("crosstable")} <span className="count">{tCount("teams", { count: teamRows.length })}</span>
        </h2>
      )}
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.75rem" }} {...labelledBy(groupId)}>
          <thead>
            <tr>
              <th className="rank">#</th>
              <th>{tt("team")}</th>
              <th className="right">{ts("mp")}</th>
              {teamRows.length > 0 &&
                teamRows[0].cells.map((_, i) => (
                  <th key={i} className="center" style={{ width: 34 }}>
                    {i + 1}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {teamRows.map((row) => (
              <tr key={row.teamId}>
                <td className="num">{row.rank}</td>
                <td style={{ fontWeight: 500, whiteSpace: "nowrap" }}>
                  {row.name}
                  <TranslatedDeductionMark show={row.deducted} />
                </td>
                <td className="num right" style={{ fontWeight: 700 }}>
                  {format.score(row.matchPoints)}
                </td>
                {row.cells.map((cell, colIdx) => (
                  <td
                    key={colIdx}
                    className="num center"
                    style={
                      cell === null
                        ? { background: "var(--bg-bg2)", color: "var(--bg-muted)" }
                        : undefined
                    }
                  >
                    {cell === null
                      ? "X"
                      : <TeamCrosstableResults results={cell.results} format={(x) => formatTeamCrosstableResult(x, format.score)} label={tr("struckResult")} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <StruckLegend show={teamCrosstableHasStruck(teamRows)} text={tr("struckLegend")} />
      <TranslatedLeagueTableNotes notes={notes} />
    </>
  );
}

/** The heading id of a group's table (the table is named by it). */
function groupHeadingId(groupId: string): string {
  return `crosstable-group-${groupId}`;
}

/**
 * The heading of one group's table (a grouped stage): the group's label with
 * its count; the page prints the table's title once above the groups.
 * `break-after: avoid` keeps the heading with its table when printed.
 */
async function GroupHeading({
  group,
  groupId,
  children,
}: {
  group: string;
  groupId: string;
  children: React.ReactNode;
}) {
  // A WAM's groups are bare numbers; other stages name theirs in full.
  const tp = await getTranslations("player");
  return (
    <h3 className="bg-h3" id={groupHeadingId(groupId)} style={{ marginBottom: 8, breakAfter: "avoid" }}>
      {/^\d+$/.test(group) ? `${tp("group")} ${group}` : group} <span className="count">{children}</span>
    </h3>
  );
}

/** `aria-labelledby` of a group's table; nothing for an ungrouped table. */
function labelledBy(groupId: string | undefined) {
  return groupId ? { "aria-labelledby": groupHeadingId(groupId) } : {};
}

/** Two-line progress cell: result code on top, running score underneath. */
function ProgressCellView({
  text,
  running,
  struck,
  struckLabel = "",
}: {
  text: string;
  running: string;
  struck?: boolean;
  struckLabel?: string;
}) {
  return (
    <>
      <span style={{ display: "block" }}>
        <StruckText text={text || " "} struck={struck} label={struckLabel} />
      </span>
      <span style={{ display: "block", fontSize: "0.625rem", color: "var(--bg-muted)" }}>{running}</span>
    </>
  );
}

async function IndividualProgress({
  tournamentId,
  round,
  scope,
  group,
  groupId,
}: {
  tournamentId: string;
  round: number;
  /** Stage scope for a multi-stage pipeline; undefined for a classic tournament. */
  scope?: StandingsScope;
  /** A group of a grouped stage: its label heads the table. */
  group?: string;
  groupId?: string;
}) {
  const table = await loadProgressTable(tournamentId, { upToRound: round, scope });
  const tr = await getTranslations("reports");
  const tCount = await getTranslations("count");
  const tc = await getTranslations("common");
  const colors = { white: tr("progressColorWhite"), black: tr("progressColorBlack") };

  return (
    <>
      {group && groupId ? (
        <GroupHeading group={group} groupId={groupId}>
          {tCount("players", { count: table.rows.length })}
        </GroupHeading>
      ) : (
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {tr("progressTable")}{" "}
          <span className="count">
            {tCount("players", { count: table.rows.length })}
          </span>
        </h2>
      )}
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.75rem" }} data-testid="progress-table" {...labelledBy(groupId)}>
          <thead>
            <tr>
              <th scope="col" className="rank">{tr("progressColRank")}</th>
              <th scope="col">{tr("progressColName")}</th>
              {table.roundNumbers.map((n) => (
                <th key={n} scope="col" className="center" style={{ minWidth: 44 }}>
                  {tr("progressColRound", { round: n })}
                </th>
              ))}
              <th scope="col" className="right">{tr("progressColPoints")}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.playerId}>
                <td className="num">{row.position}</td>
                <th
                  scope="row"
                  style={{
                    fontWeight: 500,
                    whiteSpace: "nowrap",
                    textAlign: "start",
                    ...(row.withdrawn ? { color: "var(--bg-muted)" } : {}),
                  }}
                >
                  {row.name}
                </th>
                {row.cells.map((cell) => (
                  <td key={cell.roundNumber} className="num center" style={{ whiteSpace: "nowrap" }}>
                    <ProgressCellView
                      text={formatProgressCell(cell, colors)}
                      running={formatProgressPoints(cell.cumulative)}
                    />
                  </td>
                ))}
                <td className="num right" style={{ fontWeight: 700 }}>
                  {formatProgressPoints(row.score)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ marginTop: 8, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
        {tr("progressLegend", colors)}
      </p>
    </>
  );
}

async function TeamProgress({
  tournamentId,
  round,
  scope,
  group,
  groupId,
}: {
  tournamentId: string;
  round: number;
  /** Stage scope for a multi-stage pipeline; undefined for a classic tournament. */
  scope?: StandingsScope;
  /** A group of a grouped stage: its label heads the table. */
  group?: string;
  groupId?: string;
}) {
  const table = await loadTeamProgressTable(tournamentId, { upToRound: round, scope, publicView: true });
  const tr = await getTranslations("reports");
  const tCount = await getTranslations("count");
  const tt = await getTranslations("team");

  return (
    <>
      {group && groupId ? (
        <GroupHeading group={group} groupId={groupId}>
          {tCount("teams", { count: table.rows.length })}
        </GroupHeading>
      ) : (
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {tr("progressTable")}{" "}
          <span className="count">
            {tCount("teams", { count: table.rows.length })}
          </span>
        </h2>
      )}
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.75rem" }} data-testid="progress-table" {...labelledBy(groupId)}>
          <thead>
            <tr>
              <th scope="col" className="rank">{tr("progressColRank")}</th>
              <th scope="col">{tr("progressColTeam")}</th>
              {table.roundNumbers.map((n) => (
                <th key={n} scope="col" className="center" style={{ minWidth: 44 }}>
                  {tr("progressColRound", { round: n })}
                </th>
              ))}
              <th scope="col" className="right">{tr("progressColMatchPoints")}</th>
              <th scope="col" className="right">{tr("progressColGamePoints")}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.teamId}>
                <td className="num">{row.position}</td>
                <th
                  scope="row"
                  style={{
                    fontWeight: 500,
                    whiteSpace: "nowrap",
                    textAlign: "start",
                    ...(row.withdrawn ? { color: "var(--bg-muted)" } : {}),
                  }}
                >
                  {row.name}
                  <TranslatedDeductionMark show={row.deducted} />
                </th>
                {row.cells.map((cell) => (
                  <td key={cell.roundNumber} className="num center" style={{ whiteSpace: "nowrap" }}>
                    <ProgressCellView
                      text={formatTeamProgressCell(cell)}
                      running={formatProgressPoints(cell.cumulativeMatchPoints)}
                      struck={cell.struck}
                      struckLabel={tr("struckResult")}
                    />
                  </td>
                ))}
                <td className="num right" style={{ fontWeight: 700 }}>
                  {formatProgressPoints(row.matchPoints)}
                </td>
                <td className="num right" style={{ color: "var(--bg-muted)" }}>
                  {formatProgressPoints(row.gamePoints)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ marginTop: 8, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
        {tr("progressTeamLegend")}
      </p>
      <StruckLegend show={teamProgressHasStruck(table)} text={tr("struckLegend")} />
      <TranslatedLeagueTableNotes notes={table.notes} />
    </>
  );
}

/** A bracket's progress table (F-C3): bracket round by bracket round, rows by the bracket ranking. */
async function KnockoutProgress({
  tournamentId,
  system,
  round,
  stageId,
}: {
  tournamentId: string;
  /** The bracket stage's system, else the tournament's type. */
  system: string;
  round: number;
  /** The bracket stage of a pipeline; undefined for a classic knockout. */
  stageId?: string;
}) {
  // Public: a held captain result is open here (team leagues, Phase 6 item 7).
  const table = await loadKnockoutProgressTable(tournamentId, system, {
    stageId,
    upToRound: round,
    ...(isTeamSystem(system) ? { publicView: true } : {}),
  });
  const tr = await getTranslations("reports");
  const tCount = await getTranslations("count");
  const tk = await getTranslations("knockout");
  const tc = await getTranslations("common");
  const tt = await getTranslations("team");
  const labels = {
    white: tr("progressColorWhite"),
    black: tr("progressColorBlack"),
    tiebreak: (own: string, opponent: string) => tr("progressKoTiebreak", { own, opponent }),
  };
  const outcome = { won: tr("progressKoWon"), lost: tr("progressKoLost"), open: tr("progressKoOpen") };

  return (
    <>
      <h2 className="bg-h2" style={{ marginBottom: 14 }}>
        {tr("progressTable")}{" "}
        <span className="count">
          {tCount(table.team ? "teams" : "players", { count: table.rows.length })}
        </span>
      </h2>
      <div style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
        <table className="bg-table" style={{ fontSize: "0.75rem" }} data-testid="knockout-progress-table">
          <thead>
            <tr>
              <th scope="col" className="rank">#</th>
              <th scope="col">{table.team ? tr("progressColTeam") : tr("progressColName")}</th>
              {table.columns.map((column) => (
                <th key={column.roundNumber} scope="col" className="center" style={{ minWidth: 56 }}>
                  {knockoutProgressColumnLabel(column, table, { knockout: tk, reports: tr })}
                </th>
              ))}
              <th scope="col" className="right">{tr("progressColPlace")}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.entrantId}>
                <td className="num">{row.position}</td>
                <th
                  scope="row"
                  style={{
                    fontWeight: 500,
                    whiteSpace: "nowrap",
                    textAlign: "start",
                    ...(row.withdrawn ? { color: "var(--bg-muted)" } : {}),
                  }}
                >
                  {row.name}
                </th>
                {row.cells.map((cell) => (
                  <td key={cell.roundNumber} className="num center" style={{ whiteSpace: "nowrap" }}>
                    <ProgressCellView
                      text={formatKnockoutProgressCell(cell, labels)}
                      running={cell.outcome ? outcome[cell.outcome] : ""}
                    />
                  </td>
                ))}
                <td className="num right" style={{ fontWeight: 700 }}>
                  {row.rank}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ marginTop: 8, fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
        {table.team ? tr("progressKoTeamLegend") : tr("progressKoLegend", { white: labels.white, black: labels.black })}
      </p>
    </>
  );
}

import { TimeControlText } from "@/components/match-format/time-control-text";
import { playedRoundWhere } from "@/lib/tournament-settings/set-status";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { encounterConfigOf } from "@/lib/encounter/config";
import { Button } from "@/components/ui/button";
import { InviteLinkPanel } from "@/components/tournament/invite-link-panel";
import { DuplicateButton } from "@/components/tournament/duplicate-button";
import { ConvertTypeButton } from "@/components/tournament/convert-type-button";
import { SplitDialog } from "@/components/tournament/split-dialog";
import { RestoreBackupDialog } from "@/components/tournament/restore-backup-dialog";
import { SwtOverwriteDialog } from "@/components/tournament/swt-overwrite-dialog";
import { overwriteSupportsType } from "@/lib/ingest/overwrite-plan";
import { WamGroupDialog } from "@/components/tournament/wam-group-dialog";
import { FormatExportButton } from "@/components/tournament/format-export-button";
import { DwzExportButton } from "@/components/tournament/dwz-export-button";
import { TrfExportButton } from "@/components/tournament/trf-export-button";
import { SwtExportButton } from "@/components/tournament/swt-export-button";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { tournamentPoint } from "@/lib/geo/postal-codes";
import { SectionHelp } from "@/components/ui/section-help";
import { TournamentStatusControl } from "@/components/tournament/tournament-status-control";
import { NotifyCompletedButton } from "@/components/tournament/notify-completed-button";
import { RoundChips } from "@/components/board-grid";
import type { StatusKind } from "@/components/board-grid";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { isTeamTournament, isKnockoutTournament, isSystem, isTournamentType } from "@/lib/tournament-types";
import { implicitStageTypeMismatch } from "@/lib/stages/type-mismatch";
import { isOverdueTournament } from "@/lib/public/live-status";
import { getTournamentAccess } from "@/lib/tournament-access";
import { trfExportableStages } from "@/lib/export/trf-export";
import { swtExportableStages } from "@/lib/export/swt-export-rows";
import { loadWamGroupSizes } from "@/lib/wam/group-sizes";
import { loadWamCutGroups } from "@/lib/wam/cut-groups";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export default async function TournamentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ duplicate?: string; convert?: string }>;
}) {
  const { id } = await params;
  await requireTournamentPage(id);
  // `?duplicate=test|copy`: a block's workaround link opens the duplicate
  // dialog with that choice (docs/plans/arbiter-flexibility.md, Phase 6).
  // `?convert=repair`: STAGE_TYPE_MISMATCH's workaround opens the convert
  // dialog on the repair (final review).
  const { duplicate, convert } = (await searchParams) ?? {};
  const duplicateMode = duplicate === "test" || duplicate === "copy" ? duplicate : null;

  const tournament = await db.tournament.findUnique({
    where: { id },
    include: {
      _count: { select: { players: true, teams: true, categoryConfigs: true } },
      players: { select: { group: true }, where: { group: { not: null } }, take: 1 },
      // Only non-PENDING rounds count as "running". PENDING placeholders from
      // import/restore must NOT make the ConvertType button hide itself, and
      // the completedRounds count below filters further to COMPLETED.
      roundsList: {
        where: { status: { not: "PENDING" } },
        orderBy: { roundNumber: "asc" },
      },
      roundSchedules: {
        orderBy: { roundNumber: "asc" },
        select: { roundNumber: true, dateTime: true },
      },
      createdBy: { select: { name: true } },
    },
  });

  if (!tournament) notFound();

  // Layout already guarantees access is non-null; readOnly hides every
  // mutating affordance for foreign arbiters (APIs 403 as backstop).
  const access = await getTournamentAccess(id);
  const readOnly = access?.readOnly ?? true;

  const t = await getTranslations("tournament");
  const tc = await getTranslations("common");
  const tCount = await getTranslations("count");
  const tTimeControl = await getTranslations("timeControlType");
  const tPlayer = await getTranslations("player");
  const tTeam = await getTranslations("team");
  const th = await getTranslations("arbiterHelp");
  const tBlocks = await getTranslations("blocks");
  const format = await getFormat();

  const completedRounds = tournament.roundsList.filter(
    (r) => r.status === "COMPLETED"
  ).length;
  // "Mark finished" needs a played round: a COMPLETED one, or an entered
  // result in a round under way — the server's rule (`playedRoundWhere`).
  const hasPlayedRound =
    completedRounds > 0 ||
    (tournament.roundsList.length > 0 && (await db.round.count({ where: playedRoundWhere(id) })) > 0);

  const currentRound = Math.min(completedRounds + 1, tournament.rounds);
  const isTeam = isTeamTournament(tournament.type);

  const now = new Date();
  const nextScheduled = tournament.roundSchedules.find(
    (s) => s.dateTime > now
  );

  const status = tournament.status as StatusKind;

  // TRF16 can only carry ONE stage per file (docs/plans/multi-stage-pipeline.md
  // §Exports), so a pipeline offers one download per exportable stage instead of
  // a single button that would 400. One `stage.findMany`; a classic tournament
  // (exactly one stage after the Phase-1 backfill) keeps its single button and its
  // original type condition.
  const stages = await db.stage.findMany({
    where: { tournamentId: id },
    orderBy: { index: "asc" },
    select: { id: true, name: true, pairingSystem: true, isPlayoff: true, config: true },
  });
  // A round of encounters has no TRF / SWT layout (the routes refuse it too).
  const encounters = encounterConfigOf(tournament) !== null;
  const hasExport = (stage: { pairingSystem: string }) => !(encounters && isSystem(stage.pairingSystem, "SWISS"));
  const trfStages = trfExportableStages(stages);
  // .SWT carries team stages too (SWISS_TEAM / RR_TEAM), not just individual ones.
  const swtStages = swtExportableStages(stages).filter(hasExport);

  // A started tournament whose type disagrees with the system its single
  // implicit stage pairs by (the "Saturday state", final review): the
  // convert dialog plans from the stage's system and offers the repair.
  const pairedAs =
    tournament.roundsList.length > 0 ? implicitStageTypeMismatch(stages, tournament.type) : null;
  const planType = pairedAs && isTournamentType(pairedAs) ? pairedAs : tournament.type;

  // The convert dialog after rounds were played (docs/plans/arbiter-flexibility.md,
  // Phase 3) plans with the active field (teams for the team family) and, for a
  // WAM, the group sizes — the same inputs the server plans with.
  const activeEntrants = isTeamTournament(planType)
    ? await db.team.count({ where: { tournamentId: id, active: true } })
    : await db.player.count({ where: { tournamentId: id, active: true } });
  const wamGroupSizes = isSystem(planType, "WAM") ? await loadWamGroupSizes(db, id) : [];
  const wamCutGroups = isSystem(planType, "WAM") ? await loadWamCutGroups(db, id) : undefined;

  return (
    <div>
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={status}
        publicSlug={tournament.publicSlug}
        currentRound={currentRound}
        totalRounds={tournament.rounds}
        playerCount={tournament._count.players}
        teamCount={isTeam ? tournament._count.teams : undefined}
        timeControlType={tournament.timeControlType}
        federation={tournament.federation}
        registrationOpen={tournament.registrationOpen}
        checkInEnabled={tournament.checkInEnabled}
      />

      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <SectionHelp text={th("overview.section")} />
        {!readOnly && tournament.status !== "COMPLETED" && tournamentPoint(tournament) === null && (
          <p className="bg-panel" data-testid="place-missing" style={{ margin: "0 0 16px", padding: "10px 14px", fontSize: "0.8125rem" }}>
            {t("placeMissing")} <Link href={`/tournaments/${tournament.id}/edit`} style={{ textDecoration: "underline" }}>{tc("edit")}</Link>
          </p>
        )}
        {/* Empty/setup get-started — design's ArbSetupEmpty. Shown when the
            tournament is in SETUP and has no players yet (or teams for team
            types). Players land here straight after creation. */}
        {!readOnly &&
          tournament.status === "SETUP" &&
          (isTeam
            ? tournament._count.teams === 0
            : tournament._count.players === 0) && (
            <div style={{ display: "flex", justifyContent: "center", padding: "32px 0 40px" }}>
              <div className="bg-form-card" style={{ maxWidth: 560, textAlign: "center" }}>
                <h3 style={{ fontSize: "1.375rem", marginTop: 0 }}>{t("getStartedTitle")}</h3>
                <p style={{ color: "var(--bg-muted)", lineHeight: 1.6 }}>
                  {t("getStartedBody")}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(2, 1fr)",
                    gap: 10,
                    marginTop: 20,
                  }}
                >
                  <Link
                    href={`/tournaments/${tournament.id}/players`}
                    className="bg-btn acc"
                    title={th("overview.addPlayersManually")}
                  >
                    + {t("addPlayersManually")}
                  </Link>
                  <Link
                    href={`/tournaments/${tournament.id}/players`}
                    className="bg-btn"
                    title={th("overview.importTrf")}
                  >
                    {t("importTrfFile")}
                  </Link>
                  <Link
                    href={`/tournaments/${tournament.id}/edit`}
                    className="bg-btn ghost"
                    title={th("overview.openSelfRegistration")}
                  >
                    {t("openSelfRegistration")}
                  </Link>
                </div>
                <hr style={{ margin: "24px 0", border: 0, borderTop: "1px solid var(--bg-rule)" }} />
                <div style={{ fontFamily: "var(--bg-mono)", fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
                  {t("getStartedHint")}
                </div>
              </div>
            </div>
          )}

        {/* Action toolbar. Read-only visitors keep the data exports (TRF/SWT/
            DWZ are read artifacts); everything that mutates — and the backup
            export, which contains secrets — is hidden. */}
        <div className="bg-toolbar" style={{ marginBottom: 22 }}>
          <span style={{ flex: 1 }} />
          {!readOnly && (
            <>
              <ConvertTypeButton
                tournamentId={tournament.id}
                currentType={tournament.type}
                rounds={tournament.roundsList.map((r) => ({
                  roundNumber: r.roundNumber,
                  status: r.status,
                  wamPhase: r.wamPhase,
                }))}
                activeEntrants={activeEntrants}
                fideMode={tournament.fideMode}
                currentRounds={tournament.rounds}
                wamGroupSizes={wamGroupSizes}
                wamCutGroups={wamCutGroups}
                multiStage={stages.length > 1}
                title={th("overview.convertType")}
                pairedAs={pairedAs}
                openRepair={convert === "repair" && pairedAs !== null}
              />
              <DuplicateButton
                tournamentId={tournament.id}
                hasRounds={tournament.roundsList.length > 0}
                initialMode={duplicateMode}
              />
              {tournament.status === "SETUP" && (
                <SplitDialog
                  tournamentId={tournament.id}
                  hasCategories={tournament._count.categoryConfigs > 0}
                  hasGroups={tournament.players.length > 0}
                />
              )}
              {isSystem(tournament.type, "WAM") && (
                <WamGroupDialog
                  tournamentId={tournament.id}
                  playerCount={tournament._count.players}
                  started={tournament.status !== "SETUP"}
                />
              )}
            </>
          )}
          {stages.length <= 1 &&
            !(encounters && isSystem(tournament.type, "SWISS")) &&
            isSystem(tournament.type, "SWISS", "ROUND_ROBIN") && (
              <TrfExportButton
                href={`/api/tournaments/${tournament.id}/export/trf`}
                label={t("exportTrf")}
                title={th("overview.exportTrf")}
                editPlayersHref={readOnly ? undefined : `/tournaments/${tournament.id}/players`}
              />
            )}
          {trfStages.filter(hasExport).map((stage) => (
            <TrfExportButton
              key={stage.id}
              href={`/api/tournaments/${tournament.id}/export/trf?stageId=${stage.id}`}
              label={`${t("exportTrf")} · ${stage.name}`}
              title={th("overview.exportTrf")}
              editPlayersHref={readOnly ? undefined : `/tournaments/${tournament.id}/players`}
            />
          ))}
          {/* SwissChess .SWT (experimental; docs/plans/swt-team-and-export.md):
              individual and team Swiss / round robin, a WAM as a zip of one
              file per group; knockout types have no .SWT layout, so no button. */}
          {stages.length <= 1 &&
            !(encounters && isSystem(tournament.type, "SWISS")) &&
            isSystem(tournament.type, "SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM", "WAM") && (
              <SwtExportButton
                tournamentId={tournament.id}
                label={t("exportSwt")}
                title={th("overview.exportSwt")}
              />
            )}
          {/* A pipeline: one button per Swiss / round-robin / WAM stage (individual
              or team), with the stageId the route requires there. */}
          {swtStages.map((stage) => (
            <SwtExportButton
              key={stage.id}
              tournamentId={tournament.id}
              stageId={stage.id}
              label={`${t("exportSwt")} · ${stage.name}`}
              title={th("overview.exportSwt")}
            />
          ))}
          {tournament.isTestCopy ? (
            // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is never
            // exported for rating; the API answers TEST_COPY_RATING_EXPORT.
            <span title={tBlocks("reason.TEST_COPY_RATING_EXPORT")}>
              <Button variant="outline" disabled aria-describedby="export-dwz-test-copy">
                {t("exportDwz")}
              </Button>
              <span id="export-dwz-test-copy" className="sr-only">
                {tBlocks("reason.TEST_COPY_RATING_EXPORT")}
              </span>
            </span>
          ) : (
            // Asks the route first: missing DSB data is explained in place (FINDING-36).
            <DwzExportButton
              tournamentId={tournament.id}
              title={th("overview.exportDwz")}
              editPlayersHref={readOnly ? undefined : `/tournaments/${tournament.id}/players`}
              editSetupHref={readOnly ? undefined : `/tournaments/${tournament.id}/edit`}
            />
          )}
          {/* Several formats: one rating file per format, once the games are played. */}
          {!tournament.isTestCopy &&
            tournament.status === "COMPLETED" &&
            Boolean(tournament.matchSections ?? tournament.koRoundSections ?? tournament.encounterSections ?? tournament.roundPhases) && (
              <FormatExportButton tournamentId={tournament.id} editPlayersHref={readOnly ? undefined : `/tournaments/${tournament.id}/players`} />
            )}
          {!readOnly && (
            <>
              <a href={`/api/tournaments/${tournament.id}/export/backup`} title={th("overview.exportBackup")}>
                <Button variant="outline">{t("exportBackup")}</Button>
              </a>
              <RestoreBackupDialog tournamentId={tournament.id} />
              {/* Update from the SwissChess file (Swiss / round robin, individual and team; config permission). */}
              {access?.canAccessConfig && overwriteSupportsType(tournament.type) && (
                <SwtOverwriteDialog
                  tournamentId={tournament.id}
                  lastSyncedAt={
                    tournament.externalSource === "MANUAL_UPLOAD" ? (tournament.lastSyncedAt?.toISOString() ?? null) : null
                  }
                />
              )}
              <Link href={`/tournaments/${tournament.id}/edit`} title={th("overview.editSetup")}>
                <Button variant="outline">{t("editSetup")}</Button>
              </Link>
            </>
          )}
        </div>

        {!readOnly && isOverdueTournament(tournament, new Date()) && (
          <div
            role="status"
            data-testid="overdue-hint"
            style={{
              marginBottom: 22,
              padding: "12px 16px",
              borderLeft: "4px solid var(--bg-warn)",
              background: "var(--bg-surface)",
              fontSize: "0.875rem",
            }}
          >
            {t("overdueHint", { date: format.day(tournament.dateTo) })}
          </div>
        )}

        {!readOnly && (
          <div style={{ marginBottom: 22 }}>
            <InviteLinkPanel
              tournamentId={tournament.id}
              publicSlug={tournament.publicSlug}
              isInviteOnly={tournament.isInviteOnly}
              registrationToken={tournament.registrationToken}
              registrationOpen={tournament.registrationOpen}
            />
          </div>
        )}

        {/* Round progress strip — Swiss/RR/Team have explicit rounds; KO uses stage chips
            but the underlying primitive is the same. */}
        {tournament.rounds > 0 && (
          <>
            <h2 className="bg-h2" style={{ marginBottom: 12 }}>
              {tc("rounds")}
            </h2>
            <div style={{ marginBottom: 22 }}>
              <RoundChips
                total={tournament.rounds}
                played={completedRounds}
                current={
                  completedRounds < tournament.rounds
                    ? completedRounds + 1
                    : undefined
                }
                hrefFor={(r) =>
                  `/tournaments/${tournament.id}/pairings?round=${r}`
                }
              />
            </div>
          </>
        )}

        {/* Quick-stat panels */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: 12,
            marginBottom: 28,
          }}
        >
          <div className="bg-panel">
            <div className="bg-panel-pad">
              <div
                style={{
                  fontSize: "0.625rem",
                  color: "var(--bg-muted)",
                  letterSpacing: ".14em",
                  textTransform: "uppercase",
                  marginBottom: 6,
                }}
              >
                {isTeam ? tTeam("teams") : tPlayer("players")}
              </div>
              <div style={{ fontSize: "1.625rem", fontWeight: 600 }}>
                {isTeam ? tournament._count.teams : tournament._count.players}
              </div>
            </div>
          </div>
          <div className={`bg-panel${tournament.status === "IN_PROGRESS" ? " live" : tournament.status === "COMPLETED" ? " done" : " warn"}`}>
            <div className="bg-panel-pad">
              <div
                style={{
                  fontSize: "0.625rem",
                  color: "var(--bg-muted)",
                  letterSpacing: ".14em",
                  textTransform: "uppercase",
                  marginBottom: 6,
                }}
              >
                {tc("rounds")}
              </div>
              <div style={{ fontSize: "1.625rem", fontWeight: 600 }}>
                {/* A bracket's tiebreaks and its match for third place are rounds of their own. */}
                {Math.min(completedRounds, tournament.rounds)} / {tournament.rounds}
              </div>
              {!readOnly && (
                <div style={{ marginTop: 10 }}>
                  <TournamentStatusControl
                    tournamentId={tournament.id}
                    status={tournament.status}
                    isKnockout={isKnockoutTournament(tournament.type)}
                    hasPlayedRound={hasPlayedRound}
                  />
                </div>
              )}
              {/* The players' report mail at once (C1); a test copy never mails. */}
              {!readOnly && !tournament.isTestCopy && (
                <div style={{ marginTop: 10 }}>
                  <NotifyCompletedButton
                    tournamentId={tournament.id}
                    status={tournament.status}
                    published={tournament.visibility === "PUBLISHED"}
                  />
                </div>
              )}
              {nextScheduled && (
                <div
                  style={{
                    marginTop: 6,
                    fontSize: "0.6875rem",
                    color: "var(--bg-muted)",
                  }}
                >
                  R{nextScheduled.roundNumber}:{" "}
                  {format.dateTime(nextScheduled.dateTime)}
                </div>
              )}
            </div>
          </div>
          <div className="bg-panel">
            <div className="bg-panel-pad">
              <div
                style={{
                  fontSize: "0.625rem",
                  color: "var(--bg-muted)",
                  letterSpacing: ".14em",
                  textTransform: "uppercase",
                  marginBottom: 6,
                }}
              >
                {t("timeControl")}
              </div>
              <div style={{ fontSize: "1.125rem", fontWeight: 600 }}>
                <TimeControlText tournament={tournament}>{tTimeControl(tournament.timeControlType)}</TimeControlText>
              </div>
              {tournament.timeControl && !tournament.matchSections && !tournament.encounterSections && !tournament.roundPhases && (
                <div
                  style={{
                    marginTop: 2,
                    fontSize: "0.75rem",
                    color: "var(--bg-muted)",
                  }}
                >
                  {tournament.timeControl}
                </div>
              )}
            </div>
          </div>
          <div className="bg-panel">
            <div className="bg-panel-pad">
              <div
                style={{
                  fontSize: "0.625rem",
                  color: "var(--bg-muted)",
                  letterSpacing: ".14em",
                  textTransform: "uppercase",
                  marginBottom: 6,
                }}
              >
                {t("location")}
              </div>
              <div style={{ fontSize: "1rem", fontWeight: 600 }}>
                {tournament.location || "—"}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation cards — quick links into each section. Restyled as
            board-grid panels rather than shadcn Cards. */}
        <h3 className="bg-h3" style={{ marginBottom: 12 }}>
          {tc("actions")}
        </h3>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 10,
            marginBottom: 28,
          }}
        >
          <NavTile
            href={`/tournaments/${tournament.id}/players`}
            kicker={tPlayer("players")}
            description={t("manageParticipants")}
          />
          {isTeam && (
            <NavTile
              href={`/tournaments/${tournament.id}/teams`}
              kicker={tTeam("teams")}
              description={tCount("teams", { count: tournament._count.teams })}
            />
          )}
          <NavTile
            href={`/tournaments/${tournament.id}/pairings`}
            kicker={(await getTranslations("pairing"))("pairings")}
            description={t("generatePairings")}
          />
          <NavTile
            href={`/tournaments/${tournament.id}/pairings`}
            kicker={tc("result")}
            description={t("enterResults")}
          />
          {!isKnockoutTournament(tournament.type) && (
            <NavTile
              href={`/tournaments/${tournament.id}/standings`}
              kicker={(await getTranslations("standings"))("standings")}
              description={t("viewRankings")}
            />
          )}
          <NavTile
            href={`/tournaments/${tournament.id}/reports`}
            kicker={(await getTranslations("reports"))("reports")}
            description={t("printExport")}
          />
          {tournament.registrationOpen && !readOnly && (
            <NavTile
              href={`/tournaments/${tournament.id}/registrations`}
              kicker={(await getTranslations("registration"))("registrations")}
              description={t("reviewSignups")}
            />
          )}
          {tournament.checkInEnabled && !readOnly && (
            <NavTile
              href={`/tournaments/${tournament.id}/check-in`}
              kicker={(await getTranslations("checkIn"))("checkIn")}
              description={t("attendanceTracking")}
            />
          )}
        </div>

        {/* Tournament details */}
        <div className="bg-form-card">
          <h2>{t("tournamentDetails")}</h2>
          <div className="bg-grid-2">
            {tournament.organizer && (
              <StatRow label={t("organizer")} value={tournament.organizer} />
            )}
            {tournament.chiefArbiter && (
              <StatRow label={t("chiefArbiterLabel")} value={tournament.chiefArbiter} />
            )}
            {tournament.director && (
              <StatRow label={t("directorLabel")} value={tournament.director} />
            )}
            {tournament.federation && (
              <StatRow label={t("federationLabel")} value={tournament.federation} />
            )}
            {tournament.dateFrom && (
              <StatRow
                label={t("dateLabel")}
                value={format.dayRange(tournament.dateFrom, tournament.dateTo)}
              />
            )}
            <StatRow
              label={t("ratedFideLabel")}
              value={tournament.ratedFide ? tc("yes") : tc("no")}
            />
            <StatRow
              label={t("ratedNationalLabel")}
              value={tournament.ratedNational ? tc("yes") : tc("no")}
            />
            <StatRow
              label={t("createdByLabel")}
              value={tournament.createdBy.name}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function NavTile({
  href,
  kicker,
  description,
}: {
  href: string;
  kicker: React.ReactNode;
  description: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      style={{
        display: "block",
        textDecoration: "none",
        color: "inherit",
        background: "var(--bg-surface)",
        border: "1px solid var(--bg-rule)",
        padding: "14px 16px",
        transition: "border-color .12s",
      }}
      className="hover:border-foreground/40"
    >
      <div
        style={{
          fontSize: "0.625rem",
          letterSpacing: ".14em",
          textTransform: "uppercase",
          color: "var(--bg-accent)",
          marginBottom: 6,
        }}
      >
        {kicker}
      </div>
      <div style={{ fontSize: "0.8125rem", color: "var(--bg-ink2)" }}>{description} →</div>
    </Link>
  );
}

function StatRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-stat-row">
      <span className="k">{label}</span>
      <span className="v">{value}</span>
    </div>
  );
}

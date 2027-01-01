import { ExpectedStageField } from "@/components/follow-up/stage-outlook";
import { fixedBoardsOf } from "@/lib/pairing/boards";
import type { Metadata } from "next";
import { SimulationScope } from "@/components/pairing/fill-random-button";
import { isAdminTier } from "@/lib/roles";
import { canSimulateRounds, isPracticeTournament } from "@/lib/test-copy";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { isOfflineProfile } from "@/lib/offline/profile";
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { getTournamentAccess } from "@/lib/tournament-access";
import { PairingsView } from "@/components/pairing/pairings-view";
import { SectionHelp } from "@/components/ui/section-help";
import { PlannedRoundsNote } from "@/components/tournament/planned-rounds-note";
import { WamGroupBar } from "@/components/wam/group-bar";
import { groupViewOf, loadWamGroupView } from "@/lib/wam/group-view";
import { loadGroupLetters } from "@/lib/swiss-groups/round";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { groupWamPlayers } from "@/lib/wam/group-order";
import { loadGroupTrees } from "@/lib/wam/load-group-trees";
import { ClockPanel } from "@/components/hall/clock-panel";
import { PlayerReports, ReportPanel } from "@/components/player-reports/reports";
import { clockRound } from "@/lib/hall/clock-store";
import { graceOf } from "@/lib/hall/clock";
import { HallLinks } from "@/components/hall/hall-links";
import { SwtMirrorBar } from "@/components/tournament/swt-mirror-bar";
import { overwriteSupportsType } from "@/lib/ingest/overwrite-plan";
import { TeamPairingsView } from "@/components/pairing/team-pairings-view";
import { KnockoutView } from "@/components/pairing/knockout-view";
import { KoStartSplit } from "@/components/pairing/ko-start-split";
import { loadStartSplit } from "@/lib/knockout/load-start-split";
import { startsSplit } from "@/lib/knockout/split-start";
import { loadBiddingGames } from "@/lib/knockout/armageddon-bids";
import type { KoGamesConfig } from "@/lib/knockout/round-games";
import { SeedingEditor } from "@/components/pairing/seeding-editor";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import { StageStepper } from "@/components/tournament/stage-stepper";
import { StageTabs } from "@/components/tournament/stage-tabs";
// Server-safe: `stage-tabs.tsx` is a client module and its exports cannot be
// CALLED from a Server Component (only rendered).
import { buildStageTabs, stageTabHref } from "@/lib/stages/stage-tabs-model";
import { StageTransitionLauncher } from "@/components/tournament/stage-transition-dialog";
import { loadStagePipelineSummary } from "@/lib/stages/manage-surface";
import {
  bracketEntrantKind,
  pairingViewForStage,
  pairingViewForTournamentType,
} from "@/lib/stages/pairing-view";
import { stageRoundLabelMap } from "@/lib/stages/round-label";
import type { StagePairingSystem } from "@/generated/prisma/client";
import type { StatusKind } from "@/components/board-grid";
import { MAX_ENCOUNTER_GAMES, encounterColumnsOf, encounterConfigOf } from "@/lib/encounter/config";
import { SECTION_DEFAULTS, readSections } from "@/lib/match-format/sections";
import { SectionsDialog } from "@/components/match-format/sections-dialog";
import type { TimeControlType } from "@/generated/prisma/client";
import { isTeamTournament, isSystem } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { inLeagueSeason } from "@/lib/league/season-fact";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ round?: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const sp = (await searchParams) ?? {};
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};

  const qualifiers: string[] = [];
  if (sp.round) qualifiers.push(t("round", { n: sp.round }));

  return {
    title: buildPageTitle({
      page: t("pairings"),
      qualifiers,
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PairingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ round?: string; stage?: string; group?: string }>;
}) {
  const { id } = await params;
  await requireTournamentPage(id);
  const { stage: stageParam, group: groupParam } = (await searchParams) ?? {};

  const tournament = await db.tournament.findUnique({
    where: { id },
    omit: { remoteLeagueSeason: false },
    include: {
      roundsList: {
        orderBy: { roundNumber: "asc" },
        select: { id: true, roundNumber: true, status: true, createdAt: true, koBracketType: true, koRoundIndex: true, koTiebreakStage: true, koParentRoundNumber: true, koManualResolutions: true, chess960Sp: true, stageId: true, pairingSystem: true },
      },
      players: {
        where: { active: true },
        orderBy: { startingRank: "asc" },
        select: {
          id: true,
          name: true,
          startingRank: true,
          group: true,
          ratingNational: true,
          ratingInternational: true,
          boardNumberPair: true,
        },
      },
      roundSchedules: {
        orderBy: { roundNumber: "asc" },
        select: { roundNumber: true, dateTime: true, graceMinutes: true },
      },
      _count: { select: { players: true, teams: true } },
      // Team leagues (Phase 3 review finding 12): match facts only in a division of a league season.
      // The season fact (`inLeagueSeason`): the event kind here, the offline binary's
      // `remoteLeagueSeason` through the `omit` below (an include takes relations only).
      event: { select: { kind: true } },
    },
  });

  if (!tournament) {
    notFound();
  }

  // Layout already guarantees access is non-null; readOnly hides every
  // mutating control for foreign arbiters (defense in depth — the APIs 403).
  // Reopening a COMPLETED round reverts a finalized result set — it is a
  // config-level action, so OPERATIONS-only collaborators must not see the
  // button. Mirrors requireConfigPermission() on the API side (which still
  // enforces the rule regardless of what the UI renders).
  const access = await getTournamentAccess(id);
  const readOnly = access?.readOnly ?? true;
  const viewer = access && (await db.user.findUnique({ where: { id: access.userId }, select: { role: true } }));
  const canReopenRound = access?.canAccessConfig ?? false;
  // Picking another sort criterion in the pre-R1 dialog changes the
  // tournament's sortingDisplay — config-level, like the settings PUT.
  const canChangeSortCriterion = access?.canAccessConfig ?? false;

  // Multi-stage pipeline (docs/plans/multi-stage-pipeline.md §Transition flow,
  // §Public display). `loadStagePipelineSummary` returns `multiStage: false` after a
  // single `stage.findMany` for every classic (single-stage) tournament, so the
  // stage tabs, the stage-scoped round filter and the per-stage view dispatch below
  // all collapse to exactly what the page rendered before the pipeline existed.
  const pipeline = await loadStagePipelineSummary(tournament);

  // Which stage's rounds are on show. `?stage=` makes it deep-linkable (the arbiter
  // reviews a finished qualifier while the bracket runs); an unknown id falls back
  // to the stage rounds currently go into rather than 404ing, because the page is
  // valid either way and a stale bookmark must not break it.
  const selectedStage = pipeline.multiStage
    ? (pipeline.stages.find((s) => s.id === stageParam) ??
        pipeline.stages.find((s) => s.id === pipeline.activeStageId) ??
        pipeline.stages[pipeline.stages.length - 1])
    : null;
  const selectedStageSystem = (selectedStage?.pairingSystem ??
    null) as StagePairingSystem | null;
  // The system in effect for the rounds on show: the team view keys
  // generation, its ways out and the lottery on it (review F1/F4) — the
  // stage on show's, a single stage's own (a lone authored or mismatched
  // stage, final review finding 9), else the type.
  const systemInEffect: string = selectedStageSystem ?? pipeline.loneStageSystem ?? tournament.type;

  const allRounds = tournament.roundsList.map((r) => ({
    id: r.id,
    roundNumber: r.roundNumber,
    status: r.status,
    // ISO string — when the round (PAIRED) was created, used to show the
    // pairing time so arbiters can gauge round pace.
    createdAt: r.createdAt.toISOString(),
    koBracketType: r.koBracketType,
    koRoundIndex: r.koRoundIndex,
    koTiebreakStage: r.koTiebreakStage,
    koParentRoundNumber: r.koParentRoundNumber,
    koManualResolutions: r.koManualResolutions,
    chess960Sp: r.chess960Sp,
    stageId: r.stageId,
    // The system that paired the round (round list label of a converted tournament).
    pairingSystem: r.pairingSystem,
  }));

  // The three views seed their round list from `initialRounds` and only ever append
  // rounds they generate themselves, so filtering here is all it takes to scope a
  // view to one stage — no client-side round refetch has to learn about stages.
  const rounds = selectedStage
    ? allRounds.filter((r) => r.stageId === selectedStage.id)
    : allRounds;

  // The view is chosen by the STAGE's pairing system, not by `tournament.type`
  // (which is pinned to stage 0's system): that is what puts a KO stage's rounds in
  // the bracket instead of the Swiss list. Single-stage tournaments go through
  // `pairingViewForTournamentType`, which reproduces the page's original ternary
  // chain for all seven types.
  const groupKnockout = isGroupKnockout(tournament, selectedStageSystem);
  const viewKind = groupKnockout ? "BRACKET" : selectedStageSystem
    ? pairingViewForStage(selectedStageSystem)
    : pairingViewForTournamentType(tournament.type);
  const bracketKind = groupKnockout ? "individual" : selectedStageSystem
    ? bracketEntrantKind(selectedStageSystem)
    : isSystem(tournament.type, "KNOCKOUT")
      ? "individual"
      : isSystem(tournament.type, "KNOCKOUT_TEAM")
        ? "team"
        : null;

  // For a team bracket we need the entrant count to drive the pre-R1 label
  // fallback. For an individual one we already have `tournament.players` — except
  // in a pipeline, where the bracket's field is its `StageSlot` roster (the
  // qualifiers), not the whole tournament.
  const koActiveEntrantCount = selectedStage
    ? bracketKind
      ? await db.stageSlot.count({ where: { stageId: selectedStage.id } })
      : 0
    : isSystem(tournament.type, "KNOCKOUT_TEAM")
      ? await db.team.count({ where: { tournamentId: id } })
      : isSystem(tournament.type, "KNOCKOUT")
        ? tournament.players.length
        : 0;

  const scheduleMap: Record<number, string> = {};
  for (const s of tournament.roundSchedules) {
    scheduleMap[s.roundNumber] = s.dateTime.toISOString();
  }

  const isTeam = isTeamTournament(tournament.type);

  // The groups of a Swiss or round robin in groups.
  const letters = await loadGroupLetters(tournament);
  // Build player→group map for WAM group display
  const playerGroups: Record<string, string> | undefined =
    isSystem(tournament.type, "WAM")
      ? Object.fromEntries(
          tournament.players
            .filter((p) => p.group)
            .map((p) => [p.id, p.group!])
        )
      : letters?.of;

  const wamView = letters ? groupViewOf(letters.groups, groupParam) : playerGroups ? await loadWamGroupView(id, groupParam) : null;
  // Withdrawn players keep their place in the group's tree.
  const groupFields = groupKnockout
    ? groupWamPlayers(await db.player.findMany({ where: { tournamentId: id, group: { not: null } }, select: { id: true, group: true } })).map((g) => ({ label: g.label, playerIds: g.members.map((m) => m.id) }))
    : [];

  const koRules: KoGamesConfig = {
    koGamesPerMatch: tournament.koGamesPerMatch,
    koRoundGames: tournament.koRoundGames,
    koTotalRounds: tournament.koTotalRounds,
    koPlayAllGames: tournament.koPlayAllGames,
    matchSections: tournament.matchSections,
    koRoundSections: tournament.koRoundSections,
  };
  const bidding = await loadBiddingGames(tournament.id);
  // Double elimination with a split start: the split is changed here until round 1 is paired.
  const bracketStarts =
    !readOnly && (access?.canAccessConfig ?? false) && !pipeline.multiStage && !groupKnockout && bracketKind === "individual" && startsSplit(tournament) && rounds.every((r) => r.status === "PENDING")
      ? await loadStartSplit(tournament.id)
      : null;
  const fixedBoards = Object.fromEntries(fixedBoardsOf(tournament.players));

  // Load KO pairings for bracket view (all rounds at once)
  type KoPairingData = { id: string; boardNumber: number; result: string; koBracketSlot: number | null; koMatchNumber: number | null; chess960Sp?: number | null; whitePlayer: { id: string; name: string; startingRank: number } | null; blackPlayer: { id: string; name: string; startingRank: number } | null; onlineGame?: { status: string } | null; gameFormat?: TimeControlType | null; gameTimeControl?: string | null; gameWeight?: number | null; points?: { white: number; black: number; open: number } };
  let koPairings: { roundId: string; pairings: KoPairingData[] }[] = [];
  // Scoped to the stage on show, so a pipeline's second bracket cannot inherit the
  // first one's matches (round numbering is continuous across stages).
  const koRoundWhere = selectedStage
    ? { tournamentId: id, stageId: selectedStage.id }
    : { tournamentId: id };
  if (bracketKind === "individual") {
    const koRounds = await db.round.findMany({
      where: koRoundWhere,
      orderBy: { roundNumber: "asc" },
      include: {
        pairings: {
          orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
          include: {
            whitePlayer: { select: { id: true, name: true, startingRank: true } },
            blackPlayer: { select: { id: true, name: true, startingRank: true } },
            broadcastGame: { select: { id: true, status: true } },
            // A started online game locks its game in the match editor (isLockedGame).
            onlineGame: { select: { status: true } },
          },
        },
      },
    });
    koPairings = koRounds.map((r) => ({
      roundId: r.id,
      pairings: r.pairings.map((p) => ({
        id: p.id,
        boardNumber: p.boardNumber,
        result: p.result,
        koBracketSlot: p.koBracketSlot,
        koMatchNumber: p.koMatchNumber,
        chess960Sp: p.chess960Sp,
        gameFormat: p.gameFormat,
        gameTimeControl: p.gameTimeControl,
        gameWeight: p.gameWeight,
        whitePlayer: p.whitePlayer ? { id: p.whitePlayer.id, name: p.whitePlayer.name, startingRank: p.whitePlayer.startingRank } : null,
        blackPlayer: p.blackPlayer ? { id: p.blackPlayer.id, name: p.blackPlayer.name, startingRank: p.blackPlayer.startingRank } : null,
        broadcastGame: p.broadcastGame ? { id: p.broadcastGame.id, status: p.broadcastGame.status } : null,
        onlineGame: p.onlineGame ? { status: p.onlineGame.status } : null,
      })),
    }));
  } else if (bracketKind === "team") {
    // Team KO: load teamPairings and transform to PairingData format
    // Each team pairing becomes a "match" where teams act as players
    const koRounds = await db.round.findMany({
      where: koRoundWhere,
      orderBy: { roundNumber: "asc" },
      include: {
        teamPairings: {
          orderBy: [{ koBracketSlot: "asc" }, ...TEAM_MATCH_ORDER],
          include: {
            homeTeam: { select: { id: true, name: true, startingRank: true } },
            awayTeam: { select: { id: true, name: true, startingRank: true } },
            // Live badge on a team-KO match card when any of its boards is live.
            boardPairings: { select: { result: true, broadcastGame: { select: { status: true } } } },
          },
        },
      },
    });
    koPairings = koRounds.map((r) => ({
      roundId: r.id,
      pairings: r.teamPairings.map((tp, i) => {
        // Derive a result from team scores for bracket display
        let result: string = "NOT_PLAYED";
        if (r.status === "COMPLETED" || tp.homeScore > 0 || tp.awayScore > 0) {
          if (tp.homeScore > tp.awayScore) result = "WHITE_WIN";
          else if (tp.awayScore > tp.homeScore) result = "BLACK_WIN";
          else if (tp.homeScore === tp.awayScore && tp.homeScore > 0) result = "DRAW";
        }
        const anyBoardLive = tp.boardPairings.some(
          (bp) => bp.broadcastGame?.status === "LIVE",
        );
        return {
          id: tp.id,
          boardNumber: i + 1,
          result,
          koBracketSlot: tp.koBracketSlot,
          koMatchNumber: tp.koMatchNumber,
          gameFormat: tp.gameFormat,
          gameTimeControl: tp.gameTimeControl,
          gameWeight: tp.gameWeight,
          whitePlayer: tp.homeTeam ? { id: tp.homeTeam.id, name: tp.homeTeam.name, startingRank: tp.homeTeam.startingRank } : null,
          blackPlayer: tp.awayTeam ? { id: tp.awayTeam.id, name: tp.awayTeam.name, startingRank: tp.awayTeam.startingRank } : null,
          // The board points, and the boards still open (none seated yet: the whole match).
          points: tp.awayTeam
            ? {
                white: tp.homeScore,
                black: tp.awayScore,
                open: tp.boardPairings.length > 0 ? tp.boardPairings.filter((bp) => bp.result === "NOT_PLAYED").length : r.status === "COMPLETED" ? 0 : 1,
              }
            : undefined,
          // Synthetic ref so knockout-view's `live` derivation lights the card.
          broadcastGame: anyBoardLive ? { id: tp.id, status: "LIVE" } : null,
        };
      }),
    }));
  }

  const t = await getTranslations("pairing");
  const tm = await getTranslations("matchFormat");
  const th = await getTranslations("arbiterHelp");
  const tStages = await getTranslations("stages");
  // Root-scoped translator: `stageRoundLabelMap` resolves fully-qualified keys
  // (`stages.roundLabel.*` for score rounds, `knockout.roundLabel.*` for bracket
  // rounds), so it must not be pinned to one namespace.
  const tRoot = await getTranslations();

  // Only a pipeline gets stage-aware labels ("Runde 5 (Vorrunde)", "Viertelfinale",
  // "Stichkampf"); a classic tournament passes `undefined` and the views render the
  // plain "Runde N" they always did.
  const roundLabels = selectedStage
    ? stageRoundLabelMap(
        {
          rounds,
          stage: {
            name: selectedStage.name,
            pairingSystem: selectedStageSystem as StagePairingSystem,
            isPlayoff: selectedStage.isPlayoff,
          },
          multiStage: true,
          totalRounds: tournament.koTotalRounds ?? undefined,
        },
        tRoot,
      )
    : undefined;

  const stageTabs = pipeline.multiStage
    ? buildStageTabs({
        stages: pipeline.stages,
        hrefFor: (key) =>
          stageTabHref({
            path: `/tournaments/${tournament.id}/pairings`,
            stageKey: key,
          }),
      })
    : [];

  const showSeedingEditor =
    isSystem(tournament.type, "KNOCKOUT") &&
    tournament.koSeedingMethod === "MANUAL" &&
    rounds.length === 0;

  const chess960Prop = tournament.chess960
    ? { mode: tournament.chess960Mode, tournamentSp: tournament.chess960Sp }
    : null;

  // The hero counts the WHOLE pipeline ("Runde 6 von 8"), not the tab on show:
  // `Tournament.rounds` is the pipeline's planned length and round numbering is
  // continuous, so mixing a stage-local count into it would read as a regression.
  const completedRoundCount = allRounds.filter((r) => r.status === "COMPLETED").length;
  const currentRound = Math.min(completedRoundCount + 1, tournament.rounds);

  // The close CTA belongs to the stage that owes the transition. While the arbiter
  // is reading a different stage's tab it must not appear — pressing it there would
  // close a stage they are not looking at.
  const stageActionVisible =
    pipeline.transitionReady !== null &&
    (selectedStage === null ||
      selectedStage.id === pipeline.transitionReady.stageId);
  const stageAction =
    !readOnly && stageActionVisible && pipeline.transitionReady ? (
      <StageTransitionLauncher
        tournamentId={tournament.id}
        stageId={pipeline.transitionReady.stageId}
        stageName={pipeline.transitionReady.stageName}
        nextStageName={pipeline.transitionReady.nextStageName}
        entrantNames={pipeline.entrantNames}
      />
    ) : undefined;

  // M3 — a FOREIGN stage tab is a read surface. Without `stageAction` the views
  // fall through to their own generate / pair-manually buttons, which would
  // generate a round into whatever stage is ACTIVE while the arbiter is looking
  // at a different one (the round route stamps the active stage, not the tab).
  // Only the page knows the difference between "viewed" and "active", so it says
  // so explicitly rather than letting `stageAction ?? …` decide.
  const generationSuppressed =
    pipeline.multiStage &&
    selectedStage !== null &&
    selectedStage.id !== pipeline.activeStageId;

  // `Tournament.rounds` is the WHOLE pipeline's budget; a view scoped to one
  // stage must compare its own round list against that stage's planned length,
  // or `rounds.length < totalRounds` stays true long after the stage is full.
  // Bracket stages plan 0 rounds (derived at generation time) and their view
  // does not use the budget at all, so they keep the tournament figure.
  const stageRoundBudget =
    selectedStage && selectedStage.rounds > 0 ? selectedStage.rounds : undefined;

  // Simulating a round: practice tournaments, administrators everywhere (they are warned).
  const practice = isPracticeTournament(tournament);
  const canSimulate = canSimulateRounds(tournament, viewer?.role);

  const page = (
    <div>
      <TournamentHero
        id={tournament.id}
        name={tournament.name}
        type={tournament.type}
        status={tournament.status as StatusKind}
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
      <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
        <div className="bg-toolbar">
          <h2 className="bg-h2">{t("pairingsAndResults")}</h2>
          <span style={{ flex: 1 }} />
          {rounds.some((r) => r.status !== "PENDING") && (
            <HallLinks
              match={tournament.isMatch}
              tournamentId={tournament.id}
              view="pairings"
              round={pipeline.multiStage && selectedStage?.id !== pipeline.activeStageId ? rounds[rounds.length - 1].roundNumber : undefined}
              projector
            />
          )}
        </div>
        <SectionHelp text={th("pairings.section")} />
        {!readOnly && tournament.status !== "COMPLETED" && (
          <ClockPanel
            tournamentId={tournament.id}
            current={await clockRound(tournament.id)}
            rows={Array.from({ length: Math.max(tournament.rounds, await clockRound(tournament.id), ...tournament.roundsList.map((r) => r.roundNumber)) }, (_, i) => ({
              round: i + 1,
              startsAt: tournament.roundSchedules.find((s) => s.roundNumber === i + 1)?.dateTime.toISOString() ?? null,
              graceMinutes: graceOf(tournament.roundSchedules, i + 1),
            }))}
          />
        )}
        {!readOnly && <ReportPanel />}
        <PlannedRoundsNote tournamentId={tournament.id} />
        {rounds.every((r) => r.status === "PENDING") && <ExpectedStageField tournamentId={tournament.id} surface="dashboard" />}
        {/* A mirror of a SwissChess file: the next update is one click away
            (above all three pairing views; config permission, like the API). */}
        {!readOnly &&
          (access?.canAccessConfig ?? false) &&
          tournament.externalSource === "MANUAL_UPLOAD" &&
          overwriteSupportsType(tournament.type) && (
            <SwtMirrorBar tournamentId={tournament.id} lastSyncedAt={tournament.lastSyncedAt?.toISOString() ?? null} />
          )}
        {pipeline.multiStage && (
          <StageStepper
            tournamentId={tournament.id}
            stages={pipeline.stages}
            activeStageId={pipeline.activeStageId}
            readOnly={readOnly}
          />
        )}
        {stageTabs.length > 0 && (
          <StageTabs
            items={stageTabs}
            activeKey={selectedStage?.id ?? null}
            variant="pill"
            data-testid="stage-pairings-tabs"
          />
        )}
        {stageAction && (
          <p
            data-testid="stage-transition-hint"
            className="bg-panel warn"
            style={{ fontSize: "0.75rem", margin: 0, padding: 8 }}
          >
            {tStages("transition.ctaHint")}
          </p>
        )}
        {showSeedingEditor && (
        <SeedingEditor
          tournamentId={tournament.id}
          readOnly={readOnly}
          splitStart={startsSplit(tournament)}
          initialPlayers={tournament.players.map((p) => ({
            id: p.id,
            name: p.name,
            startingRank: p.startingRank,
            ratingNational: p.ratingNational,
            ratingInternational: p.ratingInternational,
          }))}
          ratingPreference={
            tournament.sortingDisplay === "NATIONAL_RATING" ||
            tournament.sortingDisplay === "NATIONAL_RATING_ONLY"
              ? "DWZ"
              : "FIDE"
          }
        />
      )}
      {bracketStarts && <KoStartSplit tournamentId={tournament.id} {...bracketStarts} />}
      <SimulationScope real={!practice}>
      {groupKnockout && wamView && <WamGroupBar view={wamView} tournamentId={tournament.id} knockout />}
      {viewKind === "BRACKET" && bracketKind === "individual" ? (
        <KnockoutView
          groups={
            groupKnockout
              ? { fields: groupFields, selected: wamView?.selected ?? null, pending: rounds.every((r) => r.status === "PENDING") ? (await loadGroupTrees(id)).trees : [] }
              : undefined
          }
          tournamentId={tournament.id}
          initialRounds={rounds}
          initialPairings={koPairings}
          isTeam={false}
          persistedKoTotalRounds={tournament.koTotalRounds}
          activeEntrantCount={groupKnockout ? Math.max(0, ...groupFields.map((g) => g.playerIds.length)) : koActiveEntrantCount}
          koRules={koRules}
          grandFinalMode={tournament.koGrandFinalMode}
          dropTogether={tournament.koDropTogether}
          doubleElimination={!groupKnockout && tournament.koBracketFormat === "DOUBLE_ELIMINATION"}
          splitStart={!groupKnockout && startsSplit(tournament)}
          thirdPlaceMatch={tournament.koThirdPlaceMatch}
          fixedBoards={fixedBoards}
          bidding={bidding}
          timeControlType={tournament.timeControlType}
          match={tournament.isMatch ? { levelIsDraw: tournament.koTiebreakPolicy === "DRAW", completed: tournament.status === "COMPLETED" } : null}
          chess960={chess960Prop}
          readOnly={readOnly}
          isTestCopy={canSimulate}
          canChangeSortCriterion={canChangeSortCriterion}
          canReopenRound={canReopenRound}
          stageAction={stageAction}
          generationSuppressed={generationSuppressed}
        />
      ) : viewKind === "BRACKET" ? (
        <KnockoutView
          tournamentId={tournament.id}
          initialRounds={rounds}
          initialPairings={koPairings}
          isTeam={true}
          thirdPlaceMatch={tournament.koThirdPlaceMatch}
          persistedKoTotalRounds={tournament.koTotalRounds}
          activeEntrantCount={koActiveEntrantCount}
          koRules={koRules}
          grandFinalMode={tournament.koGrandFinalMode}
          dropTogether={tournament.koDropTogether}
          timeControlType={tournament.timeControlType}
          readOnly={readOnly}
          isTestCopy={canSimulate}
          canChangeSortCriterion={canChangeSortCriterion}
          canReopenRound={canReopenRound}
          stageAction={stageAction}
          generationSuppressed={generationSuppressed}
          teamResultEntry={
            <TeamPairingsView
              tournamentId={tournament.id}
              postponementRequests={!isOfflineProfile()}
              leagueDivision={inLeagueSeason(tournament)}
              leagueLineups={isLineupDivision(tournament)}
              tournamentType={tournament.type}
              pairingSystem={systemInEffect}
              totalRounds={tournament.rounds}
              initialRounds={rounds}
              sortingDisplay={tournament.sortingDisplay}
              scheduleMap={scheduleMap}
              chess960={chess960Prop}
              readOnly={readOnly}
              isTestCopy={canSimulate}
              canChangeSortCriterion={canChangeSortCriterion}
              canReopenRound={canReopenRound}
              roundLabels={roundLabels}
              generationSuppressed={generationSuppressed}
              stageRoundBudget={stageRoundBudget}
            />
          }
        />
      ) : viewKind === "TEAM" ? (
        <TeamPairingsView
          tournamentId={tournament.id}
          postponementRequests={!isOfflineProfile()}
          leagueDivision={inLeagueSeason(tournament)}
          leagueLineups={isLineupDivision(tournament)}
          tournamentType={tournament.type}
          pairingSystem={systemInEffect}
          totalRounds={tournament.rounds}
          initialRounds={rounds}
          sortingDisplay={tournament.sortingDisplay}
          scheduleMap={scheduleMap}
          chess960={chess960Prop}
          readOnly={readOnly}
          isTestCopy={canSimulate}
          canChangeSortCriterion={canChangeSortCriterion}
          canReopenRound={canReopenRound}
          stageAction={stageAction}
          roundLabels={roundLabels}
          generationSuppressed={generationSuppressed}
          stageRoundBudget={stageRoundBudget}
          rrMode={(tournament as { rrMode?: string }).rrMode ?? "standard"}
        />
      ) : (
        <>
        {wamView && <WamGroupBar view={wamView} tournamentId={letters ? undefined : tournament.id} />}
        {!readOnly && (access?.canAccessConfig ?? false) && encounterConfigOf(tournament) && (
          <SectionsDialog
            tournamentId={tournament.id}
            round="encounter"
            title={tm("encounterTitle")}
            sections={readSections(tournament.encounterSections)}
            start={[{ ...SECTION_DEFAULTS[tournament.timeControlType], games: tournament.encounterGames }]}
            maxGames={MAX_ENCOUNTER_GAMES}
          />
        )}
        <PairingsView
          tournamentId={tournament.id}
          tournamentType={tournament.type}
          totalRounds={tournament.rounds}
          initialRounds={rounds}
          sortingDisplay={tournament.sortingDisplay}
          rrMode={
            (tournament as { rrMode?: string }).rrMode ?? "standard"
          }
          rrHostPlayerId={
            (tournament as { rrHostPlayerId?: string | null })
              .rrHostPlayerId ?? undefined
          }
          players={tournament.players}
          playerGroups={playerGroups}
          scheduleMap={scheduleMap}
          canReopenRound={canReopenRound}
          canChangeSortCriterion={canChangeSortCriterion}
          chess960={chess960Prop}
          readOnly={readOnly}
          isTestCopy={canSimulate}
          encounter={encounterColumnsOf(tournament)}
          roundPhases={tournament.roundPhases}
          fixedBoards={fixedBoards}
          stageAction={stageAction}
          roundLabels={roundLabels}
          generationSuppressed={generationSuppressed}
          stageRoundBudget={stageRoundBudget}
          group={wamView?.selected}
        />
        </>
      )}
      </SimulationScope>
      </div>
    </div>
  );
  return readOnly ? page : <PlayerReports tournamentId={tournament.id}>{page}</PlayerReports>;
}

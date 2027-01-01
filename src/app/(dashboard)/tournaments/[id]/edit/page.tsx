import { readRoundPhases } from "@/lib/round-phases/phases";
import { requiredFields } from "@/lib/registration/requirements";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { TournamentForm } from "@/components/tournament/tournament-form";
import { TournamentHero } from "@/components/tournament/tournament-hero";
import type { StatusKind } from "@/components/board-grid";
import { STAGE_SYSTEMS, isBracketSystem, isKnockoutSystem, isLeagueDivisionType, isTeamTournament } from "@/lib/tournament-types";
import { teamOptionPatch } from "@/lib/team/system-options";
import { getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { readSections, type MatchFirstWhite } from "@/lib/match-format/sections";
import { isChess960SettingsLocked, isOnlineSettingsLocked } from "@/lib/tournament-settings/settings-locks";
import {
  RUNNING_ONLINE_GAME_STATUSES,
  SETTINGS_LOCK_ROUND_STATUS,
  settingsLockRoundsWhere,
} from "@/lib/tournament-settings/round-facts";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

/** The systems a bracket is drawn by. */
const BRACKET_SYSTEMS = STAGE_SYSTEMS.filter((system) => isBracketSystem(system));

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
      page: t("edit"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function EditTournamentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  await requireTournamentPage(id);
  // `?tab=other`: the resetTournament workaround of an explained block lands
  // on the tab whose danger zone resets the tournament (final review).
  const { tab } = (await searchParams) ?? {};

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      createdById: true,
      name: true,
      type: true,
      visibility: true,
      isTestCopy: true,
      status: true,
      remarks: true,
      descriptionDe: true,
      descriptionEn: true,
      organizer: true,
      website: true,
      email: true,
      timeControl: true,
      timeControlType: true,
      director: true,
      chiefArbiter: true,
      chiefArbiterFideId: true,
      deputyChiefArbiter: true,
      arbiters: true,
      federation: true,
      fideEventCode: true,
      location: true,
      rounds: true,
      boardCount: true,
      dateFrom: true,
      dateTo: true,
      ageGroups: true,
      cutoffDate: true,
      sortingDisplay: true,
      colorForHome: true,
      pairingsAccordingTo: true,
      ratedFide: true,
      ratedNational: true,
      fideRatingType: true,
      pointsForBye: true,
      pointsForRequestedBye: true,
      matchPointsForBye: true,
      leagueLevel: true,
      promotionSlots: true,
      relegationSlots: true,
      leagueStrikeWithdrawnPercent: true,
      leagueMatchPointsWin: true,
      leagueMatchPointsDraw: true,
      leagueMatchPointsLoss: true,
      leagueMatchPointsForfeitLoss: true,
      leagueOutcomeHalfBoards: true,
      leagueWithdrawnLast: true,
      leagueForfeitDeduction: true,
      leagueDeductionTitle: true,
      promotionPlayoff: true,
      relegationPlayoff: true,
      targetSize: true,
      scheduleSwapHomeAway: true,
      scheduleLastRounds: true,
      scheduleReturnLeg: true,
      postponeOnlyEarlier: true,
      postponeNoticeDays: true,
      leagueReportEntrySide: true,
      leagueEntryWindowHours: true,
      leagueReleaseLineups: true,
      leagueReleaseResults: true,
      leagueStatsMinGames: true,
      leagueLineups: true,
      leagueLineupRules: true,
      leagueReportMode: true,
      leagueSquadRules: true,
      relegationMax: true,
      publicSlug: true,
      pairingAlgorithm: true,
      pairingEngine: true,
      accelerationType: true,
      initialColor: true,
      clubProtection: true,
      clubProtectionUntilRound: true,
      clubProtectionMinScore: true,
      fideMode: true,
      fideModeRevokedAt: true,
      prizeCurrency: true,
      prizeSplitMethod: true,
      prizeDoublePrizes: true,
      prizeRounding: true,
      registrationOpen: true,
      isInviteOnly: true,
      allowTeamRegistration: true,
      registrationRequiredFields: true,
      entryFeeAmount: true,
      entryFeeTiers: true,
      organizerAddress: true,
      postalCode: true,
      accommodations: true,
      registrationMaxPlayers: true,
      isSchoolTournament: true,
      registrationDeadline: true,
      checkInEnabled: true,
      resultEntryMode: true,
      onlinePlay: true,
      ...ENCOUNTER_SELECT,
      onlineBaseMinutes: true,
      onlineIncrementSeconds: true,
      onlineChatEnabled: true,
      autoBackup: true,
      rrSortOrder: true,
      rrMode: true,
      replays: true,
      rrHostPlayerId: true,
      koBracketFormat: true,
      koGrandFinalMode: true,
      koGamesPerMatch: true,
      koSeedingMethod: true,
      koThirdPlaceMatch: true,
      koTiebreakPolicy: true,
      isMatch: true,
      matchFirstWhite: true,
      matchSections: true,
      roundPhases: true,
      koTiebreakRapidTime: true,
      koTiebreakBlitzTime: true,
      koTiebreakArmageddonWhiteTime: true,
      koTiebreakArmageddonBlackTime: true,
      koPlayAllGames: true,
      koAllStartUpper: true,
      wamGameForm: true,
      koUpperStartCount: true,
      koLowerStartCount: true,
      koArmageddonBidding: true,
      koArmageddonMaxSeconds: true,
      unratedHandling: true,
      unratedDefaultRating: true,
      chess960: true,
      chess960Mode: true,
      chess960Sp: true,
      registrationToken: true,
      eventId: true,
      // The rounds the settings locks count (not PENDING): as the settings PUT.
      // The running online games (ACTIVE / PAUSED): the online lock, as the settings PUT.
      _count: {
        select: {
          players: true,
          teams: true,
          roundsList: { where: { status: SETTINGS_LOCK_ROUND_STATUS } },
          onlineGames: { where: { status: { in: [...RUNNING_ONLINE_GAME_STATUSES] } } },
        },
      },
      // An appended knockout stage (review finding 5): its bracket is paired
      // by the knockout settings, so the form shows them.
      stages: { select: { name: true, pairingSystem: true }, orderBy: { index: "asc" } },
      tiebreakConfigs: {
        orderBy: { priority: "asc" },
        select: {
          tiebreakType: true,
          priority: true,
          parameters: true,
        },
      },
      categoryConfigs: {
        orderBy: [{ type: "asc" }, { priority: "asc" }],
        select: {
          id: true,
          type: true,
          name: true,
          maxValue: true,
          minValue: true,
          priority: true,
          genderFilter: true,
          prizeAmounts: true,
        },
      },
    },
  });

  if (!tournament) notFound();

  const access = await getTournamentAccess(id);
  if (!access) redirect("/tournaments");

  // OPERATIONS collaborators can't access config page at all. Foreign
  // arbiters (READ_ONLY) get a view-only render instead of a redirect.
  if (access.access === "OPERATIONS") redirect(`/tournaments/${id}`);

  const isOwner = access.access === "OWNER";
  const readOnly = access.readOnly;

  const tiebreakConfigs = tournament.tiebreakConfigs.map((c) => ({
    type: c.tiebreakType,
    priority: c.priority,
    parameters: c.parameters as Record<string, unknown> | undefined,
  }));

  const categoryConfigs = tournament.categoryConfigs.map((c) => ({
    // The row id keeps a renamed category's prizes (D6.3); the prizes are
    // shown only to warn before a category with prizes is removed.
    id: c.id,
    prizeAmounts: c.prizeAmounts ?? [],
    type: c.type,
    name: c.name,
    maxValue: c.maxValue,
    minValue: c.minValue,
    priority: c.priority,
    genderFilter: (c.genderFilter ?? null) as "F" | "M" | null,
  }));

  const formData = {
    id: tournament.id,
    name: tournament.name,
    type: tournament.type,
    visibility: tournament.visibility,
    remarks: tournament.remarks || undefined,
    descriptionDe: tournament.descriptionDe ?? null,
    descriptionEn: tournament.descriptionEn ?? null,
    organizer: tournament.organizer || undefined,
    website: tournament.website || undefined,
    email: tournament.email || undefined,
    timeControl: tournament.timeControl || undefined,
    timeControlType: tournament.timeControlType,
    director: tournament.director || undefined,
    chiefArbiter: tournament.chiefArbiter || undefined,
    chiefArbiterFideId: tournament.chiefArbiterFideId || undefined,
    deputyChiefArbiter: tournament.deputyChiefArbiter || undefined,
    arbiters: tournament.arbiters || undefined,
    federation: tournament.federation || undefined,
    fideEventCode: tournament.fideEventCode || undefined,
    location: tournament.location || undefined,
    rounds: tournament.rounds,
    boardCount: tournament.boardCount,
    dateFrom: tournament.dateFrom?.toISOString().split("T")[0],
    dateTo: tournament.dateTo?.toISOString().split("T")[0],
    ageGroups: tournament.ageGroups || undefined,
    cutoffDate: tournament.cutoffDate?.toISOString().split("T")[0],
    sortingDisplay: tournament.sortingDisplay,
    colorForHome: tournament.colorForHome,
    pairingsAccordingTo: tournament.pairingsAccordingTo,
    ratedFide: tournament.ratedFide,
    ratedNational: tournament.ratedNational,
    fideRatingType: tournament.fideRatingType,
    pointsForBye: tournament.pointsForBye,
    pointsForRequestedBye: tournament.pointsForRequestedBye,
    matchPointsForBye: tournament.matchPointsForBye,
    // Team leagues: the division settings (team types only; an individual
    // tournament sends null, so a stored value never blocks its saves). The
    // division above is chosen in the season's Ligenplan, not here: the form
    // leaves it out and its save keeps the stored one.
    leagueLevel: isLeagueDivisionType(tournament.type) ? tournament.leagueLevel : null,
    promotionSlots: isLeagueDivisionType(tournament.type) ? tournament.promotionSlots : null,
    relegationSlots: isLeagueDivisionType(tournament.type) ? tournament.relegationSlots : null,
    leagueStrikeWithdrawnPercent: isLeagueDivisionType(tournament.type) ? tournament.leagueStrikeWithdrawnPercent : null,
    // Phase 2b, the regulation options (team types only, as above; the
    // play-off division is chosen in the Ligenplan like the division above).
    ...regulationFormValues(tournament),
    publicSlug: tournament.publicSlug || undefined,
    pairingAlgorithm: tournament.pairingAlgorithm,
    pairingEngine: tournament.pairingEngine,
    accelerationType: tournament.accelerationType,
    initialColor: tournament.initialColor,
    clubProtection: tournament.clubProtection,
    clubProtectionUntilRound: tournament.clubProtectionUntilRound,
    clubProtectionMinScore: tournament.clubProtectionMinScore,
    fideMode: tournament.fideMode,
    prizeCurrency: tournament.prizeCurrency || undefined,
    prizeSplitMethod: tournament.prizeSplitMethod,
    prizeDoublePrizes: tournament.prizeDoublePrizes as "NONE" | "ALLOWED",
    prizeRounding: tournament.prizeRounding as "CENT" | "WHOLE",
    registrationOpen: tournament.registrationOpen,
    isInviteOnly: tournament.isInviteOnly,
    allowTeamRegistration: tournament.allowTeamRegistration,
    registrationRequiredFields: requiredFields(tournament.registrationRequiredFields),
    registrationMaxPlayers: tournament.registrationMaxPlayers,
    entryFeeAmount: tournament.entryFeeAmount === null ? null : Number(tournament.entryFeeAmount),
    entryFeeTiers: tournament.entryFeeTiers,
    organizerAddress: tournament.organizerAddress,
    postalCode: tournament.postalCode,
    accommodations: tournament.accommodations,
    isSchoolTournament: tournament.isSchoolTournament,
    registrationDeadline: tournament.registrationDeadline
      ?.toISOString()
      .slice(0, 16),
    checkInEnabled: tournament.checkInEnabled,
    resultEntryMode: tournament.resultEntryMode,
    onlinePlay: tournament.onlinePlay,
    encounterGames: tournament.encounterGames,
    encounterMode: tournament.encounterMode,
    encounterDrawsAllowed: tournament.encounterDrawsAllowed,
    encounterPointsWin: tournament.encounterPointsWin,
    encounterPointsDraw: tournament.encounterPointsDraw,
    encounterPointsLoss: tournament.encounterPointsLoss,
    encounterScoring: tournament.encounterScoring,
    onlineBaseMinutes: tournament.onlineBaseMinutes,
    onlineIncrementSeconds: tournament.onlineIncrementSeconds,
    onlineChatEnabled: tournament.onlineChatEnabled,
    autoBackup: tournament.autoBackup,
    rrSortOrder: tournament.rrSortOrder,
    rrMode: tournament.rrMode,
    replays: tournament.replays,
    rrHostPlayerId: tournament.rrHostPlayerId || undefined,
    koBracketFormat: tournament.koBracketFormat || undefined,
    koGrandFinalMode: tournament.koGrandFinalMode || undefined,
    koGamesPerMatch: tournament.koGamesPerMatch,
    koSeedingMethod: tournament.koSeedingMethod || undefined,
    koThirdPlaceMatch: tournament.koThirdPlaceMatch,
    koTiebreakPolicy: tournament.koTiebreakPolicy,
    isMatch: tournament.isMatch,
    matchFirstWhite: tournament.matchFirstWhite as MatchFirstWhite,
    matchSections: readSections(tournament.matchSections),
    encounterSections: readSections(tournament.encounterSections),
    roundPhases: readRoundPhases(tournament.roundPhases),
    koTiebreakRapidTime: tournament.koTiebreakRapidTime,
    koTiebreakBlitzTime: tournament.koTiebreakBlitzTime,
    koTiebreakArmageddonWhiteTime: tournament.koTiebreakArmageddonWhiteTime,
    koTiebreakArmageddonBlackTime: tournament.koTiebreakArmageddonBlackTime,
    koPlayAllGames: tournament.koPlayAllGames,
    koAllStartUpper: tournament.koAllStartUpper,
    wamGameForm: tournament.wamGameForm,
    koUpperStartCount: tournament.koUpperStartCount,
    koLowerStartCount: tournament.koLowerStartCount,
    koArmageddonBidding: tournament.koArmageddonBidding,
    koArmageddonMaxSeconds: tournament.koArmageddonMaxSeconds,
    // A team system stored with an option it does not have (team double
    // elimination, a Scheveningen / simultaneous team round robin) opens
    // with what it has; saving stores it (src/lib/team/system-options.ts).
    ...teamOptionPatch(tournament.type, tournament),
    unratedHandling: tournament.unratedHandling,
    unratedDefaultRating: tournament.unratedDefaultRating,
    chess960: tournament.chess960,
    chess960Mode: tournament.chess960Mode,
    chess960Sp: tournament.chess960Sp,
    eventId: tournament.eventId,
  };

  const t = await getTranslations("tournament");
  const isTeam = isTeamTournament(tournament.type);
  // An appended knockout stage of a type that is no knockout type, and
  // whether its bracket has a round (the settings PUT's KO_BRACKET_LOCKED).
  const knockoutStageSystem = isKnockoutSystem(tournament.type)
    ? null
    : ((tournament.stages ?? []).slice(1).find((stage) => isKnockoutSystem(stage.pairingSystem))?.pairingSystem ?? null);
  const hasBracketRounds =
    knockoutStageSystem !== null && tournament._count.roundsList > 0
      ? (await db.round.count({
          where: {
            ...settingsLockRoundsWhere(id),
            OR: [
              { pairingSystem: { in: BRACKET_SYSTEMS } },
              { stage: { pairingSystem: { in: BRACKET_SYSTEMS } } },
            ],
          },
        })) > 0
      : false;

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
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <h2 className="bg-h2" style={{ marginBottom: 18 }}>
          {t("editTournament")}
        </h2>
        <TournamentForm
          initialData={formData as Parameters<typeof TournamentForm>[0]["initialData"]}
          mode="edit"
          initialTab={tab}
          tiebreakConfigs={tiebreakConfigs}
          categoryConfigs={categoryConfigs}
          isOwner={isOwner}
          // Never serialize the invite token into the RSC payload for
          // read-only viewers — the panel is hidden, but props still ship.
          registrationToken={readOnly ? null : tournament.registrationToken}
          chess960Locked={isChess960SettingsLocked(tournament._count.roundsList > 0)}
          onlineLocked={isOnlineSettingsLocked(tournament._count.onlineGames)}
          fideModeStatus={tournament.fideMode}
          fideModeRevokedAt={tournament.fideModeRevokedAt?.toISOString() ?? null}
          hasGeneratedRounds={tournament._count.roundsList > 0}
          encounterInSchedule={tournament.encounterInSchedule}
          entrantCount={isTeam ? tournament._count.teams : tournament._count.players}
          stages={tournament.stages ?? []}
          knockoutStageSystem={knockoutStageSystem}
          hasBracketRounds={hasBracketRounds}
          isTestCopy={tournament.isTestCopy}
          readOnly={readOnly}
        />
      </div>
    </div>
  );
}

/** The regulation options of a division's form (Phase 2b); off for an individual type. */
function regulationFormValues(t: {
  type: Parameters<typeof isLeagueDivisionType>[0];
  leagueMatchPointsWin: number | null;
  leagueMatchPointsDraw: number | null;
  leagueMatchPointsLoss: number | null;
  leagueMatchPointsForfeitLoss: number | null;
  leagueOutcomeHalfBoards: boolean;
  leagueWithdrawnLast: boolean;
  leagueForfeitDeduction: boolean;
  leagueDeductionTitle: boolean;
  promotionPlayoff: boolean;
  relegationPlayoff: boolean;
  targetSize: number | null;
  scheduleSwapHomeAway: boolean;
  scheduleLastRounds: string;
  scheduleReturnLeg: string;
  postponeOnlyEarlier: boolean;
  postponeNoticeDays: number | null;
  leagueLineups: boolean;
  leagueLineupRules: string | null;
  leagueReportEntrySide: string;
  leagueEntryWindowHours: number | null;
  leagueReleaseLineups: boolean;
  leagueReleaseResults: boolean;
  leagueStatsMinGames: number | null;
  leagueReportMode: string;
  leagueSquadRules: string | null;
  relegationMax: number | null;
}) {
  const on = isLeagueDivisionType(t.type);
  return {
    leagueMatchPointsWin: on ? t.leagueMatchPointsWin : null,
    leagueMatchPointsDraw: on ? t.leagueMatchPointsDraw : null,
    leagueMatchPointsLoss: on ? t.leagueMatchPointsLoss : null,
    leagueMatchPointsForfeitLoss: on ? t.leagueMatchPointsForfeitLoss : null,
    leagueOutcomeHalfBoards: on && t.leagueOutcomeHalfBoards,
    leagueWithdrawnLast: on && t.leagueWithdrawnLast,
    leagueForfeitDeduction: on && t.leagueForfeitDeduction,
    leagueDeductionTitle: on && t.leagueDeductionTitle,
    promotionPlayoff: on && t.promotionPlayoff,
    relegationPlayoff: on && t.relegationPlayoff,
    targetSize: on ? t.targetSize : null,
    // Phase 3: schedule options and postponement rules (defaults when off).
    scheduleSwapHomeAway: on && t.scheduleSwapHomeAway,
    scheduleLastRounds: (on ? t.scheduleLastRounds : "standard") as "standard" | "swapped" | "central",
    scheduleReturnLeg: (on ? t.scheduleReturnLeg : "fide") as "fide" | "mirrored",
    postponeOnlyEarlier: on && t.postponeOnlyEarlier,
    postponeNoticeDays: on ? t.postponeNoticeDays : null,
    // Phase 4: league mode and the lineup rules.
    leagueLineups: on && t.leagueLineups,
    leagueLineupRules: on ? t.leagueLineupRules : null,
    // Phase 5: the captains' result workflow (defaults when off).
    leagueReportEntrySide: (on ? t.leagueReportEntrySide : "EITHER") as "EITHER" | "HOME",
    leagueEntryWindowHours: on ? t.leagueEntryWindowHours : null,
    leagueReleaseLineups: on && t.leagueReleaseLineups,
    leagueReleaseResults: on ? t.leagueReleaseResults : true,
    // Phase 6: the minimum games of the public statistics (null = the default rule).
    leagueStatsMinGames: on ? t.leagueStatsMinGames : null,
    // League WTO port, phase 1: the report mode, the squad-list rules and the
    // relegation maximum (defaults when off).
    leagueReportMode: (on ? t.leagueReportMode : "DIRECT") as "DIRECT" | "CONFIRM" | "DIRECTOR",
    leagueSquadRules: on ? t.leagueSquadRules : null,
    relegationMax: on ? t.relegationMax : null,
  };
}

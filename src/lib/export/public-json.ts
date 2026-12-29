import { db } from "@/lib/db";
import { isKnockoutTournament } from "@/lib/tournament-types";
import { hasKnockoutBracket } from "@/lib/stages/public-surface";
import {
  getStandingsSnapshot,
  getPairingsSnapshot,
  getCrosstableSnapshot,
  getKoBracketSnapshot,
  type KioskStandingsSnapshot,
  type KioskPairingsSnapshot,
  type KioskCrosstableSnapshot,
  type KioskKoBracketSnapshot,
} from "@/lib/kiosk/snapshots";
import { loadPlayerDwzHistory, type DwzHistoryPayload } from "@/lib/dwz/loader";
import { loadPublicPlayersOf, type LineupDivisionRow } from "@/lib/league/public-lineup-players";
import type { TournamentType, TournamentStatus } from "@/generated/prisma/client";

/**
 * Public JSON output for all public tournament features.
 *
 * Every file is wrapped in a stable, versioned envelope so the JSON is a
 * documented public contract — not an internal type leaking out. Section
 * builders reuse the kiosk snapshot builders (`@/lib/kiosk/snapshots`) so the
 * standings/pairings/crosstable/bracket logic is never duplicated; the new
 * players/schedule/info builders mirror the data shown on the corresponding
 * public pages.
 */

export const PUBLIC_JSON_FORMAT = "openpairing-tournament-json";
export const PUBLIC_JSON_VERSION = 1;

/** Identity fields every envelope carries about the tournament. */
export interface TournamentIdentity {
  id: string;
  publicSlug: string | null;
  name: string;
  type: TournamentType;
  status: TournamentStatus;
}

export interface PublicJsonEnvelope<T> {
  format: typeof PUBLIC_JSON_FORMAT;
  version: number;
  generatedAt: string;
  tournament: {
    id: string;
    slug: string;
    name: string;
    type: TournamentType;
    status: TournamentStatus;
  };
  section: string;
  data: T;
}

export function wrapEnvelope<T>(
  tournament: TournamentIdentity,
  section: string,
  data: T,
): PublicJsonEnvelope<T> {
  return {
    format: PUBLIC_JSON_FORMAT,
    version: PUBLIC_JSON_VERSION,
    generatedAt: new Date().toISOString(),
    tournament: {
      id: tournament.id,
      slug: tournament.publicSlug ?? tournament.id,
      name: tournament.name,
      type: tournament.type,
      status: tournament.status,
    },
    section,
    data,
  };
}

/** `<slug>-<section>[-r<n>].json` */
export function jsonFilename(
  slug: string,
  section: string,
  round?: number | null,
): string {
  const roundSuffix = round ? `-r${round}` : "";
  return `${slug}-${section}${roundSuffix}.json`;
}

/** Forced-download headers, matching the existing `games.pgn` convention. */
export function jsonDownloadHeaders(filename: string): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
  };
}

// ---------------------------------------------------------------------------
// New section builders (not snapshot-backed yet)
// ---------------------------------------------------------------------------

/** Subset of the tournament record the info section projects. */
export interface InfoSource extends TournamentIdentity {
  organizer: string | null;
  chiefArbiter: string | null;
  director: string | null;
  federation: string | null;
  location: string | null;
  timeControl: string | null;
  timeControlType: string;
  ratedFide: boolean;
  ratedNational: boolean;
  rounds: number;
  remarks: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  descriptionDe: string | null;
  descriptionEn: string | null;
}

export interface PublicInfoSection {
  name: string;
  type: TournamentType;
  status: TournamentStatus;
  organizer: string | null;
  chiefArbiter: string | null;
  director: string | null;
  federation: string | null;
  location: string | null;
  timeControl: string | null;
  timeControlType: string;
  ratedFide: boolean;
  ratedNational: boolean;
  rounds: number;
  remarks: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  descriptionDe: string | null;
  descriptionEn: string | null;
}

/** Pure projection of the public overview-page metadata. */
export function buildInfoSection(t: InfoSource): PublicInfoSection {
  return {
    name: t.name,
    type: t.type,
    status: t.status,
    organizer: t.organizer,
    chiefArbiter: t.chiefArbiter,
    director: t.director,
    federation: t.federation,
    location: t.location,
    timeControl: t.timeControl,
    timeControlType: t.timeControlType,
    ratedFide: t.ratedFide,
    ratedNational: t.ratedNational,
    rounds: t.rounds,
    remarks: t.remarks,
    dateFrom: t.dateFrom ? t.dateFrom.toISOString() : null,
    dateTo: t.dateTo ? t.dateTo.toISOString() : null,
    descriptionDe: t.descriptionDe,
    descriptionEn: t.descriptionEn,
  };
}

export interface PublicPlayerRow {
  id: string;
  startingRank: number;
  name: string;
  title: string | null;
  ratingInternational: number;
  ratingNational: number;
  federation: string | null;
  club: string | null;
  /** false = deactivated pre-registration (not withdrawn). */
  active: boolean;
  /** The public remark (never the staff one); null when there is none. */
  publicRemark: string | null;
}

export interface PublicPlayersSection {
  tournamentName: string;
  /** Active players — kept as the participant count for consumers. */
  count: number;
  /** All registered players, including deactivated pre-registrations. */
  total: number;
  players: PublicPlayerRow[];
}

/** Player registry, mirroring the public players page: every registered
 *  player, with `active: false` marking deactivated pre-registrations. */
export async function buildPlayersSection(
  tournamentId: string,
  tournamentName: string,
  /**
   * The tournament row (team leagues, Phase 6 review M1): in a lineup
   * division only the players with a publicly named board are listed
   * (`public-lineup-players.ts`); any other tournament reads nothing more.
   */
  division?: LineupDivisionRow,
): Promise<PublicPlayersSection> {
  const rows = await db.player.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingNational: true,
      ratingInternational: true,
      federation: true,
      club: true,
      startingRank: true,
      active: true,
      // Never staffRemark: the staff's note is not public.
      publicRemark: true,
    },
  });
  const visibility = division ? await loadPublicPlayersOf(division) : null;
  const players = visibility ? rows.filter((p) => visibility.isPublic(tournamentId, p.id)) : rows;
  return {
    tournamentName,
    count: players.filter((p) => p.active).length,
    total: players.length,
    players: players.map((p) => ({
      id: p.id,
      startingRank: p.startingRank,
      name: p.name,
      title: p.title,
      ratingInternational: p.ratingInternational,
      ratingNational: p.ratingNational,
      federation: p.federation,
      club: p.club,
      active: p.active,
      publicRemark: p.publicRemark?.trim() || null,
    })),
  };
}

export interface PublicScheduleRound {
  roundNumber: number;
  status: string;
  dateTime: string | null;
}

export interface PublicScheduleSection {
  tournamentName: string;
  totalRounds: number;
  rounds: PublicScheduleRound[];
}

/**
 * Per-round schedule: round status (from `Round`, defaulting to PENDING for
 * rounds not yet created) merged with the scheduled date/time (from
 * `RoundSchedule`). Covers every round from 1..totalRounds plus any extra
 * round numbers that already exist (e.g. KO tiebreak rounds).
 */
export async function buildScheduleSection(
  tournamentId: string,
  totalRounds: number,
  tournamentName: string,
): Promise<PublicScheduleSection> {
  const [rounds, schedules] = await Promise.all([
    db.round.findMany({
      where: { tournamentId },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true, status: true },
    }),
    db.roundSchedule.findMany({
      where: { tournamentId },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true, dateTime: true },
    }),
  ]);

  const statusByRound = new Map(rounds.map((r) => [r.roundNumber, r.status]));
  const dateTimeByRound = new Map(
    schedules.map((s) => [s.roundNumber, s.dateTime.toISOString()]),
  );

  const roundNumbers = new Set<number>();
  for (let n = 1; n <= totalRounds; n++) roundNumbers.add(n);
  for (const r of rounds) roundNumbers.add(r.roundNumber);
  for (const s of schedules) roundNumbers.add(s.roundNumber);

  const ordered = [...roundNumbers].sort((a, b) => a - b);
  return {
    tournamentName,
    totalRounds,
    rounds: ordered.map((roundNumber) => ({
      roundNumber,
      status: statusByRound.get(roundNumber) ?? "PENDING",
      dateTime: dateTimeByRound.get(roundNumber) ?? null,
    })),
  };
}

/** Single-player detail + DWZ/Elo history. Null when the player isn't found. */
export async function buildPlayerSection(
  tournamentId: string,
  playerId: string,
  /** The tournament row: a lineup division's player without a publicly named board is not found (Phase 6 review M1). */
  division?: LineupDivisionRow,
): Promise<DwzHistoryPayload | null> {
  if (division && !(await loadPublicPlayersOf(division)).isPublic(tournamentId, playerId)) return null;
  // Public JSON: held captain results are left out (team leagues, Phase 6 item 7).
  return loadPlayerDwzHistory(tournamentId, playerId, { publicView: true });
}

// ---------------------------------------------------------------------------
// Full bundle
// ---------------------------------------------------------------------------

export interface PublicTournamentBundle {
  info: PublicInfoSection;
  players: PublicPlayersSection;
  schedule: PublicScheduleSection;
  standings: KioskStandingsSnapshot;
  pairings: KioskPairingsSnapshot;
  crosstable?: KioskCrosstableSnapshot;
  bracket?: KioskKoBracketSnapshot;
}

/**
 * Assemble the "grab everything" archive. Knockout types carry a `bracket`
 * section; everyone else carries a `crosstable` — mirroring which view the
 * public UI exposes for each family. A pipeline with a knockout stage (a Swiss
 * → KO pipeline, or a conversion to knockout mid-event, whose `type` stays
 * stage 0's system — docs/plans/arbiter-flexibility.md Phase 3) carries both,
 * as its public pages show both tabs.
 */
export async function buildTournamentBundle(
  t: InfoSource,
): Promise<PublicTournamentBundle> {
  const [players, schedule, standings, pairings] = await Promise.all([
    buildPlayersSection(t.id, t.name, t),
    buildScheduleSection(t.id, t.rounds, t.name),
    getStandingsSnapshot(t.id),
    getPairingsSnapshot(t.id),
  ]);

  const bundle: PublicTournamentBundle = {
    info: buildInfoSection(t),
    players,
    schedule,
    standings,
    pairings,
  };

  if (isKnockoutTournament(t.type)) {
    bundle.bracket = await getKoBracketSnapshot(t.id);
  } else {
    bundle.crosstable = await getCrosstableSnapshot(t.id);
    if (await hasKnockoutBracket(t)) {
      bundle.bracket = await getKoBracketSnapshot(t.id);
    }
  }

  return bundle;
}

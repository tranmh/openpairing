/**
 * The SVW WTO as the default of a league division (docs/plans/league-wto-port.md,
 * phase 1). A team tournament created inside, or attached to, a
 * `LEAGUE_SEASON` event that has no league setting yet gets the SVW
 * regulation preset (`regulation-presets.ts`) in the same write: its scoring,
 * the regulation options, the report settings, the lineup values, the
 * squad-list rules and — for a table (`hasLeagueTableZones`) — the tiebreak
 * order of § 15 (2).
 *
 * Never overwritten: a division that already has a league setting (any
 * column of `LEAGUE_SETTING_COLUMNS` away from its default, or a stored
 * lineup / squad JSON), and a tournament with a round already under way
 * (its table would be re-ranked silently; the preset route asks first,
 * REGULATION_PRESET_AFTER_RESULTS). A test copy is in no season. The season
 * rollover copies its source's settings (`cloneTournamentFields`) and does
 * not come here; nor does the offline sync (the payload's settings).
 *
 * Writers: the tournament create POST (`leagueDefaultCreateData`, in the
 * create statement) and the event attach PUT / the settings PUT naming a
 * season (`applyLeagueDefaultsTx`, in the transaction that sets `eventId`).
 */
import type { Prisma } from "@/generated/prisma/client";
import type { TournamentType } from "@/generated/prisma/enums";
import { hasLeagueTableZones, isLeagueDivisionType } from "@/lib/tournament-types";
import { isValidTeamByeMatchPoints } from "@/lib/team/bye-points";
import { REGULATION_PRESETS, regulationLineupRulesText, regulationTiebreakConfig, type RegulationPresetId } from "./regulation-presets";
import { squadRulesText } from "./squad-rules";

/** The preset every new league division gets (the SVW WTO, Fassung 28.06.2025). */
export const LEAGUE_DEFAULT_PRESET: RegulationPresetId = "SVW";

/** The columns that make a "league setting", at their values of a tournament without one. */
export const LEAGUE_SETTING_DEFAULTS = {
  leagueMatchPointsWin: null,
  leagueMatchPointsDraw: null,
  leagueMatchPointsLoss: null,
  leagueMatchPointsForfeitLoss: null,
  leagueOutcomeHalfBoards: false,
  leagueWithdrawnLast: false,
  leagueForfeitDeduction: false,
  leagueDeductionTitle: false,
  leagueStrikeWithdrawnPercent: null,
  leagueReportEntrySide: "EITHER",
  // League WTO port, phase 4: a body naming another report mode than the column's
  // default (DIRECT, the WTO's) has a league setting of its own — the preset never
  // overwrites it.
  leagueReportMode: "DIRECT",
  leagueLineupRules: null,
  leagueSquadRules: null,
} as const;

export type LeagueSettingColumns = { [K in keyof typeof LEAGUE_SETTING_DEFAULTS]?: unknown };

/** Whether a tournament (or a create body) already has a league setting of its own. */
export function hasLeagueSettings(row: LeagueSettingColumns): boolean {
  return (Object.keys(LEAGUE_SETTING_DEFAULTS) as (keyof typeof LEAGUE_SETTING_DEFAULTS)[]).some((k) => {
    const v = row[k];
    return v !== undefined && v !== null && v !== LEAGUE_SETTING_DEFAULTS[k];
  });
}

export interface LeagueDefaultFacts extends LeagueSettingColumns {
  type: TournamentType;
  boardCount: number | null;
  matchPointsForBye: number;
  isTestCopy?: boolean;
}

/** Whether the WTO default applies to this tournament in a season (the caller knows the season). */
export function takesLeagueDefaults(facts: LeagueDefaultFacts): boolean {
  return isLeagueDivisionType(facts.type) && facts.isTestCopy !== true && !hasLeagueSettings(facts);
}

/** The columns the default writes, and the tiebreak order (null: the table's own stays — a cup). */
export function leagueDefaultWrite(facts: LeagueDefaultFacts): {
  data: Prisma.TournamentUpdateInput & Record<string, unknown>;
  tiebreaks: ReturnType<typeof regulationTiebreakConfig> | null;
} {
  const preset = REGULATION_PRESETS[LEAGUE_DEFAULT_PRESET];
  const boards = facts.boardCount ?? 1;
  const matchPointsForBye = isValidTeamByeMatchPoints(facts.matchPointsForBye, { ...preset.settings, boardCount: boards }, boards)
    ? facts.matchPointsForBye
    : 0;
  const stored = typeof facts.leagueLineupRules === "string" ? facts.leagueLineupRules : null;
  return {
    data: {
      ...preset.settings,
      matchPointsForBye,
      leagueLineupRules: regulationLineupRulesText(LEAGUE_DEFAULT_PRESET, stored),
      leagueSquadRules: squadRulesText(preset.squadRules),
    },
    tiebreaks: hasLeagueTableZones(facts.type) ? regulationTiebreakConfig(LEAGUE_DEFAULT_PRESET) : null,
  };
}

/**
 * The create POST: the default's columns for a new team tournament of a
 * season whose body names no league setting (null: not applicable). Read by
 * the route before its `tournament.create`, so the row is written once.
 */
export function leagueDefaultCreateData(
  body: LeagueDefaultFacts,
  eventKind: string | null,
): ReturnType<typeof leagueDefaultWrite> | null {
  if (eventKind !== "LEAGUE_SEASON" || !takesLeagueDefaults(body)) return null;
  return leagueDefaultWrite(body);
}

type DefaultsClient = Pick<Prisma.TransactionClient, "tournament" | "event" | "round" | "tiebreakConfig">;

/**
 * Attach / move into a season: applies the default to the tournament when it
 * takes it (team type, no league setting, not a test copy, no round with a
 * result yet, the event a `LEAGUE_SEASON`). Runs inside the caller's
 * transaction after `eventId` is written. Returns whether it applied.
 */
export async function applyLeagueDefaultsTx(tx: DefaultsClient, tournamentId: string): Promise<boolean> {
  const row = await tx.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      type: true,
      boardCount: true,
      matchPointsForBye: true,
      isTestCopy: true,
      eventId: true,
      ...Object.fromEntries(Object.keys(LEAGUE_SETTING_DEFAULTS).map((k) => [k, true])),
    } as Prisma.TournamentSelect,
  });
  if (!row || !row.eventId) return false;
  const facts = row as unknown as LeagueDefaultFacts & { eventId: string };
  if (!takesLeagueDefaults(facts)) return false;
  const event = await tx.event.findUnique({ where: { id: facts.eventId }, select: { kind: true } });
  if (event?.kind !== "LEAGUE_SEASON") return false;
  const started = await tx.round.count({ where: { tournamentId, status: { in: ["IN_PROGRESS", "COMPLETED"] } } });
  if (started > 0) return false;
  const { data, tiebreaks } = leagueDefaultWrite(facts);
  await tx.tournament.update({ where: { id: tournamentId }, data });
  if (tiebreaks) {
    await tx.tiebreakConfig.deleteMany({ where: { tournamentId } });
    await tx.tiebreakConfig.createMany({
      data: tiebreaks.map((tb) => ({
        tournamentId,
        tiebreakType: tb.type,
        priority: tb.priority,
        parameters: (tb.parameters ?? undefined) as undefined | Record<string, boolean>,
      })),
    });
  }
  return true;
}

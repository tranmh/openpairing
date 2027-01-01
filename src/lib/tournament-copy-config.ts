/**
 * The configuration rows a copied tournament takes from its source: the
 * tiebreak order, the categories (with their prizes), the report layouts, the
 * round schedule, the forbidden pairs (remapped to the copied players) and the
 * place prizes. One writer for every surface that copies a tournament's setup:
 * the copy route (`POST /api/tournaments/[id]/copy`) and the season rollover
 * (`src/lib/league/rollover-apply.ts`, docs/plans/team-leagues.md, Phase 2),
 * so a new configuration model is copied by both or by neither.
 *
 * Takes `tx`; no audit, no backup.
 */
import type { Prisma } from "@/generated/prisma/client";

type Tx = Pick<
  Prisma.TransactionClient,
  "tiebreakConfig" | "categoryConfig" | "reportLayout" | "roundSchedule" | "forbiddenPair" | "prizeConfig"
>;

/** The configuration rows of the source, as `findUnique({ include })` reads them. */
export interface TournamentConfigSource {
  tiebreakConfigs: { tiebreakType: Prisma.TiebreakConfigCreateManyInput["tiebreakType"]; priority: number; parameters: Prisma.JsonValue | null }[];
  categoryConfigs: {
    type: Prisma.CategoryConfigCreateManyInput["type"];
    name: string;
    maxValue: number;
    minValue: number | null;
    priority: number;
    genderFilter: string | null;
    prizeAmounts: number[] | null;
  }[];
  reportLayouts: {
    name: string;
    reportType: string;
    isDefault: boolean;
    columns: Prisma.JsonValue;
    fontSize: number;
    fontFamily: string;
    linesPerPage: number;
  }[];
  roundSchedules: { roundNumber: number; dateTime: Date; graceMinutes?: number | null }[];
  forbiddenPairs: { player1Id: string; player2Id: string }[];
  prizeConfigs: { place: number; amount: Prisma.PrizeConfigCreateManyInput["amount"] }[];
}

/** `include` of the source read: the rows `copyTournamentConfigRows` copies, in their order. */
export const TOURNAMENT_CONFIG_INCLUDE = {
  tiebreakConfigs: { orderBy: { priority: "asc" } },
  categoryConfigs: { orderBy: { priority: "asc" } },
  reportLayouts: true,
  roundSchedules: { orderBy: { roundNumber: "asc" } },
  forbiddenPairs: true,
  prizeConfigs: { orderBy: { place: "asc" } },
} as const satisfies Prisma.TournamentInclude;

export interface CopyConfigOptions {
  /** Source player id → copied player id (the forbidden pairs); none copied: no pairs. */
  playerIdMap?: ReadonlyMap<string, string>;
  /**
   * The round schedule (its dates). Default true. The season rollover leaves
   * it out: last season's dates are no dates of the next one.
   */
  roundSchedules?: boolean;
}

export async function copyTournamentConfigRows(
  tx: Tx,
  source: TournamentConfigSource,
  tournamentId: string,
  options: CopyConfigOptions = {},
): Promise<void> {
  // Tiebreak configs
  if (source.tiebreakConfigs.length > 0) {
    await tx.tiebreakConfig.createMany({
      data: source.tiebreakConfigs.map((c) => ({
        tournamentId,
        tiebreakType: c.tiebreakType,
        priority: c.priority,
        parameters: (c.parameters ?? undefined) as Prisma.InputJsonValue | undefined,
      })),
    });
  }

  // Category configs
  if (source.categoryConfigs.length > 0) {
    await tx.categoryConfig.createMany({
      data: source.categoryConfigs.map((c) => ({
        tournamentId,
        type: c.type,
        name: c.name,
        maxValue: c.maxValue,
        minValue: c.minValue,
        priority: c.priority,
        genderFilter: c.genderFilter,
        // The category prizes travel with their category (D6.3).
        prizeAmounts: c.prizeAmounts ?? [],
      })),
    });
  }

  // Report layouts
  if (source.reportLayouts.length > 0) {
    await tx.reportLayout.createMany({
      data: source.reportLayouts.map((l) => ({
        tournamentId,
        name: l.name,
        reportType: l.reportType,
        isDefault: l.isDefault,
        columns: l.columns as Prisma.InputJsonValue,
        fontSize: l.fontSize,
        fontFamily: l.fontFamily,
        linesPerPage: l.linesPerPage,
      })),
    });
  }

  // Round schedules
  if (options.roundSchedules !== false && source.roundSchedules.length > 0) {
    await tx.roundSchedule.createMany({
      data: source.roundSchedules.map((s) => ({
        tournamentId,
        roundNumber: s.roundNumber,
        dateTime: s.dateTime,
        graceMinutes: s.graceMinutes,
      })),
    });
  }

  // Forbidden pairs (remap player IDs)
  const playerIdMap = options.playerIdMap;
  if (playerIdMap && source.forbiddenPairs.length > 0) {
    const remappedPairs = source.forbiddenPairs
      .map((fp) => ({
        tournamentId,
        player1Id: playerIdMap.get(fp.player1Id),
        player2Id: playerIdMap.get(fp.player2Id),
      }))
      .filter(
        (fp): fp is { tournamentId: string; player1Id: string; player2Id: string } =>
          fp.player1Id != null && fp.player2Id != null,
      );
    if (remappedPairs.length > 0) {
      await tx.forbiddenPair.createMany({ data: remappedPairs });
    }
  }

  // Prize configs
  if (source.prizeConfigs.length > 0) {
    await tx.prizeConfig.createMany({
      data: source.prizeConfigs.map((p) => ({
        tournamentId,
        place: p.place,
        amount: p.amount,
      })),
    });
  }
}

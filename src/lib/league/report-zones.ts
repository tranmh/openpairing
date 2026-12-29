/**
 * The zones of a league division's report table (team leagues; Phase 6
 * review, the open item "zones in the crosstable and the two-column
 * standings"): one rule for the standings, two-column standings and
 * crosstable reports — `showsDivisionZones` (a division's own table: not a
 * stage of a pipeline, not a group, not bracket-ranked) and slots set.
 * Undefined: no zones (no marker, no legend).
 */
import { divisionZones, hasZones, showsDivisionZones, type ZoneMark, type ZoneSlots } from "./zones";

export function reportTableZones(
  rows: readonly { teamId: string; rank: number; withdrawn?: boolean }[],
  league: ZoneSlots | null | undefined,
  table: { type: string; multiStage: boolean; bracketRanked: boolean },
): Map<string, ZoneMark> | undefined {
  if (!league || !showsDivisionZones({ ...table, grouped: false }) || !hasZones(league)) return undefined;
  const marks = divisionZones(rows, league);
  return new Map(rows.map((r, i) => [r.teamId, marks[i]]));
}

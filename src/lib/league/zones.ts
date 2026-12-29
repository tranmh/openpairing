/**
 * Promotion and relegation zones of a division's table
 * (docs/plans/team-leagues.md, Phase 2).
 *
 * The table is read in its final order (the order the standings return,
 * shared ranks adjacent). The first `promotionSlots` places go up, the last
 * `relegationSlots` places go down. A withdrawn team is relegated **in
 * addition** to the relegation places (SVW WTO § 11 (3) S. 1–2: "Zurückgezogene
 * Mannschaften gelten als Absteiger … die [darunterliegende Klasse] dann mit
 * einer Mannschaft mehr spielt"; league WTO port, phase 6) and takes no
 * promotion place: it is marked RELEGATION wherever it stands, and the
 * relegation places are counted over the active teams.
 *
 * A shared rank that straddles a zone border cannot be decided by the table
 * (a play-off or the lot decides): every row of that rank is marked with the
 * zone and `undecided: true`. The rollover planner refuses such a table
 * unless the division's play-off division decided it.
 *
 * Play-off places (Phase 2b, finding P14; Portal64's "1.5 relegated" = one
 * relegated team and one play-off place): `promotionPlayoff` makes the place
 * after the promotion places, `relegationPlayoff` the place above the
 * relegation places a play-off place — marked with its zone and
 * `playoff: true` (the PLAYOFF marker), decided by the play-off division
 * (`Tournament.playoffDivisionId`). A shared rank across a play-off border is
 * undecided as well.
 *
 * Pure: no database access.
 */
import { hasLeagueTableZones } from "@/lib/tournament-types";

export type DivisionZone = "PROMOTION" | "RELEGATION";

export interface ZoneSlots {
  promotionSlots: number | null | undefined;
  relegationSlots: number | null | undefined;
  /** One play-off place after the promotion places (a ".5" promotion count). */
  promotionPlayoff?: boolean | null;
  /** One play-off place above the relegation places (a ".5" relegation count). */
  relegationPlayoff?: boolean | null;
}

export interface ZoneRow {
  rank: number;
  withdrawn?: boolean;
}

export interface ZoneMark {
  zone: DivisionZone | null;
  /** The row's rank is shared across the zone border: the table does not decide it. */
  undecided: boolean;
  /** The PLAYOFF marker: a play-off place for `zone` (`promotionPlayoff` / `relegationPlayoff`). */
  playoff?: boolean;
}

const NONE: ZoneMark = { zone: null, undecided: false };

function slots(n: number | null | undefined): number {
  return Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0;
}

/**
 * One mark per row of `rows` (same order). Rows without a zone: `zone: null`.
 * When the promotion and relegation places overlap (a table shorter than the
 * slots), the promotion place wins.
 */
export function divisionZones(rows: readonly ZoneRow[], zoneSlots: ZoneSlots): ZoneMark[] {
  const marks: ZoneMark[] = rows.map(() => NONE);
  const promotion = slots(zoneSlots.promotionSlots);
  const relegation = slots(zoneSlots.relegationSlots);
  if (!hasZones(zoneSlots)) return marks;

  // The active rows, in table order, with their index in `rows`.
  const active: number[] = [];
  rows.forEach((row, i) => {
    if (row.withdrawn) marks[i] = { zone: "RELEGATION", undecided: false };
    else active.push(i);
  });
  // § 11 (3): the withdrawn teams come on top of the relegation places.
  const positionalRelegation = relegation;

  // The key of each position (in `active`): P promotion, PP its play-off
  // place, R relegation, RP its play-off place, "" none.
  type Key = "P" | "PP" | "" | "RP" | "R";
  const relegationStart = active.length - positionalRelegation;
  const keyAt = (pos: number): Key => {
    if (pos < promotion) return "P";
    if (zoneSlots.promotionPlayoff && pos === promotion) return "PP";
    if (pos >= relegationStart) return "R";
    if (zoneSlots.relegationPlayoff && pos === relegationStart - 1) return "RP";
    return "";
  };
  const MARK: Record<Key, ZoneMark> = {
    P: { zone: "PROMOTION", undecided: false },
    PP: { zone: "PROMOTION", undecided: false, playoff: true },
    "": NONE,
    RP: { zone: "RELEGATION", undecided: false, playoff: true },
    R: { zone: "RELEGATION", undecided: false },
  };
  const keys = active.map((_, pos) => keyAt(pos));
  for (let pos = 0; pos < active.length; pos++) marks[active[pos]] = MARK[keys[pos]];

  // A rank group (adjacent active rows of one rank) spanning a border: every
  // row of it is undecided for the zone some of its rows reached.
  let start = 0;
  while (start < active.length) {
    let end = start;
    while (end + 1 < active.length && rows[active[end + 1]].rank === rows[active[start]].rank) end++;
    const groupKeys = new Set(keys.slice(start, end + 1));
    if (groupKeys.size > 1) {
      // Promotion straddled first (a group reaching both borders is undecided
      // for promotion: the higher stake); a group reaching only a play-off
      // place is undecided for that play-off place.
      const mark: ZoneMark = groupKeys.has("P")
        ? { zone: "PROMOTION", undecided: true }
        : groupKeys.has("PP")
          ? { zone: "PROMOTION", undecided: true, playoff: true }
          : groupKeys.has("R")
            ? { zone: "RELEGATION", undecided: true }
            : { zone: "RELEGATION", undecided: true, playoff: true };
      for (let pos = start; pos <= end; pos++) marks[active[pos]] = mark;
    }
    start = end + 1;
  }
  return marks;
}

/** Whether the table has a zone at all (promotion or relegation slots set). */
export function hasZones(zoneSlots: ZoneSlots): boolean {
  return (
    slots(zoneSlots.promotionSlots) > 0 ||
    slots(zoneSlots.relegationSlots) > 0 ||
    zoneSlots.promotionPlayoff === true ||
    zoneSlots.relegationPlayoff === true
  );
}

/**
 * Whether a standings table shows the zones — one predicate for the
 * dashboard, the public page and the kiosk: a division's own league table (a
 * team score table, `hasLeagueTableZones`: not a cup), as one table ranked by
 * points — not one stage of a multi-stage pipeline (`multiStage`: the table on
 * show is a stage's, the season's result is the pipeline's final ranking),
 * not one group of a grouped stage, not a table ranked by a bracket.
 */
export function showsDivisionZones(table: {
  type: string;
  multiStage: boolean;
  grouped: boolean;
  bracketRanked: boolean;
}): boolean {
  return hasLeagueTableZones(table.type) && !table.multiStage && !table.grouped && !table.bracketRanked;
}

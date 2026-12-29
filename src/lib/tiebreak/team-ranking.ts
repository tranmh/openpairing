import type { TiebreakType } from "@/generated/prisma/client";
import { teamTiebreakRegistry } from "./team-registry";
import { isDirectEncounterBerlin } from "./team-berlin";
import { TIEBREAK_ABBREVIATIONS } from "./types";
import { teamScoringRule } from "@/lib/team/bye-points";
import type { TeamContext, TeamData, TeamStandingsResult, TeamStandingsRow } from "./team-types";
import {
  compareStandingsBy,
  groupByCurrentValuesBy,
  tiedOnCurrentValuesBy,
} from "./standings-compare";

/** One entry of the tiebreak order, as `TiebreakConfig` stores it (priority order). */
export interface TeamTiebreakConfigInput {
  tiebreakType: TiebreakType;
  parameters?: unknown;
}

/** A team's point deduction in effect for the table (`TeamPenalty`, Phase 2b, finding P5). */
export interface TeamPenaltyInput {
  teamId: string;
  matchPoints: number;
  boardPoints: number;
}

/**
 * The league regulation options of a division's table (docs/plans/team-leagues.md,
 * Phase 2b). All absent: the ranking as before.
 */
export interface TeamRankingOptions {
  /** Point deductions in effect for this table (already limited to its round). */
  penalties?: readonly TeamPenaltyInput[];
  /**
   * Withdrawn teams rank below every active team, whatever their points
   * (`Tournament.leagueWithdrawnLast`; SBL TO 15.3, SVW WTO § 8 (3); P6).
   */
  withdrawnLast?: boolean;
  /**
   * The SVW WTO § 15 (6) / (7) deduction (`Tournament.leagueForfeitDeduction`,
   * finding P8 / F4): set only for the final table. `deductible` = per team,
   * the board points it may lose (per match won because the opponent did not
   * come: its board points above max(boards / 2 + ½, the points actually
   * played), `forfeitDeductibleBoardPoints`); `borders` = the places after
   * which title, promotion or relegation is decided (1 = between the first
   * and the second team; counted over the active teams).
   */
  forfeitDeduction?: {
    deductible: ReadonlyMap<string, number>;
    borders: readonly number[];
  } | null;
}

/**
 * The pure ranking of {@link calculateTeamStandings}: match points first, then
 * the configured tiebreak chain (`tiebreakConfigs` in priority order), shared
 * ranks for teams level on every value. No database access — the real-season
 * differential harness (`__tests__/league-real-seasons.test.ts`) replays
 * published league seasons through it.
 *
 * The league options (`options`): penalties come off the team's totals; with
 * `withdrawnLast` the active and the withdrawn teams are ranked apart (the
 * withdrawn below, ranks continued); the § 15 (6) deduction is applied to the
 * ranked table and the table ranked again.
 */
export function rankTeamStandings(
  ctx: TeamContext,
  teams: readonly TeamData[],
  tiebreakConfigs: readonly TeamTiebreakConfigInput[],
  options: TeamRankingOptions = {},
): TeamStandingsResult {
  const penalties = new Map<string, { matchPoints: number; boardPoints: number }>();
  for (const p of options.penalties ?? []) {
    const sum = penalties.get(p.teamId) ?? { matchPoints: 0, boardPoints: 0 };
    penalties.set(p.teamId, { matchPoints: sum.matchPoints + p.matchPoints, boardPoints: sum.boardPoints + p.boardPoints });
  }
  // Under GAME_POINTS_1_HALF_0 a match is worth its board points: the
  // primary score IS the board points, so a board-point deduction lowers it
  // too (review finding 17); a match-point deduction has nothing to come off
  // there (the penalty routes refuse one; a stored one is ignored).
  const boardPointsPrimary = teamScoringRule(ctx.tournament).values === null;
  const adjustment = new Map<string, { matchPoints: number; gamePoints: number }>();
  for (const [teamId, p] of penalties) {
    adjustment.set(teamId, {
      matchPoints: boardPointsPrimary ? -p.boardPoints : -p.matchPoints,
      gamePoints: -p.boardPoints,
    });
  }

  let result = rankWith(withAdjustment(ctx, adjustment), teams, tiebreakConfigs, options.withdrawnLast === true, penalties);

  const deduction = options.forfeitDeduction;
  if (deduction && deduction.deductible.size > 0) {
    const deducted = forfeitDeductions(result.rows, deduction.deductible, deduction.borders);
    if (deducted.size > 0) {
      for (const [teamId, bp] of deducted) {
        const a = adjustment.get(teamId) ?? { matchPoints: 0, gamePoints: 0 };
        adjustment.set(teamId, { matchPoints: a.matchPoints, gamePoints: a.gamePoints - bp });
      }
      result = rankWith(withAdjustment(ctx, adjustment), teams, tiebreakConfigs, options.withdrawnLast === true, penalties);
      for (const row of result.rows) {
        const bp = deducted.get(row.teamId);
        if (bp) row.forfeitDeduction = bp;
      }
    }
  }
  return result;
}

function withAdjustment(
  ctx: TeamContext,
  adjustment: ReadonlyMap<string, { matchPoints: number; gamePoints: number }>,
): TeamContext {
  return adjustment.size > 0 ? { ...ctx, totalsAdjustment: adjustment } : ctx;
}

function rankWith(
  ctx: TeamContext,
  teams: readonly TeamData[],
  tiebreakConfigs: readonly TeamTiebreakConfigInput[],
  withdrawnLast: boolean,
  penalties: ReadonlyMap<string, { matchPoints: number; boardPoints: number }>,
): TeamStandingsResult {
  const adjust = ctx.totalsAdjustment;
  const standings: TeamStandingsRow[] = teams.map((t) => {
    const penalty = penalties.get(t.id);
    return {
      rank: 0,
      teamId: t.id,
      name: t.name,
      shortName: t.shortName,
      averageRating: t.averageRating,
      startingRank: t.startingRank,
      matchPoints: (ctx.teamMatchPoints.get(t.id) ?? 0) + (adjust?.get(t.id)?.matchPoints ?? 0),
      gamePoints: (ctx.teamGamePoints.get(t.id) ?? 0) + (adjust?.get(t.id)?.gamePoints ?? 0),
      tiebreaks: [],
      ...(t.withdrawn ? { withdrawn: true } : {}),
      ...(penalty ? { penalty: { ...penalty } } : {}),
    };
  });

  const tiebreakColumns: { type: TiebreakType; abbreviation: string }[] = [];
  for (const config of tiebreakConfigs) {
    if (!teamTiebreakRegistry[config.tiebreakType]) continue;
    tiebreakColumns.push({
      type: config.tiebreakType,
      abbreviation: TIEBREAK_ABBREVIATIONS[config.tiebreakType] ?? config.tiebreakType,
    });
  }

  // Ranked apart (withdrawn last): each part through the whole chain, tie
  // groups never mixing the two; ranks continue below the active teams.
  const parts = withdrawnLast
    ? [standings.filter((r) => !r.withdrawn), standings.filter((r) => r.withdrawn)]
    : [standings];
  const rows: TeamStandingsRow[] = [];
  for (const part of parts) {
    const ranked = rankPart(ctx, part, tiebreakConfigs);
    const offset = rows.length;
    for (const row of ranked) row.rank += offset;
    rows.push(...ranked);
  }
  return { rows, tiebreakColumns };
}

function rankPart(
  ctx: TeamContext,
  standings: TeamStandingsRow[],
  tiebreakConfigs: readonly TeamTiebreakConfigInput[],
): TeamStandingsRow[] {
  standings.sort(compareTeamStandings);

  for (const config of tiebreakConfigs) {
    const fn = teamTiebreakRegistry[config.tiebreakType];
    if (!fn) continue;

    const params = (config.parameters as Record<string, unknown>) ?? {};

    // The tie group: the direct encounter (C.07 or the SVW mini-table), and
    // the Berlin count of the direct encounters (TEAM_BERLIN without
    // `allMatches`: SVW WTO § 15 (2), finding F5).
    if (
      config.tiebreakType === "TEAM_DIRECT_ENCOUNTER" ||
      (config.tiebreakType === "TEAM_BERLIN" && isDirectEncounterBerlin(params))
    ) {
      const groups = groupByCurrentValues(standings);
      for (const group of groups) {
        const groupTeamIds = group.map((s) => s.teamId);
        for (const row of group) {
          const value = fn(ctx, row.teamId, { ...params, groupTeamIds });
          row.tiebreaks.push({ type: config.tiebreakType, value });
        }
      }
    } else {
      for (const row of standings) {
        const value = fn(ctx, row.teamId, params);
        row.tiebreaks.push({ type: config.tiebreakType, value });
      }
    }

    standings.sort(compareTeamStandings);
  }

  // Assign ranks (tied teams share same rank)
  for (let i = 0; i < standings.length; i++) {
    if (i === 0) {
      standings[i].rank = 1;
    } else if (tiedOnCurrentValues(standings[i - 1], standings[i])) {
      standings[i].rank = standings[i - 1].rank;
    } else {
      standings[i].rank = i + 1;
    }
  }
  return standings;
}

/**
 * SVW WTO § 15 (6): board points deducted from wins by forfeit "wenn es sich
 * um Titel, Auf- oder Abstieg handelt und Mannschaften dadurch nach
 * Brettpunkten gleichziehen können". For each border (title, promotion,
 * relegation, `decidingBorders`) between two active teams level on match
 * points: every team of that match-point group above the border that is
 * ahead of the group's best team below it on board points (the most board
 * points, whatever the chain's order) loses exactly the board points that
 * bring it level with that team (then the next criteria decide, finding F4)
 * — only when its deductible board points reach that far ("gleichziehen
 * können"); otherwise nothing. Pure; the
 * table is ranked again afterwards. Returns team → board points deducted.
 */
export function forfeitDeductions(
  rows: readonly TeamStandingsRow[],
  deductible: ReadonlyMap<string, number>,
  borders: readonly number[],
): Map<string, number> {
  const active = rows.filter((r) => !r.withdrawn);
  const left = new Map(deductible);
  const deducted = new Map<string, number>();
  const bp = (r: TeamStandingsRow) => r.gamePoints - (deducted.get(r.teamId) ?? 0);
  for (const border of [...new Set(borders)].sort((a, b) => a - b)) {
    if (border < 1 || border >= active.length) continue;
    const above = active[border - 1];
    const below = active[border];
    if (above.matchPoints !== below.matchPoints) continue;
    const mp = above.matchPoints;
    const group = active.filter((r) => r.matchPoints === mp);
    const groupAbove = group.filter((r) => active.indexOf(r) < border);
    // The best team below the border on board points (Phase 2b review
    // finding 10): the chain need not rank by board points first.
    const target = Math.max(...group.filter((r) => active.indexOf(r) >= border).map(bp));
    for (const row of groupAbove) {
      const gap = bp(row) - target;
      const can = left.get(row.teamId) ?? 0;
      // "wenn … Mannschaften dadurch nach Brettpunkten gleichziehen können":
      // only a deduction that brings the team level applies, and only so far.
      if (gap <= 0 || can < gap) continue;
      const d = gap;
      deducted.set(row.teamId, (deducted.get(row.teamId) ?? 0) + d);
      left.set(row.teamId, can - d);
    }
  }
  return deducted;
}

// Team standings comparison (matchPoints + tiebreaks + startingRank
// fallback). The generic implementation lives in `standings-compare.ts` —
// shared with `calculator.ts` and `wam/standings.ts` (both keyed on `score`);
// keep these three consumers in sync only via that shared module, never by
// hand.
const compareTeamStandings = compareStandingsBy<TeamStandingsRow>(
  (r) => r.matchPoints,
);

/**
 * True tie test: match points + already-computed tiebreak values ONLY.
 * Unlike compareTeamStandings, this has no startingRank fallback — starting
 * ranks are unique, so including them would make every team "distinct" and
 * break tie-group formation (TEAM_DIRECT_ENCOUNTER) and shared-rank assignment.
 */
const tiedOnCurrentValues = tiedOnCurrentValuesBy<TeamStandingsRow>(
  (r) => r.matchPoints,
);

const groupByCurrentValues = groupByCurrentValuesBy<TeamStandingsRow>(
  (r) => r.matchPoints,
);

import { generateRoundRobinSchedule } from "@/lib/pairing/round-robin";
import { StageError } from "./types";

/**
 * Grouped round-robin schedule (docs/plans/multi-stage-pipeline.md §Stage
 * orchestration: "RR/groups → src/lib/pairing/round-robin.ts Berger per
 * StageGroup").
 *
 * A grouped stage's round *n* is the UNION of every group's Berger round *n*.
 * Consequences, all deliberate:
 *
 *  - **Round count** = the LARGEST group's Berger length. A smaller group simply
 *    contributes no pairings to the tail rounds; it does not get filler byes,
 *    which would hand its entrants free points (`pointsForBye`) for rounds that
 *    were never part of its schedule.
 *  - **Colors and board order come from Berger**, per group, untouched: this
 *    module only concatenates. That keeps a one-group "grouped" stage identical
 *    to a plain round-robin and makes the color balance provably the same as the
 *    single-group generator's.
 *  - **Board numbers are the caller's job**: it assigns them 1..N over the
 *    returned pairing order (groups by `groupIndex`, then Berger order), because
 *    board numbering is a `Pairing` / `TeamPairing` concern.
 *
 * Pure: no DB, no Prisma, and no global round numbers — `stageRoundNumber` is
 * 1-based *within the stage*, and the rounds route offsets it onto the
 * tournament's continuous global numbering (plan §Architecture decisions 3).
 */

/**
 * Cycles a grouped round-robin stage plays.
 *
 * `Stage.config.doubleRound` (the per-stage flag from
 * src/lib/validations/stage.ts) wins when it is set; otherwise the tournament's
 * own `replays` applies, so a classic double round-robin keeps working and a
 * pipeline can nevertheless run a single-cycle group stage inside a tournament
 * configured for replays. Read defensively off raw JSON — a Phase-1 backfilled
 * `config` is `{}`.
 */
export function stageCyclesFromConfig(
  config: unknown,
  tournamentReplays: number | null | undefined,
): number {
  if (config && typeof config === "object" && !Array.isArray(config)) {
    const doubleRound = (config as Record<string, unknown>).doubleRound;
    if (doubleRound === true) return 2;
    if (doubleRound === false) return 1;
  }
  const replays = tournamentReplays ?? 1;
  return Number.isInteger(replays) && replays >= 1 && replays <= 4 ? replays : 1;
}

export interface GroupEntrants {
  /** `StageGroup.index`. */
  groupIndex: number;
  /** Entrant ids (playerIds or teamIds) in seed order inside the group. */
  entrantIds: string[];
}

export interface GroupedPairing {
  groupIndex: number;
  /** Entrant playing White / at home. Never null. */
  whiteId: string;
  /** `null` = bye: the White entrant sits this round out (odd group size). */
  blackId: string | null;
}

export interface GroupedRound {
  /** 1-based round number INSIDE the stage. */
  stageRoundNumber: number;
  pairings: GroupedPairing[];
}

/**
 * Berger schedule for one group, as position pairs (1-based, 0 = bye).
 *
 * `generateRoundRobinSchedule` requires at least 3 entrants — the circle method
 * has nothing to rotate below that — so a two-entrant group is handled here: one
 * game per cycle, colors mirrored on even cycles exactly like the generator does
 * for larger fields. Two-entrant groups are legitimate (a 4-player field split in
 * two, a 8-team field in four groups), and erroring out on them would make the
 * builder reject a valid, if small, pipeline.
 */
function positionScheduleForGroup(
  size: number,
  cycles: number,
  groupIndex: number,
): Array<Array<{ home: number; away: number }>> {
  if (size < 2) {
    throw new StageError(
      "GROUP_TOO_SMALL",
      `Group ${groupIndex} has ${size} entrant(s) — a round-robin group needs at least 2`,
      { details: { groupIndex, size } },
    );
  }

  if (size === 2) {
    return Array.from({ length: cycles }, (_, cycle) =>
      cycle % 2 === 1 ? [{ home: 2, away: 1 }] : [{ home: 1, away: 2 }],
    );
  }

  return generateRoundRobinSchedule(size, cycles).map((round) => round.pairings);
}

export function buildGroupedRoundRobinSchedule(
  groups: GroupEntrants[],
  cycles: number = 1,
): GroupedRound[] {
  if (!Number.isInteger(cycles) || cycles < 1 || cycles > 4) {
    throw new Error(`buildGroupedRoundRobinSchedule: cycles must be an integer 1..4, got ${cycles}`);
  }
  if (groups.length === 0) {
    throw new StageError(
      "GROUP_TOO_SMALL",
      "A grouped round-robin stage needs at least one group",
      { details: { groupCount: 0 } },
    );
  }

  const ordered = [...groups].sort((a, b) => a.groupIndex - b.groupIndex);

  const perGroup = ordered.map((group) => ({
    group,
    rounds: positionScheduleForGroup(group.entrantIds.length, cycles, group.groupIndex),
  }));

  const totalRounds = Math.max(...perGroup.map((g) => g.rounds.length));

  const schedule: GroupedRound[] = [];
  for (let r = 0; r < totalRounds; r++) {
    const pairings: GroupedPairing[] = [];
    for (const { group, rounds } of perGroup) {
      const round = rounds[r];
      if (!round) continue; // smaller group: its schedule is already exhausted
      for (const pair of round) {
        // Position 0 is the virtual bye entrant of an odd-sized group. Report the
        // real entrant as White with no opponent, which is the shape the rounds
        // route already persists for a round-robin bye.
        if (pair.home === 0 || pair.away === 0) {
          const realPosition = pair.home === 0 ? pair.away : pair.home;
          pairings.push({
            groupIndex: group.groupIndex,
            whiteId: group.entrantIds[realPosition - 1],
            blackId: null,
          });
          continue;
        }
        pairings.push({
          groupIndex: group.groupIndex,
          whiteId: group.entrantIds[pair.home - 1],
          blackId: group.entrantIds[pair.away - 1],
        });
      }
    }
    schedule.push({ stageRoundNumber: r + 1, pairings });
  }

  return schedule;
}

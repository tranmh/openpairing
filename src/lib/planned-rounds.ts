/**
 * How many rounds a tournament will have, before its first round is paired:
 * a round robin's cycles times the rounds of one, the largest group of a WAM,
 * a knockout's bracket. Null where the director sets the number (Swiss, a
 * round robin paired by hand) or it depends on the results (double
 * elimination). Pure.
 */
import { nextPowerOf2 } from "@/lib/knockout/bracket";
import { getRoundRobinRoundCount } from "@/lib/pairing/round-robin";
import { isKnockoutSystem, isRoundRobinSystem, isSystem } from "@/lib/tournament-types";
import { isGroupKnockout } from "@/lib/wam/game-form";

export interface PlannedRoundsConfig {
  type: string;
  rrMode?: string | null;
  replays?: number | null;
  wamGameForm?: string | null;
  koBracketFormat?: string | null;
}

export interface PlannedRounds {
  rounds: number;
  /** A round robin's cycles; 1 elsewhere. */
  cycles: number;
}

/** `sizes`: the entrants of each group, one entry for a field without groups. */
export function plannedRounds(config: PlannedRoundsConfig, sizes: readonly number[]): PlannedRounds | null {
  const largest = Math.max(0, ...sizes);
  if (largest < 2) return null;
  if (isSystem(config.type, "WAM")) return { rounds: wamRounds(config, largest), cycles: 1 };
  if (isRoundRobinSystem(config.type)) {
    if ((config.rrMode ?? "standard") !== "standard") return null;
    const cycles = config.replays ?? 1;
    return { rounds: getRoundRobinRoundCount(largest, cycles), cycles };
  }
  if (isKnockoutSystem(config.type) && config.koBracketFormat !== "DOUBLE_ELIMINATION") return { rounds: Math.log2(nextPowerOf2(largest)), cycles: 1 };
  return null;
}

/** The rounds of a WAM group of `size` players. */
export function wamRounds(config: Pick<PlannedRoundsConfig, "type" | "wamGameForm">, size: number): number {
  return isGroupKnockout(config) ? Math.log2(nextPowerOf2(size)) : getRoundRobinRoundCount(size);
}

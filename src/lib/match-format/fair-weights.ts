/**
 * "Automatically fair": every format decides the same share of the points.
 * The most games of any format divided by the games of a format is the weight
 * of each of its games: 1 rapid and 2 blitz games → ×2 and ×1. Pure.
 */
import type { TimeControlType } from "@/generated/prisma/client";
import { roundPoints } from "./sections";

export interface FairShare {
  format: TimeControlType;
  /** Games (or rounds) of the format in all sections together. */
  count: number;
  weight: number;
}

/** The weight of every format, in the order they are played. */
export function fairShares(sections: readonly { format: TimeControlType; count: number }[]): FairShare[] {
  const counts = new Map<TimeControlType, number>();
  for (const s of sections) counts.set(s.format, (counts.get(s.format) ?? 0) + s.count);
  const most = Math.max(0, ...counts.values());
  // Three decimals, as the weight fields keep them.
  return [...counts].map(([format, count]) => ({ format, count, weight: roundPoints(Math.round((most / count) * 1000) / 1000) }));
}

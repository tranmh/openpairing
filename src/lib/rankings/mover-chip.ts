import { db } from "@/lib/db";
import { isSubjectOptedOut } from "@/lib/public/consent-filter";
import {
  MOVERS_DEFAULT_WINDOW,
  moverWindowStart,
  resolveBaselineRating,
  type MoverWindowDays,
} from "./movers";
import type { RankingType } from "./ranking-types";

/**
 * "🔥 +87 / 30 Tage" profile chip — the player-page view of the biggest-movers
 * board. Shown ONLY for gains: a chip is hype, and a public "−87" badge on
 * someone's profile would be shame, not information (the leaderboard's
 * Absteiger tab remains available for people who look for it).
 *
 * Identity + cost: one bounded query per rating key (pkz → DWZ, fideId →
 * FIDE_STANDARD), `take: MOVER_CHIP_MAX_ROWS` most-recent snapshots each, ridden
 * off the existing RatingHistorySnapshot(type, subjectKey, observedAt) unique
 * index. 60 rows is far more than a 30-day window can hold (DWZ recalculates
 * weekly at most), so the truncation can never change the answer. The delta
 * itself is computed by the pure `computeMoverDelta` using the SAME baseline rule
 * as the leaderboard (`resolveBaselineRating`), so chip and board never disagree.
 */

export const MOVER_CHIP_WINDOW_DAYS: MoverWindowDays = MOVERS_DEFAULT_WINDOW;
/** Minimum gain that earns a chip. Below this it is list noise, not a story. */
export const MOVER_CHIP_MIN_DELTA = 30;
/** Per-type row cap for the chip query — bounded memory, never a full history. */
export const MOVER_CHIP_MAX_ROWS = 60;

export interface MoverChipData {
  /** The gain in rating points (always >= MOVER_CHIP_MIN_DELTA). */
  delta: number;
  windowDays: MoverWindowDays;
  /** Which rating the gain is in. */
  type: RankingType;
  currentRating: number;
  previousRating: number;
  /** Deep link to the movers board for that rating type. */
  href: string;
}

export interface MoverSnapshot {
  rating: number;
  observedAt: Date;
}

export interface MoverDelta {
  currentRating: number;
  previousRating: number;
  delta: number;
}

/**
 * Delta of a single subject's snapshot series over the window, or null when the
 * subject did not move inside it / has no usable baseline (same rule as the
 * leaderboard — see movers.ts). Input order does not matter.
 */
export function computeMoverDelta(
  snapshots: MoverSnapshot[],
  windowStart: Date,
): MoverDelta | null {
  const sorted = [...snapshots].sort(
    (a, b) => a.observedAt.getTime() - b.observedAt.getTime(),
  );
  const inWindow = sorted.filter(
    (s) => s.observedAt.getTime() >= windowStart.getTime(),
  );
  // No snapshot inside the window = the rating did not change → not a mover.
  if (inWindow.length === 0) return null;

  const before = sorted.filter(
    (s) => s.observedAt.getTime() < windowStart.getTime(),
  );
  const currentRating = inWindow[inWindow.length - 1].rating;
  const previousRating = resolveBaselineRating({
    ratingBeforeWindow: before.length ? before[before.length - 1].rating : null,
    inWindowCount: inWindow.length,
    firstInWindowRating: inWindow[0].rating,
  });
  if (previousRating === null) return null;
  // Rating 0 = "no rating in that list", not a movement endpoint.
  if (currentRating <= 0 || previousRating <= 0) return null;

  return { currentRating, previousRating, delta: currentRating - previousRating };
}

/** The chip candidates in priority order: DWZ first (the profile is DWZ-centric). */
export function moverChipCandidates(keys: {
  pkz: string | null;
  fideId: string | null;
}): { type: RankingType; subjectKey: string }[] {
  const candidates: { type: RankingType; subjectKey: string }[] = [];
  if (keys.pkz) candidates.push({ type: "DWZ", subjectKey: keys.pkz.trim() });
  if (keys.fideId) {
    candidates.push({ type: "FIDE_STANDARD", subjectKey: keys.fideId.trim() });
  }
  return candidates;
}

/**
 * Pick the chip from the per-type deltas: the biggest qualifying GAIN, ties
 * going to the earlier candidate (DWZ). Returns null when no type reaches
 * MOVER_CHIP_MIN_DELTA. Pure — the threshold boundary is unit-tested here.
 */
export function pickMoverChip(
  evaluated: { type: RankingType; delta: MoverDelta | null }[],
  windowDays: MoverWindowDays = MOVER_CHIP_WINDOW_DAYS,
  minDelta: number = MOVER_CHIP_MIN_DELTA,
): MoverChipData | null {
  let best: MoverChipData | null = null;
  for (const { type, delta } of evaluated) {
    if (!delta || delta.delta < minDelta) continue;
    if (best !== null && delta.delta <= best.delta) continue;
    best = {
      delta: delta.delta,
      windowDays,
      type,
      currentRating: delta.currentRating,
      previousRating: delta.previousRating,
      href:
        type === "DWZ"
          ? "/public/players/movers"
          : `/public/players/movers?type=${type}`,
    };
  }
  return best;
}

export async function loadMoverChip(
  keys: { pkz: string | null; fideId: string | null },
  now: Date = new Date(),
): Promise<MoverChipData | null> {
  const candidates = moverChipCandidates(keys);
  if (candidates.length === 0) return null;

  const windowStart = moverWindowStart(MOVER_CHIP_WINDOW_DAYS, now);
  const evaluated = await Promise.all(
    candidates.map(async ({ type, subjectKey }) => {
      const rows = await db.ratingHistorySnapshot.findMany({
        where: { type, subjectKey },
        orderBy: { observedAt: "desc" },
        take: MOVER_CHIP_MAX_ROWS,
        select: { rating: true, observedAt: true },
      });
      return { type, delta: computeMoverDelta(rows, windowStart) };
    }),
  );

  const chip = pickMoverChip(evaluated);
  if (!chip) return null;

  // Privacy: the snapshot change-log is keyed by pkz / fideId and knows nothing
  // about PlayerProfile.consent, so an erased player would still get a chip.
  // Checked last — the extra query is paid only when a chip would actually
  // render, which is rare (a ≥ 30-point gain inside 30 days).
  if (await isSubjectOptedOut({ pkz: keys.pkz, fideId: keys.fideId })) {
    return null;
  }
  return chip;
}

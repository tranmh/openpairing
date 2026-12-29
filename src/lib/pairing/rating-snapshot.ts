import type { Prisma, PrismaClient, SortingDisplay } from "@/generated/prisma/client";
import { getPlayerRating } from "./converter";

export interface PlayerRatingFields {
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
}

/**
 * Resolve the rating that pairing, tiebreak, and standings calculations should
 * use for a player. When the tournament-start snapshot holds a real (>0)
 * value, it wins; when NULL (pre-R1 / legacy) or 0 (unset sentinel — the
 * player had no rating at the freeze point) the live rating field is read.
 *
 * The "0 = unset" rule lets a player whose rating becomes known mid-event
 * (e.g. previously unrated, later assigned a DWZ) be paired without the
 * frozen-at-0 snapshot blocking pairing forever. National (DWZ) and
 * international (Elo) are resolved independently.
 */
/**
 * Resolve a single frozen start-rating against the live rating.
 *
 * A start-rating of 0 means "no rating" — the freeze only engages once Start
 * is a real (>0) value (see [[effectiveRating]] / [[snapshotTournamentRatings]]).
 * `??` would wrongly keep 0 because it only falls back on null/undefined; this
 * helper falls back on 0 as well. Without it, a player frozen at 0 who later
 * gains a real DWZ feeds ratingOld=0 into the DWZ calculator, which takes the
 * unrated first-DWZ performance path and produces a bogus ~+501 / 2031 result
 * instead of a realistic delta.
 */
export function resolveStartRating(start: number | null, live: number): number {
  return start && start > 0 ? start : live;
}

export function effectiveRating(
  player: PlayerRatingFields,
  sortingDisplay: SortingDisplay,
): number {
  const natStart = player.ratingNationalAtStart;
  const intStart = player.ratingInternationalAtStart;
  const nat = natStart != null && natStart > 0 ? natStart : player.ratingNational;
  const int = intStart != null && intStart > 0 ? intStart : player.ratingInternational;
  return getPlayerRating(nat, int, sortingDisplay);
}

/**
 * Decide which atStart columns a live-rating update should also write.
 *
 * Policy: the Start value is frozen once it holds a real (>0) rating, but
 * may be initialized "once" when it is currently NULL or 0 (unset). On any
 * update where the new live rating > 0 and the current atStart is unset,
 * also write atStart = live so the freeze locks in. National (DWZ) and
 * international (Elo) are evaluated independently.
 *
 * Returns the partial set of atStart writes to merge into the update
 * payload. Returns an empty object when nothing needs to change.
 */
export function syncAtStartOnUpdate(
  existing: {
    ratingNationalAtStart: number | null;
    ratingInternationalAtStart: number | null;
  },
  next: { ratingNational: number; ratingInternational: number },
): {
  ratingNationalAtStart?: number;
  ratingInternationalAtStart?: number;
} {
  const writes: {
    ratingNationalAtStart?: number;
    ratingInternationalAtStart?: number;
  } = {};
  const natUnset =
    existing.ratingNationalAtStart == null || existing.ratingNationalAtStart === 0;
  if (natUnset && next.ratingNational > 0) {
    writes.ratingNationalAtStart = next.ratingNational;
  }
  const intUnset =
    existing.ratingInternationalAtStart == null ||
    existing.ratingInternationalAtStart === 0;
  if (intUnset && next.ratingInternational > 0) {
    writes.ratingInternationalAtStart = next.ratingInternational;
  }
  return writes;
}

type ExecutorWithExecuteRaw = Pick<PrismaClient, "$executeRaw"> | Prisma.TransactionClient;

/**
 * Copy live ratings into the tournament-start snapshot for every player in a
 * tournament. Called once when round 1 is generated (or re-generated after R1
 * deletion). Per-field guarded: a column is only copied when its live value
 * is > 0, so truly unrated players keep atStart NULL and can be initialized
 * later via [[syncAtStartOnUpdate]] when their rating becomes known.
 *
 * Uses raw SQL because Prisma `updateMany` cannot reference another column on
 * the same row in its data payload.
 */
export async function snapshotTournamentRatings(
  tx: ExecutorWithExecuteRaw,
  tournamentId: string,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE "Player"
       SET "ratingNationalAtStart"      = CASE WHEN "ratingNational"      > 0 THEN "ratingNational"      ELSE "ratingNationalAtStart"      END,
           "ratingInternationalAtStart" = CASE WHEN "ratingInternational" > 0 THEN "ratingInternational" ELSE "ratingInternationalAtStart" END
     WHERE "tournamentId" = ${tournamentId}
  `;
}

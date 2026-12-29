import { db } from "@/lib/db";
import { parsePlayerProfileKey } from "@/lib/profile/key";
import {
  BADGE_RATING_TYPES,
  defaultBadgeRatingParam,
  type BadgeRatingParam,
} from "@/lib/public/player-badge";

/**
 * Data loader for the embeddable rating badge (`…/badge.svg`).
 *
 * Deliberately *not* built on `resolvePlayerProfile()`: that resolver
 * aggregates every tournament a player ever entered, which is far too much work
 * for an endpoint that clubs hotlink from their front pages. This one runs a
 * fixed set of small, index-backed queries:
 *
 *   1. `PlayerProfile` by publicSlug (consent = OPT_IN) and then, only if that
 *      misses, by exact profileKey — two unique-index lookups, in the same
 *      priority order the public profile page resolves with (a publicSlug is a
 *      *published* handle, so it counts only for a profile that opted in; a
 *      profileKey is the identity itself and resolves regardless, which is what
 *      makes the opt-out check below bite). Supplies the display name and,
 *      crucially, the opt-out flag.
 *   2. `RatingListEntry` for the identity — a handful of rows (one per rating
 *      list the person appears on).
 *   3. `RatingHistorySnapshot` — one row (the newest snapshot at or before the
 *      12-month cutoff), served by the `@@unique([type, subjectKey, observedAt])`
 *      index. Skipped entirely when `trend` is off or there is no rating.
 *
 * Privacy: mirrors `resolvePlayerProfile`'s opt-out rule — an explicit
 * `consent = OPT_OUT` (which the erasure cron sets) means "no surface at all",
 * so the loader returns null and the route 404s. Everything it does surface is
 * public reference data (imported DWZ / FIDE lists) or a name the player
 * published themselves by opting in.
 */

export interface PlayerBadgeData {
  /** Name to print on the badge. */
  name: string;
  /** Current rating of the requested type; null → the badge shows "–". */
  rating: number | null;
  /** Rating change vs. ~12 months ago; null when unknown. */
  delta: number | null;
  /**
   * The rating type the numbers above are for — the caller's `ratingParam` when
   * it stated one, else the default derived from the RESOLVED identity. Use it
   * (not the request param) to label the badge.
   */
  ratingParam: BadgeRatingParam;
}

export interface PlayerBadgeQuery {
  /** Public slug or profile key from the URL. */
  slugOrId: string;
  /**
   * Which rating to show, or null/undefined when the request did not say. In
   * that case the default is derived from the resolved profile key rather than
   * from the URL segment: a canonical profile reached by a vanity publicSlug
   * ("magnus-c") parses as no key at all and would otherwise always default to
   * DWZ, even for a FIDE-only player.
   */
  ratingParam?: BadgeRatingParam | null;
  /** Whether to compute the 12-month trend. */
  trend: boolean;
  /** Injectable clock for tests. */
  now?: Date;
}

/**
 * `RatingListEntry` where-clause for a profile key. Intentionally a local copy
 * of the (non-exported) helper in `resolve-player-profile.ts` — that file is
 * owned elsewhere; keep the two in sync if the key scheme ever changes.
 * Returns null for keys that never appear in rating lists (email hashes) and
 * for slugs that are not profile keys at all.
 */
function ratingListWhereForKey(profileKey: string): Record<string, unknown> | null {
  const parsed = parsePlayerProfileKey(profileKey);
  if (!parsed) return null;
  if (parsed.type === "fide") return { fideId: parsed.fideId };
  if (parsed.type === "dsb") return { pkz: parsed.pkz, dwzIndex: parsed.dwzIndex };
  if (parsed.type === "nat") return { nationalId: parsed.nationalId };
  return null;
}

/** Twelve months back from `now`, clamped by the JS date arithmetic itself. */
function twelveMonthsBefore(now: Date): Date {
  const cutoff = new Date(now.getTime());
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  return cutoff;
}

export async function loadPlayerBadgeData({
  slugOrId,
  ratingParam,
  trend,
  now = new Date(),
}: PlayerBadgeQuery): Promise<PlayerBadgeData | null> {
  if (!slugOrId) return null;

  // 1. Profile row (name + consent). Explicitly ordered rather than one
  //    `OR: [publicSlug, profileKey]` with no priority: a publicSlug only
  //    resolves for an OPT_IN profile (the page's rule — an unpublished handle
  //    must not publish a badge), a profileKey resolves whatever the consent so
  //    an OPT_OUT can still be honoured below. Both columns are unique, so this
  //    is two cheap index lookups and the second usually never runs.
  const profileSelect = {
    profileKey: true,
    displayName: true,
    consent: true,
    claimedByUser: { select: { name: true } },
  } as const;
  const profile =
    (await db.playerProfile.findFirst({
      where: { publicSlug: slugOrId, consent: "OPT_IN" },
      select: profileSelect,
    })) ??
    (await db.playerProfile.findFirst({
      where: { profileKey: slugOrId },
      select: profileSelect,
    }));

  // Erasure / explicit opt-out → no badge, exactly like the profile page 404s.
  if (profile?.consent === "OPT_OUT") return null;

  // Only an opted-in profile's self-chosen name is publishable; otherwise fall
  // back to the name on the public rating list.
  const publishedName =
    profile?.consent === "OPT_IN"
      ? profile.displayName ?? profile.claimedByUser?.name ?? null
      : null;

  const profileKey = profile?.profileKey ?? slugOrId;

  // Default rating type: from the URL segment when that IS a profile key, else
  // from the resolved profile key. Without the fallback a canonical profile
  // reached by a vanity slug always defaulted to DWZ — wrong for a FIDE-only
  // player, whose badge then rendered "DWZ –".
  const effectiveRatingParam =
    ratingParam ??
    defaultBadgeRatingParam(
      parsePlayerProfileKey(slugOrId) ? slugOrId : profileKey,
    );
  const { listType } = BADGE_RATING_TYPES[effectiveRatingParam];

  const where = ratingListWhereForKey(profileKey);

  // No rating-list backing (email-keyed or non-key slug). A published profile
  // still earns a badge — with "–" for the rating.
  if (!where) {
    if (publishedName) {
      return {
        name: publishedName,
        rating: null,
        delta: null,
        ratingParam: effectiveRatingParam,
      };
    }
    return null;
  }

  // 2. Every reference row for this identity (a few at most: DWZ + FIDE
  //    Standard/Rapid/Blitz). Lists still importing are excluded, matching the
  //    public search + profile surfaces.
  const entries = await db.ratingListEntry.findMany({
    where: { ...where, ratingList: { playerCount: { gt: 0 } } },
    select: {
      name: true,
      rating: true,
      pkz: true,
      fideId: true,
      ratingList: { select: { type: true } },
    },
  });

  if (entries.length === 0) {
    if (publishedName) {
      return {
        name: publishedName,
        rating: null,
        delta: null,
        ratingParam: effectiveRatingParam,
      };
    }
    return null;
  }

  // Same rule mergeRawEntries applies: on duplicate rows for one type keep the
  // larger (most recently published) number.
  let rating: number | null = null;
  for (const entry of entries) {
    if (entry.ratingList.type !== listType) continue;
    if (entry.rating > 0 && (rating === null || entry.rating > rating)) {
      rating = entry.rating;
    }
  }

  const name = publishedName ?? entries[0].name ?? profileKey;

  if (!trend || rating === null) {
    return { name, rating, delta: null, ratingParam: effectiveRatingParam };
  }

  // 3. Trend. DWZ history is keyed by PKZ, FIDE history by FIDE-ID — take the
  //    key from the profile key when it carries one, else from the matched
  //    reference rows (a DSB-keyed player can still have a FIDE id).
  const parsed = parsePlayerProfileKey(profileKey);
  const subjectKey =
    listType === "DWZ"
      ? (parsed?.type === "dsb" ? parsed.pkz : null) ??
        entries.find((e) => e.pkz)?.pkz ??
        null
      : (parsed?.type === "fide" ? parsed.fideId : null) ??
        entries.find((e) => e.fideId)?.fideId ??
        null;

  if (!subjectKey) {
    return { name, rating, delta: null, ratingParam: effectiveRatingParam };
  }

  const past = await db.ratingHistorySnapshot.findFirst({
    where: {
      type: listType,
      subjectKey,
      observedAt: { lte: twelveMonthsBefore(now) },
    },
    orderBy: { observedAt: "desc" },
    select: { rating: true },
  });

  // No snapshot old enough → no honest 12-month claim to make.
  if (!past || past.rating <= 0) {
    return { name, rating, delta: null, ratingParam: effectiveRatingParam };
  }

  return {
    name,
    rating,
    delta: rating - past.rating,
    ratingParam: effectiveRatingParam,
  };
}

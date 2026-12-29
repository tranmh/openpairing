import { db } from "@/lib/db";
import { resolvePlayerProfile } from "@/lib/public/resolve-player-profile";
import {
  loadRatingHistory,
  type RatingHistorySeriesByType,
} from "@/lib/profile/rating-history";
import { parsePlayerProfileKey } from "@/lib/profile/key";
import { summarizePlayerActivity } from "@/lib/profile/aggregate";
import {
  mergeRawEntries,
  type MergedSearchEntry,
  type RawSearchEntry,
} from "@/lib/rating-lists/search-merge";
import type { RatingListType } from "@/generated/prisma/client";

/**
 * Head-to-head player comparison for `/public/players/compare?a=…&b=…`.
 *
 * Identity/consent handling is delegated to {@link resolvePlayerProfile}, so a
 * comparison surfaces exactly the players the public profile page would
 * (claimed OPT_IN profiles, unclaimed stubs with consenting tournament
 * history, and rating-list snapshots) and never an opted-out / erased player.
 *
 * All queries are bounded to one person's rows: their handful of
 * RatingListEntry reference rows and their RatingHistorySnapshot change
 * points — no pagination concern.
 */

/** The four chartable rating types (NATIONAL has no history snapshots). */
export const COMPARE_RATING_TYPES = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
] as const satisfies readonly RatingListType[];

export type CompareRatingType = (typeof COMPARE_RATING_TYPES)[number];

export interface ComparePlayer {
  /** The slug the caller resolved this side with (profile links back). */
  slug: string;
  profileKey: string;
  name: string;
  title: string | null;
  club: string | null;
  /** Current rating per type, from the merged rating-list reference rows. */
  ratings: Partial<Record<CompareRatingType, number>>;
  /** Import-based history per type (empty arrays where none exists). */
  history: RatingHistorySeriesByType;
}

/** The subset of a history point the comparison math needs. */
export interface RatingPointLike {
  observedAt: Date;
  rating: number;
}

export interface CompareStats {
  /** Latest known rating: the current list rating, else the last history point. */
  current: number | null;
  /** All-time high across history and the current rating. */
  peak: number | null;
  /** Rating change over the last 12 months; null without a ≥12-month-old baseline. */
  delta12m: number | null;
}

/** One overlay row: epoch-ms timestamp plus each player's rating at that date
 *  (null where only the other player has a change point — the chart connects
 *  across nulls). */
export interface CompareOverlayPoint {
  t: number;
  a: number | null;
  b: number | null;
}

export type ComparisonResult =
  | {
      kind: "ok";
      a: ComparePlayer;
      b: ComparePlayer;
      /** Both slugs resolve to the same human (self-compare). */
      samePlayer: boolean;
      /** Primary shared rating type: DWZ if both have it, else the first
       *  shared FIDE type; null when the players share no rating type. */
      sharedType: CompareRatingType | null;
      overlay: CompareOverlayPoint[];
      statsA: CompareStats | null;
      statsB: CompareStats | null;
    }
  | {
      kind: "not-found";
      /** The side(s) that did resolve, so the page can still render them. */
      a: ComparePlayer | null;
      b: ComparePlayer | null;
    };

/* ------------------------------------------------------------------ */
/* Pure helpers (exported for tests)                                   */
/* ------------------------------------------------------------------ */

function hasType(p: ComparePlayer, type: CompareRatingType): boolean {
  return p.ratings[type] != null || p.history[type].length > 0;
}

/** DWZ wins when both players carry one (rating or history); otherwise the
 *  first FIDE type both share, in standard → rapid → blitz order. */
export function pickSharedType(
  a: ComparePlayer,
  b: ComparePlayer,
): CompareRatingType | null {
  for (const type of COMPARE_RATING_TYPES) {
    if (hasType(a, type) && hasType(b, type)) return type;
  }
  return null;
}

/** Peak + 12-month delta over one type's history.
 *
 *  - `current` (the published list rating) participates in the peak and is the
 *    preferred "latest" value; without it the last history point stands in.
 *  - The 12-month baseline is the LAST point observed at or before `now − 1
 *    year`. A player whose history starts inside the window has no honest
 *    baseline → `delta12m` is null (rendered as "—"), never a fake 0.
 */
export function computeStats(
  series: RatingPointLike[],
  current: number | null,
  now: Date = new Date(),
): CompareStats {
  const sorted = [...series].sort(
    (x, y) => x.observedAt.getTime() - y.observedAt.getTime(),
  );

  const latest =
    current ?? (sorted.length > 0 ? sorted[sorted.length - 1].rating : null);

  let peak = latest;
  for (const p of sorted) {
    if (peak === null || p.rating > peak) peak = p.rating;
  }

  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  let baseline: number | null = null;
  for (const p of sorted) {
    if (p.observedAt.getTime() > cutoff.getTime()) break;
    baseline = p.rating;
  }

  return {
    current: latest,
    peak,
    delta12m: latest !== null && baseline !== null ? latest - baseline : null,
  };
}

/** Aligns two series on their union of observation dates. Points that share a
 *  date land in one row; dates only one player changed on carry null for the
 *  other (the chart line connects across nulls). Sorted ascending. */
export function buildOverlay(
  seriesA: RatingPointLike[],
  seriesB: RatingPointLike[],
): CompareOverlayPoint[] {
  const byTime = new Map<number, { a: number | null; b: number | null }>();
  for (const p of seriesA) {
    const t = p.observedAt.getTime();
    const row = byTime.get(t) ?? { a: null, b: null };
    row.a = p.rating;
    byTime.set(t, row);
  }
  for (const p of seriesB) {
    const t = p.observedAt.getTime();
    const row = byTime.get(t) ?? { a: null, b: null };
    row.b = p.rating;
    byTime.set(t, row);
  }
  return [...byTime.entries()]
    .map(([t, row]) => ({ t, a: row.a, b: row.b }))
    .sort((x, y) => x.t - y.t);
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

/** Columns mergeRawEntries needs — mirrors the profile resolver's select. */
const ratingEntrySelect = {
  id: true,
  name: true,
  title: true,
  rating: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  birthDate: true,
  federation: true,
  sex: true,
  club: true,
  kFactor: true,
  dwzIndex: true,
  membershipActive: true,
  ratingList: { select: { type: true, validityPeriod: true } },
} as const;

/** The `RatingListEntry` filter for a profile key; null for keys that never
 *  appear in rating lists (email hashes). Same shapes as the profile resolver. */
function ratingListWhereForKey(
  profileKey: string,
): Record<string, unknown> | null {
  const parsed = parsePlayerProfileKey(profileKey);
  if (!parsed) return null;
  if (parsed.type === "fide") return { fideId: parsed.fideId };
  if (parsed.type === "dsb") return { pkz: parsed.pkz, dwzIndex: parsed.dwzIndex };
  if (parsed.type === "nat") return { nationalId: parsed.nationalId };
  return null;
}

/** Merged rating-list reference entry for a profile key (one person's rows). */
async function loadMergedRatingEntry(
  profileKey: string,
): Promise<MergedSearchEntry | null> {
  const where = ratingListWhereForKey(profileKey);
  if (!where) return null;
  const rows = await db.ratingListEntry.findMany({
    // Skip in-progress / partially-imported lists, same as the public search.
    where: { ...where, ratingList: { playerCount: { gt: 0 } } },
    select: ratingEntrySelect,
  });
  if (rows.length === 0) return null;
  return mergeRawEntries(rows as unknown as RawSearchEntry[])[0] ?? null;
}

function pickRatings(
  all: Partial<Record<RatingListType, number>>,
): Partial<Record<CompareRatingType, number>> {
  const ratings: Partial<Record<CompareRatingType, number>> = {};
  for (const type of COMPARE_RATING_TYPES) {
    const value = all[type];
    if (value != null) ratings[type] = value;
  }
  return ratings;
}

/**
 * One side of the comparison. Returns null exactly when the profile page
 * would 404 (unknown slug, opted-out / erased player) — consent handling is
 * {@link resolvePlayerProfile}'s verbatim.
 */
export async function loadComparePlayer(
  slug: string,
): Promise<ComparePlayer | null> {
  const resolved = await resolvePlayerProfile(slug);
  if (!resolved) return null;

  const profileKey =
    resolved.kind === "canonical"
      ? resolved.profile.profileKey
      : resolved.profileKey;

  // Identity + current ratings from the merged rating-list reference rows.
  // The rating-list kind already carries them; other kinds need one bounded
  // lookup (a person's ≤ handful of list rows).
  const identity =
    resolved.kind === "rating-list"
      ? {
          name: resolved.entry.name as string | null,
          title: resolved.entry.title,
          club: resolved.entry.club,
          ratings: resolved.entry.ratings,
          pkz: resolved.entry.pkz,
          fideId: resolved.entry.fideId,
        }
      : await (async () => {
          const merged = await loadMergedRatingEntry(profileKey);
          return {
            name: merged?.name ?? null,
            title: merged?.title ?? null,
            club: merged?.club ?? null,
            ratings: merged?.ratings ?? {},
            pkz: merged?.pkz ?? null,
            fideId: merged?.fideId ?? null,
          };
        })();

  // Display name mirrors the profile page's precedence per kind.
  const name =
    resolved.kind === "canonical"
      ? resolved.profile.displayName ??
        resolved.profile.claimedByUser?.name ??
        resolved.tournaments[0]?.playerName ??
        identity.name ??
        slug
      : resolved.kind === "stub"
        ? resolved.tournaments[0]?.playerName ?? identity.name ?? profileKey
        : identity.name ?? profileKey;

  // History keys: prefer the merged entry's ids (a fide-keyed player whose
  // reference rows also carry a pkz gets BOTH series), fall back to the key.
  const parsed = parsePlayerProfileKey(profileKey);
  const pkz = identity.pkz ?? (parsed?.type === "dsb" ? parsed.pkz : null);
  const fideId =
    identity.fideId ?? (parsed?.type === "fide" ? parsed.fideId : null);
  const history = await loadRatingHistory({ pkz, fideId });

  return {
    slug,
    profileKey,
    name,
    title: identity.title,
    club: identity.club,
    ratings: pickRatings(identity.ratings),
    history,
  };
}

/** Full head-to-head payload for the compare page. `now` is injectable for
 *  deterministic 12-month-delta tests. */
export async function loadComparison(
  slugA: string,
  slugB: string,
  now: Date = new Date(),
): Promise<ComparisonResult> {
  let a: ComparePlayer | null;
  let b: ComparePlayer | null;
  if (slugA === slugB) {
    // Self-compare via the identical slug: resolve once, reuse.
    a = await loadComparePlayer(slugA);
    b = a;
  } else {
    [a, b] = await Promise.all([
      loadComparePlayer(slugA),
      loadComparePlayer(slugB),
    ]);
  }
  if (!a || !b) return { kind: "not-found", a, b };

  const samePlayer = a.profileKey === b.profileKey;
  const sharedType = pickSharedType(a, b);
  if (!sharedType) {
    return {
      kind: "ok",
      a,
      b,
      samePlayer,
      sharedType: null,
      overlay: [],
      statsA: null,
      statsB: null,
    };
  }

  const seriesA = a.history[sharedType];
  const seriesB = b.history[sharedType];
  return {
    kind: "ok",
    a,
    b,
    samePlayer,
    sharedType,
    overlay: buildOverlay(seriesA, seriesB),
    statsA: computeStats(seriesA, a.ratings[sharedType] ?? null, now),
    statsB: computeStats(seriesB, b.ratings[sharedType] ?? null, now),
  };
}

/* ------------------------------------------------------------------ */
/* OG image loader (cheap path)                                        */
/* ------------------------------------------------------------------ */

export interface CompareOgSide {
  name: string;
  rating: number | null;
  delta12m: number | null;
}

export interface CompareOgData {
  a: CompareOgSide;
  b: CompareOgSide;
  sharedType: CompareRatingType | null;
}

interface OgSideRaw {
  name: string;
  ratings: Partial<Record<CompareRatingType, number>>;
  pkz: string | null;
  fideId: string | null;
}

/** Mirrors the resolver's match priority WITHOUT the heavy per-tournament
 *  aggregation (same reasoning as resolvePlayerOgData: crawler-facing image
 *  endpoints must stay cheap). Returns null on no match or explicit opt-out.
 *
 *  The two lookups are sequential, not one priority-free `OR`, so they match
 *  `resolvePlayerProfile` exactly: publicSlug first (a published handle), then
 *  the profileKey (the identity). Both columns are unique and the second probe
 *  usually never runs. */
async function loadOgSide(slug: string): Promise<OgSideRaw | null> {
  if (!slug) return null;

  const profileSelect = {
    profileKey: true,
    displayName: true,
    claimedByUser: { select: { name: true } },
  } as const;
  const profile =
    (await db.playerProfile.findFirst({
      where: { publicSlug: slug, consent: "OPT_IN" },
      select: profileSelect,
    })) ??
    (await db.playerProfile.findFirst({
      where: { profileKey: slug, consent: "OPT_IN" },
      select: profileSelect,
    }));

  if (!profile) {
    const optedOut = await db.playerProfile.findFirst({
      where: { profileKey: slug, consent: "OPT_OUT" },
      select: { id: true },
    });
    if (optedOut) return null;
  }

  const profileKey = profile?.profileKey ?? slug;
  const merged = await loadMergedRatingEntry(profileKey);

  let name =
    profile?.displayName ?? profile?.claimedByUser?.name ?? merged?.name ?? null;
  if (!name && !profile && !merged) {
    // Stub fallback: consenting tournament history names the player via cheap
    // COUNT-style summaries; no history → no match at all.
    const summary = await summarizePlayerActivity(profileKey);
    if (summary.tournaments === 0) return null;
    name = summary.playerName;
  }

  const parsed = parsePlayerProfileKey(profileKey);
  return {
    name: name ?? slug,
    ratings: pickRatings(merged?.ratings ?? {}),
    pkz: merged?.pkz ?? (parsed?.type === "dsb" ? parsed.pkz : null),
    fideId: merged?.fideId ?? (parsed?.type === "fide" ? parsed.fideId : null),
  };
}

/** 12-month delta from the history snapshots of ONE type (single bounded query). */
async function ogDelta12m(
  type: CompareRatingType,
  side: OgSideRaw,
  now: Date,
): Promise<number | null> {
  const subjectKey = type === "DWZ" ? side.pkz : side.fideId;
  if (!subjectKey) return null;
  const rows = await db.ratingHistorySnapshot.findMany({
    where: { type, subjectKey },
    orderBy: { observedAt: "asc" },
    select: { observedAt: true, rating: true },
  });
  return computeStats(rows, side.ratings[type] ?? null, now).delta12m;
}

/** Data for `/api/og/compare?a=…&b=…` — names, headline ratings, deltas. */
export async function loadCompareOgData(
  slugA: string,
  slugB: string,
  now: Date = new Date(),
): Promise<CompareOgData | null> {
  const [rawA, rawB] = await Promise.all([loadOgSide(slugA), loadOgSide(slugB)]);
  if (!rawA || !rawB) return null;

  const ratingsSide = (raw: OgSideRaw): ComparePlayer["ratings"] => raw.ratings;
  const sharedType =
    COMPARE_RATING_TYPES.find(
      (t) => ratingsSide(rawA)[t] != null && ratingsSide(rawB)[t] != null,
    ) ?? null;

  const sideOf = async (raw: OgSideRaw): Promise<CompareOgSide> => {
    // With a shared type show that rating; without, each side's best available.
    const type =
      sharedType ??
      COMPARE_RATING_TYPES.find((t) => raw.ratings[t] != null) ??
      null;
    return {
      name: raw.name,
      rating: type ? raw.ratings[type] ?? null : null,
      delta12m: sharedType ? await ogDelta12m(sharedType, raw, now) : null,
    };
  };

  const [a, b] = await Promise.all([sideOf(rawA), sideOf(rawB)]);
  return { a, b, sharedType };
}

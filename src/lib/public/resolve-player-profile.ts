import { cache } from "react";
import { db } from "@/lib/db";
import { aggregateTournaments, summarizePlayerActivity } from "@/lib/profile/aggregate";
import type { AggregatedTournament } from "@/lib/profile/aggregate";
import { parsePlayerProfileKey } from "@/lib/profile/key";
import { loadPercentileBadge, loadRankChips } from "@/lib/rankings/profile-chips";
import { mergeRawEntries, type RawSearchEntry } from "@/lib/rating-lists/search-merge";
import type { RatingListType } from "@/generated/prisma/client";

/** Public rating-list snapshot for a player who has no claimed profile and no
 *  consenting tournament history here — built purely from imported DWZ/FIDE
 *  reference data, which is already public. Drives the "rating-list" fallback
 *  so the public directory's links aren't dead. */
export interface RatingListProfile {
  name: string;
  title: string | null;
  club: string | null;
  fideId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  nationalId: string | null;
  ratings: Partial<Record<RatingListType, number>>;
}

export type ResolvedPlayerProfile =
  | {
      kind: "canonical";
      profile: {
        id: string;
        profileKey: string;
        publicSlug: string | null;
        displayName: string | null;
        bio: string | null;
        consent: "NONE" | "OPT_IN" | "OPT_OUT";
        claimedByUser: {
          id: string;
          name: string;
          avatarUrl: string | null;
          bannerUrl: string | null;
          accentColor: string | null;
          socialLinks: unknown;
        } | null;
      };
      entry: RatingListProfile | null;
      tournaments: AggregatedTournament[];
    }
  | {
      kind: "stub";
      profileKey: string;
      entry: RatingListProfile | null;
      tournaments: AggregatedTournament[];
    }
  | {
      kind: "rating-list";
      profileKey: string;
      entry: RatingListProfile;
      tournaments: AggregatedTournament[];
    };

/** The playerProfile row shape the canonical branches load. */
interface CanonicalProfileRow {
  id: string;
  profileKey: string;
  publicSlug: string | null;
  displayName: string | null;
  bio: string | null;
  consent: "NONE" | "OPT_IN" | "OPT_OUT";
  claimedByUser: {
    id: string;
    name: string;
    avatarUrl: string | null;
    bannerUrl: string | null;
    accentColor: string | null;
    socialLinks: unknown;
  } | null;
}

/** Build the canonical result: tournament aggregation and the rating-list
 *  snapshot in parallel — both keyed off the PROFILE KEY, never the slug. */
async function canonicalFrom(row: CanonicalProfileRow): Promise<ResolvedPlayerProfile> {
  const [tournaments, entry] = await Promise.all([
    aggregateTournaments(row.profileKey),
    resolveRatingListProfile(row.profileKey),
  ]);
  return {
    kind: "canonical",
    profile: {
      id: row.id,
      profileKey: row.profileKey,
      publicSlug: row.publicSlug,
      displayName: row.displayName,
      bio: row.bio,
      consent: row.consent,
      claimedByUser: row.claimedByUser,
    },
    entry,
    tournaments,
  };
}

/**
 * Resolve `/public/players/[slugOrId]` to either a canonical claimed profile
 * or a stub (unclaimed but visible) profile. Returns null on no match.
 *
 * Priority:
 *   1. PlayerProfile by publicSlug, consent = OPT_IN, claimed
 *   2. PlayerProfile by profileKey, consent = OPT_IN
 *   3. profileKey appears in any consenting Player row → stub
 *   4. profileKey maps to imported rating-list data → rating-list snapshot
 *      (unless an explicit OPT_OUT / erasure says otherwise)
 *
 * Every kind carries the merged rating-list snapshot (`entry`) when one exists,
 * so a profile with tournament history renders a superset of the rating-list
 * view. Wrapped in React `cache()` because generateMetadata and the page both
 * call it within one request.
 */
export const resolvePlayerProfile = cache(async (
  slugOrId: string,
): Promise<ResolvedPlayerProfile | null> => {
  if (!slugOrId) return null;

  const profileBySlug = await db.playerProfile.findFirst({
    where: { publicSlug: slugOrId, consent: "OPT_IN" },
    include: {
      claimedByUser: {
        select: { id: true, name: true, avatarUrl: true, bannerUrl: true, accentColor: true, socialLinks: true },
      },
    },
  });
  if (profileBySlug) return canonicalFrom(profileBySlug);

  const profileByKey = await db.playerProfile.findFirst({
    where: { profileKey: slugOrId, consent: "OPT_IN" },
    include: {
      claimedByUser: {
        select: { id: true, name: true, avatarUrl: true, bannerUrl: true, accentColor: true, socialLinks: true },
      },
    },
  });
  if (profileByKey) return canonicalFrom(profileByKey);

  // Stub: no PlayerProfile row, but at least one consenting Player has this key.
  // The rating lookup stays AFTER the tournaments check so the opt-out path
  // below still short-circuits before any rating-list query.
  const tournaments = await aggregateTournaments(slugOrId);
  if (tournaments.length > 0) {
    const entry = await resolveRatingListProfile(slugOrId);
    return { kind: "stub", profileKey: slugOrId, entry, tournaments };
  }

  // No claimed profile and no consenting tournament history. Honour an explicit
  // opt-out (the erasure cron forces consent = OPT_OUT) — never surface a
  // profile page for someone who asked to be removed, even from public rating
  // data.
  const optedOut = await db.playerProfile.findFirst({
    where: { profileKey: slugOrId, consent: "OPT_OUT" },
    select: { id: true },
  });
  if (optedOut) return null;

  // Rating-list fallback: the public players directory links every rated player
  // (it searches imported DWZ/FIDE reference data), but most have never played a
  // consenting tournament here. Surface their public rating-list snapshot so the
  // link resolves instead of 404ing.
  const entry = await resolveRatingListProfile(slugOrId);
  if (entry) {
    return { kind: "rating-list", profileKey: slugOrId, entry, tournaments: [] };
  }

  return null;
});

/** Columns mergeRawEntries needs, mirroring the search endpoint's select. */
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

/**
 * Build a public rating-list snapshot for a profile key by looking up the
 * imported reference data (DSB DWZ / FIDE lists) and merging the per-list rows
 * for the same human into one entry — same merge the search endpoint uses, so a
 * player carrying DWZ + FIDE Standard/Rapid/Blitz collapses to one row with all
 * ratings. Returns null for keys with no rating-list backing (e.g. email keys,
 * which never appear in rating lists).
 */
/**
 * The `RatingListEntry` where-clause that identifies the imported reference
 * rows for a profile key, or null for keys that never appear in rating lists
 * (email hashes). Shared by the full profile lookup and the cheap OG-existence
 * check so their matching logic can't drift.
 */
function ratingListWhereForKey(profileKey: string): Record<string, unknown> | null {
  const parsed = parsePlayerProfileKey(profileKey);
  if (!parsed) return null;
  if (parsed.type === "fide") return { fideId: parsed.fideId };
  if (parsed.type === "dsb") return { pkz: parsed.pkz, dwzIndex: parsed.dwzIndex };
  if (parsed.type === "nat") return { nationalId: parsed.nationalId };
  // email — never present in rating lists.
  return null;
}

async function resolveRatingListProfile(
  profileKey: string,
): Promise<RatingListProfile | null> {
  const where = ratingListWhereForKey(profileKey);
  if (!where) return null;

  const rows = await db.ratingListEntry.findMany({
    // Exclude entries from in-progress / partially-imported lists, matching the
    // public search endpoint.
    where: { ...where, ratingList: { playerCount: { gt: 0 } } },
    select: ratingEntrySelect,
  });
  if (rows.length === 0) return null;

  const [merged] = mergeRawEntries(rows as RawSearchEntry[]);
  if (!merged) return null;

  return {
    name: merged.name,
    title: merged.title,
    club: merged.club,
    fideId: merged.fideId,
    pkz: merged.pkz,
    dwzIndex: merged.dwzIndex,
    nationalId: merged.nationalId,
    ratings: merged.ratings,
  };
}

export type PlayerOgRatingType = Extract<
  RatingListType,
  "DWZ" | "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ"
>;

export interface PlayerOgRating {
  type: PlayerOgRatingType;
  value: number;
}

export interface PlayerOgHistoryPoint {
  observedAt: Date;
  rating: number;
}

/** One "wow" chip for the OG card — a small rank or an elite percentile. */
export type PlayerOgChip =
  | { kind: "percentile"; share: number; bracket: string }
  | { kind: "rank"; rank: number; scopeName: string };

/** Payload for the player OG image — name, headline counts, and the rating
 *  enrichment (current ratings, ~12-month history, one chip). */
export interface PlayerOgData {
  name: string;
  tournaments: number;
  games: number;
  wins: number;
  title: string | null;
  club: string | null;
  /** DWZ for dsb-keyed profiles, FIDE for fide-keyed ones; null if unrated. */
  primaryRating: PlayerOgRating | null;
  /** The other rating family (FIDE next to DWZ or vice versa), if present. */
  secondaryRating: PlayerOgRating | null;
  /** Primary-type history: points inside the ~13-month window plus one anchor
   *  point just before it, ascending by date. Empty without history. */
  history: PlayerOgHistoryPoint[];
  /** 12-month trend (last − first history point); null with <2 points. */
  trendDelta: number | null;
  chip: PlayerOgChip | null;
}

/**
 * Choose which ratings the OG card headlines. The profile key decides the
 * primary family (dsb-* → DWZ, fide-* → FIDE Standard/Rapid/Blitz); the
 * secondary slot shows the OTHER family when available. A missing primary
 * family falls through to whatever exists.
 */
export function pickOgRatings(
  profileKey: string,
  ratings: Partial<Record<RatingListType, number>>,
): { primary: PlayerOgRating | null; secondary: PlayerOgRating | null } {
  const fideOrder: PlayerOgRatingType[] = ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"];
  const parsed = parsePlayerProfileKey(profileKey);
  const order: PlayerOgRatingType[] =
    parsed?.type === "fide" ? [...fideOrder, "DWZ"] : ["DWZ", ...fideOrder];

  const available = order.filter(
    (type) => typeof ratings[type] === "number" && Number.isFinite(ratings[type]!),
  );
  const primaryType = available[0];
  if (!primaryType) return { primary: null, secondary: null };

  // Secondary = best rating of the other family.
  const secondaryType =
    primaryType === "DWZ"
      ? fideOrder.find((t) => available.includes(t))
      : available.includes("DWZ")
        ? "DWZ"
        : undefined;

  return {
    primary: { type: primaryType, value: ratings[primaryType]! },
    secondary: secondaryType
      ? { type: secondaryType, value: ratings[secondaryType]! }
      : null,
  };
}

/** How far back the OG sparkline / trend looks. 13 months so a "12-month"
 *  delta still has an anchor even when lists land a few weeks late. */
const OG_HISTORY_WINDOW_MONTHS = 13;

interface PlayerOgEnrichment {
  /** Merged rating-list name — the best display name for list-only profiles. */
  name: string | null;
  title: string | null;
  club: string | null;
  primaryRating: PlayerOgRating | null;
  secondaryRating: PlayerOgRating | null;
  history: PlayerOgHistoryPoint[];
  trendDelta: number | null;
  chip: PlayerOgChip | null;
}

const EMPTY_OG_ENRICHMENT: PlayerOgEnrichment = {
  name: null,
  title: null,
  club: null,
  primaryRating: null,
  secondaryRating: null,
  history: [],
  trendDelta: null,
  chip: null,
};

/**
 * Rating enrichment for the OG card. Bounded work: one findMany over the
 * person's handful of rating-list rows, two indexed queries over their
 * RatingHistorySnapshot change-log, and the chip loaders' unique/count lookups
 * against the materialized ranking directory. Returns the empty enrichment for
 * keys with no rating-list backing (email keys, unknown players).
 */
async function loadPlayerOgEnrichment(profileKey: string): Promise<PlayerOgEnrichment> {
  const where = ratingListWhereForKey(profileKey);
  if (!where) return EMPTY_OG_ENRICHMENT;

  const rows = await db.ratingListEntry.findMany({
    where: { ...where, ratingList: { playerCount: { gt: 0 } } },
    select: ratingEntrySelect,
  });
  if (rows.length === 0) return EMPTY_OG_ENRICHMENT;
  const [merged] = mergeRawEntries(rows as RawSearchEntry[]);
  if (!merged) return EMPTY_OG_ENRICHMENT;

  const { primary, secondary } = pickOgRatings(profileKey, merged.ratings);

  // Primary-type history: change points inside the window + one anchor before
  // it, so the 12-month delta is well-defined even when nothing changed lately.
  let history: PlayerOgHistoryPoint[] = [];
  let trendDelta: number | null = null;
  if (primary) {
    const subjectKey = primary.type === "DWZ" ? merged.pkz : merged.fideId;
    if (subjectKey) {
      const since = new Date();
      since.setMonth(since.getMonth() - OG_HISTORY_WINDOW_MONTHS);
      const [inWindow, anchor] = await Promise.all([
        db.ratingHistorySnapshot.findMany({
          where: { type: primary.type, subjectKey, observedAt: { gte: since } },
          orderBy: { observedAt: "asc" },
          select: { observedAt: true, rating: true },
        }),
        db.ratingHistorySnapshot.findFirst({
          where: { type: primary.type, subjectKey, observedAt: { lt: since } },
          orderBy: { observedAt: "desc" },
          select: { observedAt: true, rating: true },
        }),
      ]);
      history = anchor ? [anchor, ...inWindow] : inWindow;
      if (history.length >= 2) {
        trendDelta = history[history.length - 1].rating - history[0].rating;
      }
    }
  }

  const chip = await loadOgChip({ pkz: merged.pkz, fideId: merged.fideId });

  return {
    name: merged.name,
    title: merged.title,
    club: merged.club,
    primaryRating: primary,
    secondaryRating: secondary,
    history,
    trendDelta,
    chip,
  };
}

/**
 * One chip for the card. An elite percentile ("Top 5 % der U14") wins; else
 * the smallest club/state rank ("#3 SC Musterstadt"); else any percentile.
 */
async function loadOgChip(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<PlayerOgChip | null> {
  const badge = await loadPercentileBadge(keys);
  if (badge && badge.share <= 10) {
    return { kind: "percentile", share: badge.share, bracket: badge.bracket };
  }
  const chips = await loadRankChips(keys);
  if (chips.length > 0) {
    const best = chips.reduce((a, b) => (b.rank < a.rank ? b : a));
    return { kind: "rank", rank: best.rank, scopeName: best.scopeName };
  }
  return badge
    ? { kind: "percentile", share: badge.share, bracket: badge.bracket }
    : null;
}

/**
 * Lightweight resolver for the `/api/og/player/[slugOrId]` image. Mirrors the
 * same match priority as {@link resolvePlayerProfile} but skips the full
 * per-tournament aggregation: it computes headline counts with COUNT queries
 * (via {@link summarizePlayerActivity}) and, for the rating-list fallback, only
 * checks existence instead of merging every reference row. This keeps the
 * crawler-facing image endpoint cheap — the earlier heavy path made these hits
 * slow enough to lose the connection mid-stream. Returns null on no match
 * (→ 404), matching resolvePlayerProfile.
 */
export async function resolvePlayerOgData(slugOrId: string): Promise<PlayerOgData | null> {
  if (!slugOrId) return null;

  // 1 + 2. Claimed, opted-in profile by public slug or by profile key.
  const profile = await db.playerProfile.findFirst({
    where: { OR: [{ publicSlug: slugOrId }, { profileKey: slugOrId }], consent: "OPT_IN" },
    select: {
      profileKey: true,
      displayName: true,
      claimedByUser: { select: { name: true } },
    },
  });
  if (profile) {
    const [summary, enrichment] = await Promise.all([
      summarizePlayerActivity(profile.profileKey),
      loadPlayerOgEnrichment(profile.profileKey),
    ]);
    return {
      name:
        profile.displayName ??
        profile.claimedByUser?.name ??
        summary.playerName ??
        enrichment.name ??
        slugOrId,
      tournaments: summary.tournaments,
      games: summary.games,
      wins: summary.wins,
      ...ogEnrichmentFields(enrichment),
    };
  }

  // 3. Stub: at least one consenting Player row carries this key.
  const summary = await summarizePlayerActivity(slugOrId);
  if (summary.tournaments > 0) {
    const enrichment = await loadPlayerOgEnrichment(slugOrId);
    return {
      name: summary.playerName ?? enrichment.name ?? slugOrId,
      tournaments: summary.tournaments,
      games: summary.games,
      wins: summary.wins,
      ...ogEnrichmentFields(enrichment),
    };
  }

  // 4. Honour an explicit opt-out / erasure — never surface an image.
  const optedOut = await db.playerProfile.findFirst({
    where: { profileKey: slugOrId, consent: "OPT_OUT" },
    select: { id: true },
  });
  if (optedOut) return null;

  // 5. Rating-list fallback: the enrichment already merges the person's
  // reference rows, so a non-empty merge doubles as the existence check and
  // supplies the real name (the route used to render the raw key here).
  const enrichment = await loadPlayerOgEnrichment(slugOrId);
  if (enrichment.name) {
    return {
      name: enrichment.name,
      tournaments: 0,
      games: 0,
      wins: 0,
      ...ogEnrichmentFields(enrichment),
    };
  }

  return null;
}

/** The enrichment minus its `name` (name resolution differs per branch). */
function ogEnrichmentFields(
  enrichment: PlayerOgEnrichment,
): Omit<PlayerOgEnrichment, "name"> {
  const { name: _name, ...fields } = enrichment;
  return fields;
}

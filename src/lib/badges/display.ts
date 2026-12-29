import type { BadgeType } from "@/generated/prisma/client";
import { BADGE_CATALOG, SHIPPED_BADGE_TYPES } from "./catalog";
import { isBadgeEligibleKey } from "./eligibility";

/**
 * The values of a badge's translated description (`badges.<TYPE>.description`):
 * `{count}` is the catalogue's threshold, so the copy cannot drift from the
 * detector (ICU plural in the bundles).
 */
export function badgeMessageValues(type: BadgeType): { count: number } {
  return { count: BADGE_CATALOG[type].threshold ?? 0 };
}

/** The tournament a per-tournament badge was earned in, from its payload. */
export function badgeTournamentId(payload: unknown): string | null {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const id = (payload as Record<string, unknown>).tournamentId;
    return typeof id === "string" ? id : null;
  }
  return null;
}

/**
 * The badges to show: shipped types only (the catalogue's `shipped`), in
 * catalogue order, then as given (newest first from the readers).
 */
export function shownBadges<T extends { type: BadgeType }>(badges: T[]): T[] {
  return badges
    .filter((b) => SHIPPED_BADGE_TYPES.includes(b.type))
    .map((b, i) => ({ b, i }))
    .sort((x, y) => SHIPPED_BADGE_TYPES.indexOf(x.b.type) - SHIPPED_BADGE_TYPES.indexOf(y.b.type) || x.i - y.i)
    .map(({ b }) => b);
}

/**
 * The badges the player page's wall shows: none unless the profile is
 * claimed and keyed by a real identity (`isBadgeEligibleKey`), then the
 * shipped ones (`shownBadges`).
 */
export function profileBadgesShown<T extends { type: BadgeType }>(
  profile: { profileKey: string; claimed: boolean },
  badges: T[],
): T[] {
  if (!profile.claimed || !isBadgeEligibleKey(profile.profileKey)) return [];
  return shownBadges(badges);
}

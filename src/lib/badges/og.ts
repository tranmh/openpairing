import type { BadgeType } from "@/generated/prisma/client";
import { getEmailTranslations } from "@/lib/email/locale";
import { isShippedBadge } from "./catalog";
import { isBadgeEligibleKey } from "./eligibility";

/**
 * The text of a badge's share image (/api/og/badge/[id]). OG images render
 * outside a request locale, so — like the sibling OG routes — in German,
 * the site default (`getEmailTranslations`: the object form, no headers()).
 * Null when the player page would not show the badge: an unshipped type, a
 * profile nobody has claimed, one keyed by an email hash, or one without
 * consent OPT_IN (resolvePlayerProfile shows only those).
 */
export async function badgeOgText(badge: {
  type: BadgeType;
  profile: {
    profileKey: string;
    displayName: string | null;
    claimedByUserId: string | null;
    claimedByUser: { name: string | null } | null;
    consent: "NONE" | "OPT_IN" | "OPT_OUT";
  };
}): Promise<{ title: string; name: string } | null> {
  if (!isShippedBadge(badge.type) || !badge.profile.claimedByUserId) return null;
  if (!isBadgeEligibleKey(badge.profile.profileKey) || badge.profile.consent !== "OPT_IN") return null;
  const t = await getEmailTranslations("de", "badges");
  return {
    title: t(`${badge.type}.title`),
    name: badge.profile.displayName ?? badge.profile.claimedByUser?.name ?? "Player",
  };
}

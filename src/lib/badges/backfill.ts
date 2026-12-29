import { db } from "@/lib/db";
import { syncBadgesForProfile, type BadgeSyncResult } from "./award";
import { isBadgeEligibleKey } from "./eligibility";

export interface BackfillTotals extends BadgeSyncResult {
  profiles: number;
}

/**
 * Sync the badges of every claimed PlayerProfile keyed by a real identity
 * (scripts/backfill-badges.ts; email-hash keys are passed by):
 * the profiles claimed before the badge writer shipped. Idempotent — the
 * sync reconciles, so a second run awards nothing. Pages by id.
 */
export async function backfillBadges(options: {
  dryRun: boolean;
  pageSize?: number;
  log?: (line: string) => void;
}): Promise<BackfillTotals> {
  const { dryRun, pageSize = 200, log = console.log } = options;
  const totals: BackfillTotals = { profiles: 0, awarded: 0, revoked: 0 };
  let cursor: string | null = null;
  for (;;) {
    const page: Array<{ id: string; profileKey: string }> = await db.playerProfile.findMany({
      where: { claimedByUserId: { not: null } },
      select: { id: true, profileKey: true },
      orderBy: { id: "asc" },
      take: pageSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) break;
    for (const profile of page) {
      // An email-hash key is not one person: no badges (isBadgeEligibleKey).
      if (!isBadgeEligibleKey(profile.profileKey)) continue;
      const r = await syncBadgesForProfile(profile.id, profile.profileKey, { dryRun });
      totals.profiles += 1;
      totals.awarded += r.awarded;
      totals.revoked += r.revoked;
      if (r.awarded || r.revoked) {
        log(`${dryRun ? "WOULD " : ""}sync ${profile.profileKey}: +${r.awarded} -${r.revoked}`);
      }
    }
    cursor = page[page.length - 1].id;
  }
  return totals;
}

import { parsePlayerProfileKey } from "@/lib/profile/key";

/**
 * Whether a profile may hold achievement badges
 * (docs/plans/player-journey-bundle.md, D2): only a profile keyed by a real
 * identity — a FIDE id (`fide-`), a DSB PKZ + index (`dsb-`) or a national
 * id (`nat-`). An `email-<hash>` key is derived from a registration address,
 * which a family often shares (one parent's address for several children):
 * the games of different people would earn one profile's badges. Such a
 * profile gets none — the writer skips it, the wall, the share image and the
 * report show none, the backfill passes it by. Open issue: per-person
 * identity on shared addresses (docs/plans/open-issues-after-refactoring.md).
 */
export function isBadgeEligibleKey(profileKey: string | null | undefined): profileKey is string {
  if (!profileKey) return false;
  const parsed = parsePlayerProfileKey(profileKey);
  return parsed !== null && parsed.type !== "email";
}

import type { BadgeType, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { aggregateTournaments } from "@/lib/profile/aggregate";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { BADGE_CATALOG } from "./catalog";
import { detectBadges } from "./detect";
import { isBadgeEligibleKey } from "./eligibility";

/**
 * The badge writer (docs/plans/player-journey-bundle.md, D2). Nothing else
 * writes AchievementBadge rows (the profile erasure deletes them).
 *
 * Triggers: a tournament reaching COMPLETED (`fireTournamentCompleted`,
 * src/lib/tournament-completed-hooks.ts) and a profile claim; the backfill
 * script `scripts/backfill-badges.ts` for profiles claimed before this
 * shipped. Every call reconciles the whole profile, so a missed or repeated
 * trigger does no harm.
 */

export interface BadgeSyncResult {
  awarded: number;
  revoked: number;
}

/** `{ tournamentId }` for a per-tournament badge, `{}` for a cumulative one — the unique key needs one spelling. */
function canonicalPayload(type: BadgeType, payload: Record<string, unknown>): Prisma.InputJsonObject {
  return BADGE_CATALOG[type].category === "PER_TOURNAMENT" ? { tournamentId: String(payload.tournamentId) } : {};
}

function payloadTournamentId(payload: Prisma.JsonValue): string | null {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const id = (payload as Record<string, unknown>).tournamentId;
    return typeof id === "string" ? id : null;
  }
  return null;
}

/**
 * Aggregate → detect → one transaction: add the earned badges (the
 * (profileId, type, payload) key skips the ones already held) and delete
 * the per-tournament badges of tournaments in the aggregate that are no
 * longer earned (a result corrected after a reopen). A tournament outside
 * the aggregate (consent withdrawn, deleted) keeps its badges; cumulative
 * badges are never revoked.
 */
export async function syncBadgesForProfile(
  profileId: string,
  profileKey: string,
  options: { dryRun?: boolean } = {},
): Promise<BadgeSyncResult> {
  // An email-hash key is not one person (isBadgeEligibleKey): no badges.
  if (!isBadgeEligibleKey(profileKey)) return { awarded: 0, revoked: 0 };
  // Every entered result, as the dashboard sees it (team leagues, Phase 6
  // item 7): a badge is a durable award written when a tournament completes,
  // not a live view. A tournament completes only once its rounds do, and a
  // round never completes on an unanswered or disputed captain entry (review
  // M1); what can still await approval then is a report both sides agreed on
  // (CONFIRMED). The approval re-syncs nothing, so holding such a result back
  // here would lose the badge for good. A director's later correction is
  // reconciled by the next sync (a stale per-tournament badge is revoked).
  const tournaments = await aggregateTournaments(profileKey, { publicView: false });
  const detected = detectBadges(tournaments).map((b) => ({
    profileId,
    type: b.type,
    payload: canonicalPayload(b.type, b.payload),
  }));
  const earned = new Set(detected.map((b) => `${b.type}|${String(b.payload.tournamentId ?? "")}`));
  const inAggregate = new Set(tournaments.map((t) => t.tournamentId));

  return db.$transaction(async (tx) => {
    // Re-read the profile under a share lock: the profile erasure cron may
    // have unclaimed (or a merge deleted) it since the caller read it, and
    // its badges must not come back. Nothing is written unless it is still
    // claimed with a real-identity key.
    const [current] = await tx.$queryRaw<Array<{ profileKey: string; claimedByUserId: string | null }>>`
      SELECT "profileKey", "claimedByUserId" FROM "PlayerProfile" WHERE "id" = ${profileId} FOR SHARE`;
    if (!current || !current.claimedByUserId || !isBadgeEligibleKey(current.profileKey)) {
      return { awarded: 0, revoked: 0 };
    }

    const held = await tx.achievementBadge.findMany({
      where: { profileId },
      select: { id: true, type: true, payload: true },
    });
    const stale = held
      .filter((b) => BADGE_CATALOG[b.type]?.category === "PER_TOURNAMENT")
      .filter((b) => {
        const tournamentId = payloadTournamentId(b.payload);
        return tournamentId !== null && inAggregate.has(tournamentId) && !earned.has(`${b.type}|${tournamentId}`);
      })
      .map((b) => b.id);

    if (options.dryRun) {
      const heldKeys = new Set(held.map((b) => `${b.type}|${payloadTournamentId(b.payload) ?? ""}`));
      const fresh = detected.filter((b) => !heldKeys.has(`${b.type}|${String(b.payload.tournamentId ?? "")}`));
      return { awarded: fresh.length, revoked: stale.length };
    }

    const awarded = detected.length
      ? (await tx.achievementBadge.createMany({ data: detected, skipDuplicates: true })).count
      : 0;
    const revoked = stale.length
      ? (await tx.achievementBadge.deleteMany({ where: { id: { in: stale } } })).count
      : 0;
    return { awarded, revoked };
  });
}

/**
 * Sync the badges of every EXISTING, CLAIMED PlayerProfile among the
 * tournament's players (by derived profile key, real identities only:
 * `isBadgeEligibleKey`). Never creates a profile: a person who has not
 * claimed one gets no badges, as before. A test copy is skipped.
 */
export async function syncBadgesForTournament(tournamentId: string): Promise<{ profiles: number }> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, isTestCopy: true },
  });
  if (!tournament || tournament.isTestCopy) return { profiles: 0 };

  const players = await db.player.findMany({
    where: { tournamentId },
    select: { fideId: true, pkz: true, dwzIndex: true, nationalId: true, email: true },
  });
  const keys = [
    ...new Set(players.map(derivePlayerProfileKey).filter((k): k is string => k !== null && isBadgeEligibleKey(k))),
  ];
  if (keys.length === 0) return { profiles: 0 };

  const profiles = await db.playerProfile.findMany({
    // Claimed profiles only: the profile erasure cron unclaims a profile and
    // deletes its badges — they must not come back.
    where: { profileKey: { in: keys }, claimedByUserId: { not: null } },
    select: { id: true, profileKey: true },
  });
  for (const profile of profiles) {
    await syncBadgesForProfile(profile.id, profile.profileKey);
  }
  return { profiles: profiles.length };
}

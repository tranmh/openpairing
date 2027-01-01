/**
 * Phase B of returning-player-to-player-account plan: helpers that link a
 * Player row to a User and (optionally) auto-claim a matching PlayerProfile.
 *
 * Pure-ish: every DB call goes through `db` so tests can mock the client.
 * `passwordHash` is set to `null` for newly-created Users — Phase C
 * (passwordless sign-in) is their login path until they set one.
 */

import { db } from "@/lib/db";
import { ACCOUNT_ROLE } from "@/lib/roles";
import { isUniqueViolation } from "@/lib/db-errors";

export type RegistrantRelationshipLike = "SELF" | "PARENT" | "COACH" | "OTHER" | null | undefined;

export interface PlayerUser {
  id: string;
  email: string;
  role: "ADMIN" | "ARBITER" | "PLAYER";
}

/**
 * Find an existing User by email or create a fresh passwordless one. Email is
 * case-normalised. Idempotent under concurrent calls with the same email.
 *
 * Concurrency contract:
 *   1. Fast path: read-then-return when the User already exists.
 *   2. Slow path: try to create; if Prisma raises P2002 (another caller
 *      created the row in the gap between our findUnique and create) we
 *      re-read and return the row that won the race. We deliberately do
 *      NOT swallow other errors — only the unique-violation case is the
 *      known race window.
 *
 * Phase C: newly-created Users have `passwordHash = null` —
 * authentication is exclusively via the USER_AUTH magic-link path
 * (see /api/auth/email-link). The credentials provider rejects null hashes.
 */
export async function findOrCreatePlayerUser(
  emailRaw: string,
  name?: string
): Promise<PlayerUser> {
  const email = emailRaw.toLowerCase().trim();
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    return {
      id: existing.id,
      email: existing.email,
      role: existing.role as PlayerUser["role"],
    };
  }

  try {
    const created = await db.user.create({
      data: {
        email,
        name: name?.trim() || email.split("@")[0] || email,
        role: ACCOUNT_ROLE,
        passwordHash: null,
      },
    });
    return {
      id: created.id,
      email: created.email,
      role: created.role as PlayerUser["role"],
    };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Lost the create race — another concurrent registration for the same
    // email created the User between our findUnique and create. Re-read
    // and return the winner. The row is guaranteed to exist now.
    const winner = await db.user.findUnique({ where: { email } });
    if (!winner) {
      // Should be unreachable: P2002 means a row with this email exists.
      throw err;
    }
    return {
      id: winner.id,
      email: winner.email,
      role: winner.role as PlayerUser["role"],
    };
  }
}

/**
 * Decide whether the registrant's relationship justifies an automatic
 * PlayerProfile claim. Returns true ONLY for `SELF` (and treats null/undefined
 * as SELF — pre-Phase-A players had no relationship metadata, so they're
 * assumed to be self-registrations).
 *
 * For PARENT/COACH/OTHER, claim must be explicit (parent acts as guardian
 * via /account/profile "Players in your care" → "Claim this player's
 * profile" — that's the deliberate signal). This preserves kid autonomy.
 */
export function shouldAutoClaim(relationship: RegistrantRelationshipLike): boolean {
  if (relationship === null || relationship === undefined) return true;
  return relationship === "SELF";
}

/**
 * Auto-claim the PlayerProfile matching the given profileKey for `userId`.
 * Returns the resulting PlayerProfile id, or null when the profile is
 * already claimed by a *different* user (the caller has no business
 * touching it; manual conflict resolution required).
 *
 * Behavior:
 * - No PlayerProfile row → create one claimed by `userId`.
 * - Unclaimed PlayerProfile (claimedByUserId IS NULL) → set claim to `userId`.
 * - Already claimed by `userId` → no-op, return its id.
 * - Already claimed by *different* user → return null (caller decides what to do).
 *
 * Concurrency contract: PlayerProfile.profileKey is unique. Two parallel
 * approvals can both observe `existing == null` and both attempt to
 * `create()`; the loser hits P2002. We catch that exact code, re-read the
 * winner's row, and apply the same branching logic against it.
 */
export async function autoClaimMatchingProfile(
  profileKey: string,
  userId: string
): Promise<string | null> {
  const existing = await db.playerProfile.findUnique({ where: { profileKey } });

  if (!existing) {
    try {
      const created = await db.playerProfile.create({
        data: {
          profileKey,
          claimedByUserId: userId,
          claimedAt: new Date(),
          consent: "OPT_IN",
        },
      });
      return created.id;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Lost the create race. Re-read and fall through to the regular
      // "row exists" branching with the winner's row.
      const winner = await db.playerProfile.findUnique({ where: { profileKey } });
      if (!winner) throw err;
      return resolveExistingClaim(winner.id, winner.claimedByUserId, userId);
    }
  }

  return resolveExistingClaim(existing.id, existing.claimedByUserId, userId);
}

async function resolveExistingClaim(
  profileId: string,
  currentClaimedByUserId: string | null,
  userId: string,
): Promise<string | null> {
  if (!currentClaimedByUserId) {
    await db.playerProfile.update({
      where: { id: profileId },
      data: {
        claimedByUserId: userId,
        claimedAt: new Date(),
        consent: "OPT_IN",
      },
    });
    return profileId;
  }

  if (currentClaimedByUserId === userId) {
    return profileId;
  }

  // Claimed by someone else — not our place to override.
  return null;
}

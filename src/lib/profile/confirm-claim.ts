import { db } from "@/lib/db";
import { ACCOUNT_ROLE } from "@/lib/roles";
import { fireBadgeSyncForProfile } from "@/lib/badges/fire";

export type ConfirmProfileClaimResult =
  | { status: "claimed"; profileKey: string }
  | { status: "conflict" };

/**
 * Bind a verified PROFILE_CLAIM magic-link to the User owning its email.
 *
 * Enforces the same invariant as the by-code claim path: a profile that is
 * already claimed by a DIFFERENT user is never rebound — the legitimate
 * owner must initiate a transfer themselves. Without this check, anyone who
 * passes the email-mode identity gate could hijack an already-claimed
 * profile (the upsert would silently overwrite `claimedByUserId`).
 *
 * The token is consumed in every outcome (single-use semantics).
 */
export async function confirmProfileClaim(verified: {
  email: string;
  profileKey: string;
  tokenId: string;
}): Promise<ConfirmProfileClaimResult> {
  const { profileKey, tokenId } = verified;
  // The PROFILE_CLAIM token stores the raw on-file Player.email (the claim
  // route copies `matched.email` verbatim), which may be mixed-case. Every
  // other User-creation path (findOrCreatePlayerUser, splitPlayer,
  // createUserAuthToken) lowercases + trims first — without doing the same
  // here the upsert misses the canonical row and mints a DUPLICATE
  // case-variant User, binding the profile claim to an account the player's
  // normal (normalized) login paths can never resolve.
  const email = verified.email.toLowerCase().trim();

  // Find or create User for this email. Two concurrent magic-link clicks
  // for the same brand-new email both pass a findUnique gate; without
  // upsert the loser hits a P2002 unique-violation and 500s. Upsert is
  // the canonical fix — Prisma resolves the race at the SQL level.
  const user = await db.user.upsert({
    where: { email },
    create: {
      email,
      name: email.split("@")[0],
      role: ACCOUNT_ROLE,
      // Phase C: passwordless — User logs in via /api/auth/email-link.
      passwordHash: null,
    },
    update: {},
  });

  const existing = await db.playerProfile.findUnique({
    where: { profileKey },
  });
  if (existing?.claimedByUserId && existing.claimedByUserId !== user.id) {
    await db.magicLinkToken.delete({ where: { id: tokenId } });
    return { status: "conflict" };
  }

  const profile = await db.playerProfile.upsert({
    where: { profileKey },
    create: {
      profileKey,
      claimedByUserId: user.id,
      claimedAt: new Date(),
      consent: "OPT_IN",
    },
    update: {
      claimedByUserId: user.id,
      claimedAt: new Date(),
      consent: "OPT_IN",
    },
  });

  // Consume the token
  await db.magicLinkToken.delete({ where: { id: tokenId } });

  // The badges earned before the claim (D2); fire-and-forget.
  fireBadgeSyncForProfile(profile.id, profileKey);

  return { status: "claimed", profileKey };
}

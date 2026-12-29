/**
 * Who a portal request speaks for (docs/plans/offline-single-binary.md,
 * Phase 4 D): the e-mail portal session (every player with that address), or
 * a slip session (exactly one player). The routes that accept a slip — the
 * portal view, result submit / confirm, check-in, online play — read the
 * e-mail first (unchanged) and fall back to the slip; every other portal
 * route stays e-mail only.
 */
import { sameEmail } from "@/lib/email/address";
import { portalActor, type Actor } from "@/lib/audit/actor";
import { getSlipPlayerId } from "./session";

export type PortalIdentity = { kind: "email"; email: string } | { kind: "slip"; playerId: string };

/** The identity of this request: the e-mail cookie's (read by the caller), else the slip session's. */
export async function portalIdentity(tournamentId: string, email: string | null): Promise<PortalIdentity | null> {
  if (email) return { kind: "email", email };
  const playerId = await getSlipPlayerId(tournamentId);
  return playerId ? { kind: "slip", playerId } : null;
}

/** Whether `player` is one this identity speaks for. */
export function identityOwnsPlayer(identity: PortalIdentity, player: { id: string; email: string | null }): boolean {
  return identity.kind === "email" ? sameEmail(player.email, identity.email) : player.id === identity.playerId;
}

/** `ResultSubmission.submittedByEmail` of a submission made with this identity. */
export function identitySubmitter(identity: PortalIdentity): string {
  return identity.kind === "email" ? identity.email : `slip:${identity.playerId}`;
}

/** Whether `submittedByEmail` was written by this identity (a confirmer must be the other side). */
export function identityIsSubmitter(identity: PortalIdentity, submittedByEmail: string, submittedForPlayerId: string): boolean {
  if (identity.kind === "email") return sameEmail(submittedByEmail, identity.email);
  return submittedByEmail === identitySubmitter(identity) || submittedForPlayerId === identity.playerId;
}

/** The audit actor: the e-mail's hash, or the slip's player. */
export function identityActor(identity: PortalIdentity): Actor {
  return identity.kind === "email" ? portalActor(identity.email) : { kind: "PORTAL_PLAYER", emailHash: `slip:${identity.playerId}` };
}

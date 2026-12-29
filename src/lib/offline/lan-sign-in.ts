/**
 * Password sign-in from another device (docs/plans/offline-single-binary.md,
 * Phase 4 B and threat model points 1–2). Called by the Credentials
 * provider's `authorize()` (src/lib/auth.ts) — true at once outside the
 * profile.
 *
 * In the profile a request from a non-loopback peer may sign in only while
 * the owner switched on "arbiter sign-in from other devices", and never into
 * an admin-tier account (the local owner works at the laptop). A refusal
 * looks like a wrong password (`authorize` returns null): the login form
 * shows its usual message; the Offline & Sync page explains the switch.
 */
import { lanOn, lanSettingsNow } from "./lan";
import { isOfflineProfile } from "./profile";
import { PEER_HEADER, peerIsLoopback } from "./request-guard";

type HeaderSource = { headers?: { get(name: string): string | null } } | undefined | null;

/** Before any lookup: may this request try a password at all? */
export function lanSignInAttemptAllowed(request: HeaderSource): boolean {
  if (!isOfflineProfile()) return true;
  const peer = request?.headers?.get(PEER_HEADER) ?? null;
  if (peerIsLoopback(peer, lanOn())) return true;
  return lanSettingsNow().arbiterSignIn;
}

/** After the password matched: may this account sign in from this peer? */
export function lanSignInRoleAllowed(request: HeaderSource, role: string): boolean {
  if (!isOfflineProfile()) return true;
  const peer = request?.headers?.get(PEER_HEADER) ?? null;
  if (peerIsLoopback(peer, lanOn())) return true;
  return role !== "ADMIN" && role !== "SUPER_ADMIN" && lanSettingsNow().arbiterSignIn;
}

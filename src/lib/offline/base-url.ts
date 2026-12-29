/**
 * The base URL of server-made links in the offline profile
 * (docs/plans/offline-single-binary.md, Phase 1 + Phase 4 A), or null outside
 * it (the hosted rule applies). With "allow other devices" on, links that
 * leave this screen — access slips, kiosk and share QR codes, report links —
 * must reach this laptop from a phone: the LAN address. Otherwise the
 * launcher's loopback URL (`offlineBaseUrl`).
 *
 * The owner's one-time sign-in link and its redirect stay on loopback
 * whatever the LAN does (`loopbackBaseUrl`, threat model point 2).
 */
import { lanBaseUrl, lanOn, loopbackBaseUrl } from "./lan";
import { isOfflineProfile, offlineBaseUrl, type ProfileEnv } from "./profile";

export function offlineServerBaseUrl(env: ProfileEnv = process.env): string | null {
  if (!isOfflineProfile(env)) return null;
  return lanBaseUrl(env) ?? offlineBaseUrl(env);
}

/** Where the owner's sign-in verification redirects to: loopback in the profile, null outside it. */
export function offlineOwnerRedirectBase(env: ProfileEnv = process.env): string | null {
  return isOfflineProfile(env) ? loopbackBaseUrl(env) : null;
}

/**
 * Where an access slip's QR code may point (Phase 4 C): outside the profile
 * the hosted base URL (null here: the caller's `getServerBaseUrl`); in the
 * profile the LAN address, or why other devices cannot reach this laptop —
 * "allow other devices" off, or no network address.
 */
export type SlipLinkBase = { reachable: true; base: string } | { reachable: false; reason: "lanOff" | "noAddress"; base: string };

export function offlineSlipLinkBase(env: ProfileEnv = process.env): SlipLinkBase | null {
  if (!isOfflineProfile(env)) return null;
  const lan = lanBaseUrl(env);
  if (lan) return { reachable: true, base: lan };
  return { reachable: false, reason: lanOn(env) ? "noAddress" : "lanOff", base: loopbackBaseUrl(env) };
}

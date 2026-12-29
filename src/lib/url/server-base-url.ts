/**
 * The single source of truth for the base URL of every server-generated link:
 * emails (magic links, registration approval, password reset), post-verify
 * redirects, notifications, QR codes and report links.
 *
 * In **production the value is hardcoded** to the canonical public URL and the
 * environment is ignored entirely. This is deliberate: a missing or stale
 * `NEXTAUTH_URL` previously made the code fall back to `http://localhost:3000`,
 * which baked unreachable localhost links into real users' emails ("Diese
 * Seite ist nicht erreichbar"). Production correctness must not depend on an
 * env var being present and correct in the running container.
 *
 * Outside production (local dev, tests) `NEXTAUTH_URL` overrides the default,
 * falling back to localhost. That override path exists only for developers —
 * it can never affect production users.
 */
import { offlineServerBaseUrl } from "@/lib/offline/base-url";

export const PRODUCTION_BASE_URL = "https://openpairing.org";

export function getServerBaseUrl(): string {
  // The offline profile's server is this machine, also in its production build
  // (its LAN address while "allow other devices" is on: Phase 4).
  const offline = offlineServerBaseUrl();
  if (offline) return offline;
  if (process.env.NODE_ENV === "production") {
    return PRODUCTION_BASE_URL;
  }
  return process.env.NEXTAUTH_URL || "http://localhost:3000";
}

/**
 * The runtime profile switch of the offline build (docs/plans/offline-single-binary.md,
 * "Profile, not fork"): `OPENPAIRING_PROFILE=offline` runs this code base as
 * the single-laptop server (PGlite, no hosted services). Unset — the hosted
 * platform — nothing of the offline profile runs.
 *
 * Dependency-free on purpose: imported by `src/lib/db.ts`, `src/proxy.ts`
 * (Node.js proxy runtime), the instrumentation hook and the "off in the
 * profile" seams. No Node built-ins, no other module.
 */

/** `process.env` or a test's stand-in. */
export type ProfileEnv = Readonly<Record<string, string | undefined>>;

/** The variable and the value that switch the offline profile on. */
export const OFFLINE_PROFILE_VAR = "OPENPAIRING_PROFILE";
export const OFFLINE_PROFILE_VALUE = "offline";

/** True when this process runs the offline profile. */
export function isOfflineProfile(env: ProfileEnv = process.env): boolean {
  return env[OFFLINE_PROFILE_VAR] === OFFLINE_PROFILE_VALUE;
}

/**
 * The environment variables `validateEnv` requires in the offline profile,
 * or null outside it (the hosted list applies). No `DATABASE_URL`: the
 * database is PGlite in the data directory. `AUTH_SECRET` is generated and
 * stored in the data directory by the start-up before `validateEnv` runs.
 */
export function offlineRequiredEnvVars(env: ProfileEnv = process.env): readonly string[] | null {
  return isOfflineProfile(env) ? ["AUTH_SECRET"] : null;
}

/**
 * The base URL of server-made links in the offline profile, or null outside
 * it. The hosted platform hard-codes https://openpairing.org in production
 * (src/lib/url/server-base-url.ts); the offline server is this machine:
 * `NEXTAUTH_URL` when the launcher set it, else localhost on `PORT`.
 */
export function offlineBaseUrl(env: ProfileEnv = process.env): string | null {
  if (!isOfflineProfile(env)) return null;
  const explicit = env.NEXTAUTH_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const port = env.PORT?.trim() || "3000";
  return `http://localhost:${port}`;
}

/**
 * Whether cookies are `Secure` (and the session cookie `__Secure-` prefixed).
 * Hosted: in production, as before. Offline profile: never — the binary
 * speaks plain http (loopback, and with "allow other devices" a LAN address,
 * where a browser drops a `Secure` cookie; docs/plans/offline-single-binary.md,
 * Phase 4 threat model, point 9).
 */
export function cookiesSecure(env: ProfileEnv = process.env): boolean {
  return env.NODE_ENV === "production" && !isOfflineProfile(env);
}

/** The Auth.js session cookie's name under `cookiesSecure`. */
export function sessionCookieName(env: ProfileEnv = process.env): string {
  return cookiesSecure(env) ? "__Secure-authjs.session-token" : "authjs.session-token";
}

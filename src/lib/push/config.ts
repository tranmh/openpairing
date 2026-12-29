/**
 * Web push configuration (docs/plans/web-push-notifications.md §2): the three
 * VAPID environment variables. The feature is on only when all three are set;
 * with none it is simply hidden (no "Notify me" button, nothing sent). Some
 * but not all of them is a half-done setup, which `validateEnv` warns about
 * at startup (`pushConfigWarning`) instead of failing.
 *
 * Generate the keys once with `npx web-push generate-vapid-keys`.
 */

import { isOffInOfflineProfile } from "@/lib/offline/features";

export const PUSH_ENV_VARS = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const;

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  /** A `mailto:` or `https:` URL the push services may contact. */
  subject: string;
}

/** `process.env` or a test's stand-in. */
type PushEnv = Readonly<Record<string, string | undefined>>;

function read(env: PushEnv, name: (typeof PUSH_ENV_VARS)[number]): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

/** The VAPID details, or null when any of the three variables is unset. */
export function getPushConfig(env: PushEnv = process.env): PushConfig | null {
  // Off in the offline profile (docs/plans/offline-single-binary.md).
  if (isOffInOfflineProfile("webPush", env)) return null;
  const publicKey = read(env, "VAPID_PUBLIC_KEY");
  const privateKey = read(env, "VAPID_PRIVATE_KEY");
  const subject = read(env, "VAPID_SUBJECT");
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** Whether push notifications are configured on this installation. */
export function pushEnabled(env: PushEnv = process.env): boolean {
  return getPushConfig(env) !== null;
}

/**
 * Startup warning for a partial VAPID setup: some but not all three
 * variables set, so push stays off although the operator meant to turn it
 * on. Null when all or none are set.
 */
export function pushConfigWarning(env: PushEnv = process.env): string | null {
  const missing = PUSH_ENV_VARS.filter((name) => !read(env, name));
  if (missing.length === 0 || missing.length === PUSH_ENV_VARS.length) return null;
  return (
    `Web push is only partly configured: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set. ` +
    "Push notifications stay off until all of VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are set."
  );
}

/**
 * Mail in the offline profile (docs/plans/offline-single-binary.md,
 * finding 11). The laptop sends no mail; `sendEmail` (src/lib/email.ts) asks
 * here first, one call.
 *
 * - Nothing of the mail is written to the log — no recipient, subject, body,
 *   link or token (the hosted "no SMTP_HOST" branch logs the recipient and
 *   subject, and with `EMAIL_DEV_LOG_LINKS=1` the links: none of that here,
 *   whatever the environment says).
 * - The answer is `{ ok: false }`: the mail was not sent. The callers that
 *   record a mail as sent (`ReminderSent` of the reminders, the
 *   tournament-completed mail's claim) release their record on it.
 * - The admin password reset hands the reset link to the admin instead
 *   (its route asks `isOffInOfflineProfile("mail")`, as for a missing
 *   SMTP_HOST).
 * - The user-triggered flows whose whole point is a mail never get here:
 *   they are refused with the explained refusal before (`unavailable-routes.ts`,
 *   feature `mail`). What does get here is a side effect (a registration's
 *   confirmation, an approval notice, a result-confirmation request, an admin
 *   alert): skipped silently, the request itself succeeds.
 */
import { isOffInOfflineProfile } from "./features";
import type { ProfileEnv } from "./profile";

/** `{ ok: false }` when the offline profile is on (the mail is skipped), else null. */
export function offlineMailNotSent(env: ProfileEnv = process.env): { ok: false } | null {
  return isOffInOfflineProfile("mail", env) ? { ok: false } : null;
}

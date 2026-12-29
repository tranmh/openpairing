import { sendEmail } from "@/lib/email";
import type { NotifyCategory } from "./categories";
import { computeFingerprint, shouldSend } from "./dedup";
import { adminAlertEmail, categorySubject } from "./templates";
import { resolveAdminRecipients } from "./admin-recipients";
import { isAdminNotifyEnabled } from "@/lib/app-settings";

export interface NotifyAdminInput {
  category: NotifyCategory;
  /** Stable string used to dedup repeat alerts. Same key within the dedup window suppresses re-mail. */
  fingerprintKey: string;
  /** Optional override for the email subject. If omitted, a translated default is used. */
  subject?: string;
  error?: unknown;
  context?: Record<string, unknown>;
}

function errorMessage(err: unknown): string | undefined {
  if (err === undefined || err === null) return undefined;
  if (err instanceof Error) {
    let out = err.stack ? `${err.message}\n\n${err.stack}` : err.message;
    // Unwrap the `cause` chain. Next.js wraps stream/render failures (e.g. the
    // E180 "failed to pipe response") so the top-level stack is a generic
    // forwarder; the actionable error lives in `cause`. Without this the alert
    // is undiagnosable.
    let cause: unknown = (err as { cause?: unknown }).cause;
    const seen = new Set<unknown>([err]);
    while (cause && !seen.has(cause)) {
      seen.add(cause);
      if (cause instanceof Error) {
        out += `\n\nCaused by: ${cause.stack ?? cause.message}`;
        cause = (cause as { cause?: unknown }).cause;
      } else {
        out += `\n\nCaused by: ${String(cause)}`;
        break;
      }
    }
    return out;
  }
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err, null, 2);
  } catch {
    return String(err);
  }
}

/**
 * Single entry point for sending failure notifications to the admin.
 *
 * Never throws. On any internal error (DB unreachable, SMTP misconfigured, etc.),
 * logs to console and returns silently — we must never recurse into ourselves.
 */
export async function notifyAdmin(input: NotifyAdminInput): Promise<void> {
  // The runtime setting notify.adminEnabled, else ADMIN_NOTIFICATION_ENABLED
  // (src/lib/app-settings.ts); a failing read falls back and never throws.
  if (!(await isAdminNotifyEnabled())) return;
  try {
    const fingerprint = computeFingerprint(input.category, input.fingerprintKey);
    const errMsg = errorMessage(input.error);
    const baseSubject =
      input.subject ?? (await categorySubject(input.category, input.context));

    const decision = await shouldSend(fingerprint, {
      category: input.category,
      subject: baseSubject,
      lastError: errMsg,
    });
    if (!decision.send) return;

    const html = await adminAlertEmail({
      category: input.category,
      subject: baseSubject,
      errorMessage: errMsg,
      context: input.context,
      occurrenceCount: decision.count,
    });

    const recipients = await resolveAdminRecipients();
    if (recipients.length === 0) {
      // Nothing configured — log once at debug level and exit. Better than
      // routing alerts to a personal mailbox.
      console.warn(
        "[Notify] notifyAdmin: no recipient resolved " +
          "(set ADMIN_NOTIFICATION_EMAIL or create a SUPER_ADMIN user). " +
          `Alert dropped: ${baseSubject}`,
      );
      return;
    }
    await sendEmail({ to: recipients.join(","), subject: baseSubject, html });
  } catch (err) {
    console.error("[Notify] notifyAdmin internal failure (suppressed):", err);
  }
}

import { Cron } from "croner";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { dailySummaryEmail } from "./templates";
import { resolveAdminRecipients } from "./admin-recipients";
import { isAdminNotifyEnabled } from "@/lib/app-settings";

let job: Cron | null = null;

/**
 * Daily digest at 06:30 Europe/Berlin: counts of suppressed errors over the last 24h.
 * Only sends an email if there is at least one suppressed event — silence is golden.
 */
export function startDailySummaryCron(): void {
  if (job) return;

  job = new Cron("30 6 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await runDailySummary();
    } catch (error) {
      console.error("[Notify Summary] Cron failed:", error);
    }
  });

  console.log("[Notify Summary] Cron scheduled: daily 06:30 Europe/Berlin");
}

export async function runDailySummary(): Promise<void> {
  // The runtime setting notify.adminEnabled, else ADMIN_NOTIFICATION_ENABLED
  // (src/lib/app-settings.ts); a failing read falls back and never throws.
  if (!(await isAdminNotifyEnabled())) return;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const rows = await db.errorNotification.findMany({
    where: {
      pendingCount: { gt: 0 },
      lastSeenAt: { gte: since },
    },
    orderBy: { pendingCount: "desc" },
    take: 100,
    select: {
      category: true,
      subject: true,
      pendingCount: true,
      lastSeenAt: true,
    },
  });

  if (rows.length === 0) return;

  const recipients = await resolveAdminRecipients();
  if (recipients.length === 0) {
    console.warn(
      "[Notify Summary] no recipient resolved; digest not sent. " +
        "Set ADMIN_NOTIFICATION_EMAIL or create a SUPER_ADMIN user.",
    );
    return;
  }

  const html = await dailySummaryEmail({ rows });
  await sendEmail({
    to: recipients.join(","),
    subject: `[OpenPairing] Daily error digest (${rows.length} suppressed)`,
    html,
  });

  await db.errorNotification.updateMany({
    where: {
      pendingCount: { gt: 0 },
      lastSeenAt: { gte: since },
    },
    data: { pendingCount: 0 },
  });
}

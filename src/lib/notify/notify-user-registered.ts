import { getTranslations } from "next-intl/server";
import { sendEmail } from "@/lib/email";
import { newUserEmail, type NewUserRole } from "./templates";
import { resolveAdminRecipients } from "./admin-recipients";
import { isAdminNotifyEnabled } from "@/lib/app-settings";
import { defaultLocale } from "@/i18n/config";

export interface NotifyUserRegisteredInput {
  name: string;
  email: string;
  role: NewUserRole;
  totalUsers: number;
  registeredAt?: Date;
}

export async function notifyUserRegistered(
  input: NotifyUserRegisteredInput,
): Promise<void> {
  // The runtime setting notify.adminEnabled, else ADMIN_NOTIFICATION_ENABLED
  // (src/lib/app-settings.ts); a failing read falls back and never throws.
  if (!(await isAdminNotifyEnabled())) return;
  try {
    // Fire-and-forget from POST /api/auth/register (see register/route.ts) —
    // the request scope may be gone by the time this awaits, so pin the
    // locale instead of going through requestLocale → headers().
    const t = await getTranslations({ locale: defaultLocale, namespace: "notifications" });
    const subjectKey =
      input.role === "ARBITER" ? "newArbiterSubject" : "newPlayerSubject";
    const subject = `[OpenPairing] ${t(subjectKey, { name: input.name })}`;
    const html = await newUserEmail({
      name: input.name,
      email: input.email,
      role: input.role,
      totalUsers: input.totalUsers,
      registeredAt: input.registeredAt ?? new Date(),
    });
    const recipients = await resolveAdminRecipients();
    if (recipients.length === 0) {
      console.warn(
        "[Notify] notifyUserRegistered: no recipient resolved; skipping. " +
          "Set ADMIN_NOTIFICATION_EMAIL or create a SUPER_ADMIN user.",
      );
      return;
    }
    await sendEmail({ to: recipients.join(","), subject, html });
  } catch (err) {
    console.error("[Notify] notifyUserRegistered failed (suppressed):", err);
  }
}

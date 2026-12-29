import Link from "next/link";
import { useTranslations } from "next-intl";

/**
 * Shown above every admin page while admin notifications are off
 * (`notify.adminEnabled`, else ADMIN_NOTIFICATION_ENABLED=false): 5xx and job
 * failures alert nobody. A SUPER_ADMIN gets the link to the switch.
 */
export function AdminAlertsOffBanner({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const t = useTranslations("admin.settings");
  return (
    <div
      role="status"
      data-testid="admin-alerts-off-banner"
      className="mb-6 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <span className="font-medium">{t("alertsOffBanner")}</span>{" "}
      {isSuperAdmin ? (
        <Link href="/admin/system" className="underline underline-offset-2">
          {t("alertsOffBannerLink")}
        </Link>
      ) : null}
    </div>
  );
}

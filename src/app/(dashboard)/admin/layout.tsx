import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/current-user";
import { isAdminTier } from "@/lib/roles";
import { getTranslations } from "next-intl/server";
import { AdminTabs } from "@/components/admin/admin-tabs";
import { PageHeader } from "@/components/board-grid/page-header";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { isAdminNotifyEnabled } from "@/lib/app-settings";
import { AdminAlertsOffBanner } from "@/components/admin/admin-alerts-off-banner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("admin") }) };
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // DB-authoritative role — never the JWT claim, which can be stale (a user
  // promoted after their last login). isAdminTier() admits both ADMIN and
  // SUPER_ADMIN (a strict superset); a bare `role !== "ADMIN"` would redirect
  // SUPER_ADMIN away.
  const role = await getCurrentUserRole();
  if (!role) redirect("/login");
  if (!isAdminTier(role)) redirect("/tournaments");

  const t = await getTranslations("admin");
  // Admin notifications off (runtime setting, else the environment): say so
  // on every admin page. Never throws: a failing read gives the env value.
  const alertsOff = !(await isAdminNotifyEnabled());

  return (
    <div className="bg">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <AdminTabs isSuperAdmin={role === "SUPER_ADMIN"} />
      <div style={{ padding: "24px 32px" }}>
        {alertsOff ? <AdminAlertsOffBanner isSuperAdmin={role === "SUPER_ADMIN"} /> : null}
        {children}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

// The system and audit surfaces are SUPER_ADMIN-only (env-var presence and
// DB diagnostics; the user-management trail) — those pages redirect plain
// ADMIN, so don't show the tabs.
const tabs = [
  { href: "/admin/jobs", labelKey: "tabJobs", superAdminOnly: false },
  { href: "/admin/clubs", labelKey: "tabClubs", superAdminOnly: false },
  { href: "/admin/system", labelKey: "tabSystem", superAdminOnly: true },
  { href: "/admin/users", labelKey: "tabUsers", superAdminOnly: false },
  { href: "/admin/audit", labelKey: "tabAudit", superAdminOnly: true },
];

export function AdminTabs({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const t = useTranslations("admin");
  const pathname = usePathname();

  return (
    <div className="bg-tabs" role="tablist">
      {tabs
        .filter((tab) => isSuperAdmin || !tab.superAdminOnly)
        .map((tab) => {
          const active =
            pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`t ${active ? "on" : ""}`}
              role="tab"
              aria-selected={active}
            >
              {t(tab.labelKey)}
            </Link>
          );
        })}
    </div>
  );
}

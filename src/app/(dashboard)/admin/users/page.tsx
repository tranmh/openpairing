import type { Metadata } from "next";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { getCurrentUserRole } from "@/lib/current-user";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { UserTable } from "@/components/admin/user-table";
import { buildPageTitle } from "@/lib/metadata/page-title";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("adminUsers") }) };
}

export default async function AdminUsersPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  // DB-authoritative role — drives which promote/demote actions UserTable
  // offers. The JWT claim can be stale (e.g. a SUPER_ADMIN promoted after
  // login), which would wrongly hide actions the API would allow.
  const currentUserRole = (await getCurrentUserRole()) ?? "";

  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isSystemAdmin: true,
      createdAt: true,
    },
  });

  return (
    <UserTable
      currentUserId={session.user.id ?? ""}
      currentUserRole={currentUserRole}
      users={users.map((u) => ({
        ...u,
        createdAt: u.createdAt.toISOString(),
      }))}
    />
  );
}

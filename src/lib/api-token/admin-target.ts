import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { isAdminTier } from "@/lib/roles";
import { db } from "@/lib/db";

/**
 * Resolve the target user for the admin token routes
 * (/api/admin/users/[id]/tokens*) and apply the tier rule shared with
 * reset-password / PATCH / DELETE: an admin-tier target (other than the
 * caller themself) requires SUPER_ADMIN.
 */
export async function resolveAdminTokenTarget(
  targetId: string,
  caller: { id: string; role: string },
): Promise<
  | { error: NextResponse }
  | { target: { id: string; email: string; role: string } }
> {
  const t = await getTranslations("apiError");
  const target = await db.user.findUnique({
    where: { id: targetId },
    select: { id: true, email: true, role: true },
  });
  if (!target) {
    return { error: NextResponse.json({ error: t("userNotFound") }, { status: 404 }) };
  }
  if (target.id !== caller.id && isAdminTier(target.role) && caller.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: t("forbidden") }, { status: 403 }) };
  }
  return { target };
}

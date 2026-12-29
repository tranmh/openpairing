/**
 * Resolve the email recipient(s) for admin/operator notifications.
 *
 * There is no built-in fallback address: a deployment must never mail anyone
 * its operator did not configure. The order:
 *
 *   1. Comma-separated value of `ADMIN_NOTIFICATION_EMAIL` (highest
 *      priority — operator's explicit choice, overrides everything).
 *   2. The `email` columns of every SUPER_ADMIN row in the DB (deployment-
 *      managed allowlist; same set that can be paged for system issues).
 *   3. Empty list → caller treats as no-op.
 *
 * Tests in `notify/__tests__` mock @/lib/db directly to control the
 * SUPER_ADMIN list.
 */

import { db } from "@/lib/db";

export async function resolveAdminRecipients(): Promise<string[]> {
  const envCsv = process.env.ADMIN_NOTIFICATION_EMAIL?.trim();
  if (envCsv) {
    return envCsv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  try {
    const rows = await db.user.findMany({
      where: { role: "SUPER_ADMIN" },
      select: { email: true },
    });
    return rows.map((r) => r.email).filter(Boolean);
  } catch {
    return [];
  }
}

import { cache } from "react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import type { UserRole } from "@/generated/prisma/enums";

/**
 * Request-cached, DB-authoritative role of the current session user.
 * Returns null when unauthenticated or the token references a user that no
 * longer exists.
 *
 * Server components / layouts MUST use this instead of reading
 * `session.user.role` (the JWT claim). A JWT can be stale — e.g. a user
 * promoted to ADMIN/SUPER_ADMIN after their last login still carries their old
 * role in the token. The API guards (requireAuth, requireTournamentAccess,
 * requireAdmin, requireSuperAdmin) already re-read the DB role; UI gates must
 * agree, otherwise the dashboard hides admin/super-admin affordances the API
 * would grant.
 *
 * Wrapped in React cache() so the layout and the page it wraps share one
 * auth() + one user lookup per request.
 */
export const getCurrentUserRole = cache(async (): Promise<UserRole | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  });
  return user?.role ?? null;
});

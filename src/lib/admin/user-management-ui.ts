/**
 * Client-side mirror of the admin user-management permission matrix
 * (docs/plans/role-separation.md). The API routes are the enforcement
 * layer; these helpers keep the admin user table from rendering
 * affordances the API answers with 403.
 *
 * Pure module on purpose — `isAdminTier` in auth-helpers lives next to
 * server-only imports (NextResponse, next-intl/server) and must not be
 * pulled into a client component.
 */

export type AssignableRole = "SUPER_ADMIN" | "ADMIN" | "ARBITER" | "PLAYER";

interface TargetRow {
  role: string;
  isSystemAdmin: boolean;
  isSelf: boolean;
}

function isAdminTierRole(role: string): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

/**
 * Roles the caller may assign (create dialog + role select). VIEWER is
 * deliberately absent — the grant flow is deferred, see role-separation.md.
 */
export function assignableRoles(callerRole: string): AssignableRole[] {
  if (callerRole === "SUPER_ADMIN") {
    return ["SUPER_ADMIN", "ADMIN", "ARBITER", "PLAYER"];
  }
  if (callerRole === "ADMIN") return ["ARBITER", "PLAYER"];
  return [];
}

export function canChangeRole(callerRole: string, target: TargetRow): boolean {
  if (target.isSelf || target.isSystemAdmin) return false;
  if (isAdminTierRole(target.role) && callerRole !== "SUPER_ADMIN") return false;
  return true;
}

/** Admin-tier targets are blocked for everyone — the minted cookie carries the target's role. */
export function canImpersonateUser(_callerRole: string, target: TargetRow): boolean {
  if (target.isSelf) return false;
  return !isAdminTierRole(target.role);
}

export function canDeleteUser(callerRole: string, target: TargetRow): boolean {
  if (target.isSelf || target.isSystemAdmin) return false;
  if (isAdminTierRole(target.role) && callerRole !== "SUPER_ADMIN") return false;
  return true;
}

export function canResetPassword(callerRole: string, target: TargetRow): boolean {
  if (target.isSelf) return false;
  if (isAdminTierRole(target.role) && callerRole !== "SUPER_ADMIN") return false;
  return true;
}

/**
 * Admin "API tokens" action (list + revoke another user's tokens). Mirrors
 * `resolveAdminTokenTarget` in src/lib/api-token/admin-target.ts: the caller
 * must be admin tier; an admin-tier target other than the caller themself
 * requires SUPER_ADMIN (same tier rule as reset-password). Unlike
 * reset-password, the caller's own row is allowed.
 */
export function canManageTokens(callerRole: string, target: TargetRow): boolean {
  if (!isAdminTierRole(callerRole)) return false;
  if (target.isSelf) return true;
  if (isAdminTierRole(target.role) && callerRole !== "SUPER_ADMIN") return false;
  return true;
}

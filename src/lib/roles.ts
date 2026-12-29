/**
 * Pure role-capability checks.
 *
 * Lives in its own module (no next-auth / next-intl / db imports) so that
 * lightweight server modules — page loaders, pure lib code — can use the
 * role tiers without pulling the whole auth stack into their module graph
 * (which breaks vitest resolution for tests that only mock `@/lib/db`).
 *
 * `@/lib/auth-helpers` re-exports both helpers; route handlers and pages
 * that already import auth-helpers can keep doing so.
 */

/**
 * Does the role belong to the "manage tournaments" tier?
 *
 * Default-deny by design: an unknown or stale role string returns false.
 * VIEWER and PLAYER never manage; ARBITER, ADMIN, and SUPER_ADMIN do.
 *
 * Use this in API guards (`if (!canManageTournaments(role)) return 403`) and
 * in dashboard pages that show arbiter affordances.
 */
export function canManageTournaments(role: string): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER";
}

/**
 * Does the role belong to the admin tier?
 *
 * SUPER_ADMIN is a strict superset of ADMIN — every "ADMIN sees/does
 * everything" branch must include it. Use this instead of comparing
 * against "ADMIN" inline; the bare comparison is exactly the bug that
 * locked SUPER_ADMIN out of the /admin layout, event editing, and
 * impersonation restore.
 *
 * Default-deny: unknown or stale role strings return false.
 */
export function isAdminTier(role: string): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

/**
 * Is the role SUPER_ADMIN (the only role for Admin → System, the audit log
 * and the offline activity pages)? Default-deny like the helpers above.
 */
export function isSuperAdmin(role: string | null | undefined): boolean {
  return role === "SUPER_ADMIN";
}

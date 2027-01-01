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
 * The role of every ordinary account (docs/plans/one-account.md): one account
 * plays in tournaments and runs its own. The stored value keeps its old name:
 * installed offline apps and API clients read it. PLAYER and VIEWER are former
 * values, no longer written (migration 20261231200000_one_account); a session
 * issued before the migration may still carry them.
 */
export const ACCOUNT_ROLE = "ARBITER";

const ACCOUNT_ROLES: ReadonlySet<string> = new Set([ACCOUNT_ROLE, "PLAYER", "VIEWER", "ADMIN", "SUPER_ADMIN"]);

/**
 * May the account create and run tournaments? Every account may. What it may
 * do in one tournament comes from that tournament alone (its owner and
 * collaborators, `requireTournamentAccess`), never from the account.
 *
 * Default-deny: an unknown role string returns false.
 */
export function canManageTournaments(role: string): boolean {
  return ACCOUNT_ROLES.has(role);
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

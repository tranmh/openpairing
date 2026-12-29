/**
 * Email addresses as identities (RISK-031). Player.email (and
 * Registration.email) are stored as typed at registration ("Anna@X.com");
 * the portal cookie, the magic link and the mail jobs' records hold the
 * normalized form. Every comparison of the two goes through these helpers.
 */

/** Trimmed and lower-cased. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Whether two stored / typed addresses are the same address. */
export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return normalizeEmail(a) === normalizeEmail(b);
}

/**
 * Prisma filter for a column holding an address as typed: matches
 * regardless of case (Postgres ILIKE-equality). Surrounding blanks in a
 * stored address are not matched; the registration schemas trim.
 */
export function emailEquals(email: string): { equals: string; mode: "insensitive" } {
  return { equals: normalizeEmail(email), mode: "insensitive" };
}

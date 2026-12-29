// Node-free part of the API-token module: constants and the pure status
// helper. Kept separate from token.ts (which imports node:crypto) so client
// components can import the Zod schema in src/lib/validations/api-token.ts
// without dragging a crypto polyfill into the browser bundle.

export const API_TOKEN_PREFIX = "opk_";
export const API_TOKEN_REGEX = /^opk_[0-9a-f]{64}$/;

/** Shape check only (no DB, no crypto) — safe for the edge proxy. */
export function looksLikeApiToken(value: string | null | undefined): value is string {
  return typeof value === "string" && API_TOKEN_REGEX.test(value);
}
/** Hard cap on non-revoked, non-expired tokens per user. */
export const MAX_ACTIVE_TOKENS_PER_USER = 25;
/** Longest allowed lifetime for an expiring token. `null` = never expires. */
export const MAX_EXPIRY_DAYS = 365;

export type ApiTokenStatus = "active" | "revoked" | "expired";

/** Revocation wins over expiry so a revoked-then-expired token reads "revoked". */
export function tokenStatus(
  row: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date = new Date(),
): ApiTokenStatus {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

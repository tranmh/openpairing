/**
 * Pure helpers for the `op2_saved` cookie. Lives separately from the React
 * hook (`use-saved-tournaments.ts`) so the parsing/serialisation/toggle logic
 * is unit-testable without a DOM.
 */

export const COOKIE_NAME = "op2_saved";
export const MAX_SAVED_IDS = 50;

/**
 * Parse the raw cookie value (URL-encoded comma-separated IDs) into a list.
 * - Empty / undefined input → `[]`.
 * - Whitespace and empty entries are dropped.
 * - Result is capped to `MAX_SAVED_IDS`.
 */
export function parseSavedCookie(raw: string | null | undefined): string[] {
  if (!raw) return [];
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return decoded
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_SAVED_IDS);
}

/**
 * Serialise a list of IDs into a cookie-safe URL-encoded value.
 * Returns `""` for an empty array. Caps to `MAX_SAVED_IDS` before encoding so
 * the cookie can never grow unbounded.
 */
export function serializeSavedCookie(ids: string[]): string {
  if (ids.length === 0) return "";
  const trimmed = ids.slice(0, MAX_SAVED_IDS);
  return encodeURIComponent(trimmed.join(","));
}

/**
 * Toggle one ID in the saved list:
 *   - present → removed
 *   - absent  → prepended (most-recent-first)
 * Always caps the result to `MAX_SAVED_IDS` so adding to a full list drops
 * the oldest entry.
 */
export function toggleSavedId(ids: string[], id: string): string[] {
  if (ids.includes(id)) {
    return ids.filter((x) => x !== id);
  }
  return [id, ...ids].slice(0, MAX_SAVED_IDS);
}

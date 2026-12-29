import { randomUUID } from "crypto";

/** Generate a short unique ID safe for use in slugs, emails, and tournament names. */
export function uniqueId(): string {
  return randomUUID().slice(0, 12);
}

/** Generate a unique email address for test players. */
export function uniqueEmail(prefix = "player"): string {
  return `${prefix}-${uniqueId()}@e2e-test.local`;
}

/** Generate a unique slug for tournaments. */
export function uniqueSlug(prefix = "e2e"): string {
  return `${prefix}-${uniqueId()}`;
}

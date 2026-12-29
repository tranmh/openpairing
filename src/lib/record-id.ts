/**
 * The shape of a record id of this app: what Prisma's `@default(cuid())` and
 * `newRowId()` (`row-id.ts`) produce — "c" and 24 lowercase letters / digits.
 *
 * One definition for two rules that must never drift apart:
 * - the public slug rule refuses a slug of this shape (`validations/slug.ts`):
 *   the public pages resolve `publicSlug OR id`, so such a slug could shadow
 *   another record;
 * - an id a client makes the server create (the offline sync's upload and
 *   pushes, `offline/sync-payload.ts`) must have this shape, so it can never
 *   equal a well-formed slug either.
 */
export const RECORD_ID_RE = /^c[a-z0-9]{24}$/;

export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && RECORD_ID_RE.test(value);
}

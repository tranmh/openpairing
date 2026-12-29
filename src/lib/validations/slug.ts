import { z } from "zod";
import { RECORD_ID_RE } from "@/lib/record-id";

/**
 * The public slug rule (decision D5.5, docs/plans/arbiter-case-decisions.md),
 * one definition for every public slug an arbiter types: the tournament's,
 * the event's and the arbiter profile's (`User.publicSlug`) `publicSlug`.
 *
 * A new or changed slug is words of a-z / 0-9 joined by single hyphens,
 * 3 to 80 characters, after trimming the spaces around it. Blank = none
 * given (generated on create, the stored one kept on edit). Refused besides:
 * a slug shaped like a record id (it could shadow another record in the
 * `slugOrId` lookups of the public pages) and a word a static route beside
 * the slug segment already uses.
 *
 * A stored slug sent back unchanged keeps saving even when it breaks this
 * rule ({@link isStoredSlugSentBack}): a slug stored before the rule existed
 * is never forced to move, so no public link, QR code or kiosk URL breaks.
 */

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 80;

/** A slug of words joined by single hyphens: no hyphen at either end, none doubled. */
export const WELL_FORMED_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The characters a slug may use at all. */
const SLUG_CHARSET_RE = /^[a-z0-9-]+$/;

/**
 * The shape of a record id (Prisma `cuid()`: "c" and 24 more lowercase
 * letters / digits). The public pages resolve `publicSlug OR id`, so a slug
 * of this shape could point at another record. A UUID has hyphens and is no
 * id of this app; a slug of digits only is no id either: both are allowed.
 */
export const ID_LIKE_SLUG_RE = RECORD_ID_RE; // one regex with the offline sync's id rule (`@/lib/record-id`)

/**
 * Words a static route beside the slug segment uses: such a slug would never
 * reach its page. `/api/public/tournaments/map` sits beside
 * `/api/public/tournaments/[slugOrId]`; the event and arbiter segments
 * (`/public/arbiters/[slugOrId]`) have no static sibling.
 */
export const RESERVED_SLUGS = {
  tournament: ["map"],
  event: [],
  arbiter: [],
} as const satisfies Record<string, readonly string[]>;

export const SLUG_MESSAGES = {
  charset: "Only lowercase letters, numbers, and hyphens",
  wellFormed: "No hyphen at the start or end, and no two hyphens in a row",
  min: `Slug must be at least ${SLUG_MIN_LENGTH} characters`,
  max: `Slug must be at most ${SLUG_MAX_LENGTH} characters`,
  idLike: "This slug looks like an internal id; use words joined by hyphens",
  reserved: "This word is reserved; choose another slug",
} as const;

/**
 * Why a (trimmed, non-empty) slug breaks the rule, in check order: the
 * format message first (charset, else hyphens), then the length, then the id
 * shape and the reserved words. Empty = the slug is well formed.
 */
export function slugProblems(slug: string, reserved: readonly string[] = []): string[] {
  const problems: string[] = [];
  if (!SLUG_CHARSET_RE.test(slug)) problems.push(SLUG_MESSAGES.charset);
  else if (!WELL_FORMED_SLUG_RE.test(slug)) problems.push(SLUG_MESSAGES.wellFormed);
  if (slug.length < SLUG_MIN_LENGTH) problems.push(SLUG_MESSAGES.min);
  if (slug.length > SLUG_MAX_LENGTH) problems.push(SLUG_MESSAGES.max);
  if (ID_LIKE_SLUG_RE.test(slug)) problems.push(SLUG_MESSAGES.idLike);
  if (reserved.includes(slug)) problems.push(SLUG_MESSAGES.reserved);
  return problems;
}

/**
 * The `publicSlug` field of a form schema: optional, trimmed, blank allowed
 * (= none given), otherwise {@link slugProblems} empty.
 */
export function publicSlugField(reserved: readonly string[] = []) {
  return z
    .string()
    .trim()
    .superRefine((slug, ctx) => {
      if (slug === "") return;
      for (const message of slugProblems(slug, reserved)) ctx.addIssue({ code: "custom", message });
    })
    .optional();
}

/**
 * A stored slug sent back exactly as stored: the save treats the field as
 * left alone, so a slug stored before the rule existed keeps saving.
 */
export function isStoredSlugSentBack(sent: unknown, stored: unknown): boolean {
  return typeof sent === "string" && typeof stored === "string" && stored !== "" && sent === stored;
}

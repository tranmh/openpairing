import { z } from "zod";
import { isStoredSlugSentBack, publicSlugField, RESERVED_SLUGS } from "./slug";

const HTTPS_URL = z.string().url().startsWith("https://", "Must use https://");

export const ALLOWED_ACCENT_COLORS = [
  "#0ea5e9", // sky-500
  "#10b981", // emerald-500
  "#f59e0b", // amber-500
  "#ef4444", // red-500
  "#8b5cf6", // violet-500
  "#ec4899", // pink-500
] as const;

export const profileUpdateSchema = z
  .object({
    profileEnabled: z.boolean().optional(),
    // The public slug rule shared with tournaments and events (./slug.ts,
    // D5.5): trimmed, words joined by single hyphens, 3-80, no id shape
    // (`/public/arbiters/[slugOrId]` resolves slug OR id). null or blank =
    // no slug (the profile is then reached by its id); absent = left alone.
    // A stored slug sent back unchanged: `profileUpdateInput`.
    // (No transform here: the MCP tool publishes this schema as JSON Schema;
    // the route stores a blank slug as null.)
    publicSlug: publicSlugField(RESERVED_SLUGS.arbiter).nullable(),
    arbiterTitle: z.string().max(120).nullable().optional(),
    arbiterFederation: z.string().max(80).nullable().optional(),
    bio: z.string().max(1000).nullable().optional(),
    avatarUrl: HTTPS_URL.nullable().optional(),
    bannerUrl: HTTPS_URL.nullable().optional(),
    accentColor: z
      .enum(ALLOWED_ACCENT_COLORS as unknown as [string, ...string[]])
      .nullable()
      .optional(),
    socialLinks: z
      .object({
        website: HTTPS_URL.optional().or(z.literal("")),
        linkedin: HTTPS_URL.optional().or(z.literal("")),
        lichess: z.string().max(40).optional().or(z.literal("")),
        chesscom: z.string().max(40).optional().or(z.literal("")),
      })
      .partial()
      .nullable()
      .optional(),
  })
  .strict();

export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/**
 * The body of a profile PATCH as {@link profileUpdateSchema} checks it,
 * given the stored slug: a stored slug sent back exactly as stored keeps
 * saving even when it breaks the slug rule (stored before the rule existed,
 * D5.5) — the field counts as left alone (dropped: not checked, not
 * written). Any other body is returned as sent.
 */
export function profileUpdateInput(body: unknown, storedSlug: string | null | undefined): unknown {
  const sent = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!sent || !isStoredSlugSentBack(sent.publicSlug, storedSlug)) return body;
  const rest = { ...sent };
  delete rest.publicSlug;
  return rest;
}

export const aliasClaimSchema = z.object({
  // The user can pass either an existing aliasId or a free-text name (which we
  // normalise and try to find / create as unclaimed before assigning to them).
  aliasId: z.string().min(1).optional(),
  rawName: z.string().min(1).max(200).optional(),
}).refine(
  (v) => Boolean(v.aliasId) || Boolean(v.rawName),
  { message: "Provide aliasId or rawName" }
);

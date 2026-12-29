import { slugify } from "@/lib/slug";

/**
 * When self-service registration is enabled, the tournament must be public.
 * This helper determines whether a publicSlug should be auto-generated
 * and produces one from the tournament name.
 */
export function generateSlugForRegistration(
  currentSlug: string | undefined,
  tournamentName: string
): { slug: string | null; shouldAutoSet: boolean } {
  if (currentSlug) {
    return { slug: null, shouldAutoSet: false };
  }

  // The slug rule of every new slug (ß → ss, ä → ae, ø → o; src/lib/slug.ts),
  // at most 80 characters and never ending in a hyphen.
  const slug = slugify(tournamentName).slice(0, 80).replace(/-+$/, "");

  return {
    slug: slug.length >= 3 ? slug : null,
    shouldAutoSet: true,
  };
}

import { z } from "zod";

// Import a tournament by fetching a TRF16 file from a remote URL. Reuses the
// TRF-file import options; adds the source URL. The URL is fetched through the
// guarded ingest fetch (src/lib/ingest/fetch-guarded.ts) which enforces the
// SSRF allowlist and size/timeout caps.
export const importUrlSchema = z.object({
  url: z.string().url(),
  ratedFide: z.boolean().default(false),
  ratedNational: z.boolean().default(false),
  fallbackName: z.string().optional(),
  typeOverride: z.enum(["SWISS", "ROUND_ROBIN"]).optional(),
});

export type ImportUrlOptions = z.infer<typeof importUrlSchema>;

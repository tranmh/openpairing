import { z } from "zod";

// Field definitions WITHOUT defaults. Shared by the create schema (which layers
// defaults on top) and the update schema (which must have none: Zod v4 still
// applies `.default()` inside `.partial()`, so a PATCH of `{ label }` would
// silently reset mode/status/interval/flags to their create defaults).
const ingestFeedFields = {
  source: z.enum(["TRF_URL", "LICHESS", "CHESS_RESULTS", "OPENPAIRING_JSON"]),
  // A tournament ref (URL / lichess swiss id) for SINGLE mode, or an
  // enumeration seed (lichess team id) for ENUMERATE mode.
  ref: z.string().min(1).max(2000),
  mode: z.enum(["SINGLE", "ENUMERATE"]),
  label: z.string().max(200).optional(),
  status: z.enum(["ACTIVE", "PAUSED", "ERROR"]),
  intervalMinutes: z.number().int().min(5).max(10_080),
  publishOnIngest: z.boolean(),
  ownerUserId: z.string().nullable().optional(),
  ratedFide: z.boolean(),
  ratedNational: z.boolean(),
};

// Admin config for an ingest feed the cron polls. See prisma IngestFeed.
export const ingestFeedCreateSchema = z.object({
  ...ingestFeedFields,
  mode: ingestFeedFields.mode.default("SINGLE"),
  status: ingestFeedFields.status.default("PAUSED"),
  intervalMinutes: ingestFeedFields.intervalMinutes.default(60),
  publishOnIngest: ingestFeedFields.publishOnIngest.default(false),
  ratedFide: ingestFeedFields.ratedFide.default(false),
  ratedNational: ingestFeedFields.ratedNational.default(false),
});

/** PATCH payload: any subset of fields; omitted fields stay absent. */
export const ingestFeedUpdateSchema = z.object(ingestFeedFields).partial();

export type IngestFeedCreateInput = z.infer<typeof ingestFeedCreateSchema>;
export type IngestFeedUpdateInput = z.infer<typeof ingestFeedUpdateSchema>;

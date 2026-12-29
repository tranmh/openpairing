import { z } from "zod";

export const BROADCAST_POLL_SECONDS_MIN = 5;
export const BROADCAST_POLL_SECONDS_MAX = 120;
export const BROADCAST_POLL_SECONDS_DEFAULT = 10;
export const BROADCAST_URL_MAX = 2048;
/** Manual PGN uploads share the polled-fetch cap. */
export const BROADCAST_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;

export const BROADCAST_SOURCE_KINDS = ["PGN_URL", "PGN_UPLOAD", "LIVECHESS"] as const;
export type BroadcastSourceKindValue = (typeof BROADCAST_SOURCE_KINDS)[number];

export const BROADCAST_SOURCE_STATUSES = ["ACTIVE", "PAUSED", "ERROR"] as const;

/** Attribution for result suggestions in the ResultSubmission queue
 *  (mirrors KIOSK_SUBMIT_EMAIL_SENTINEL). */
export const BROADCAST_SUBMIT_EMAIL_SENTINEL = "broadcast@anonymous.local";

/** A non-empty, length-capped address; scheme is checked per source kind. */
const broadcastUrlSchema = z.string().min(1).max(BROADCAST_URL_MAX);

function isHttpUrl(u: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(u).protocol);
  } catch {
    return false;
  }
}

/** Accepts ws(s)://host[:port][/path] or a bare host[:port] (LiveChess LAN). */
function isLiveChessAddress(u: string): boolean {
  const v = u.trim();
  if (!v) return false;
  if (/^wss?:\/\//i.test(v)) {
    try {
      const proto = new URL(v).protocol;
      return proto === "ws:" || proto === "wss:";
    } catch {
      return false;
    }
  }
  // bare host or host:port — no scheme, no path/spaces
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(v);
}

/**
 * Venue board N ↔ our board mapping. `manual` keys are venue board numbers
 * (stringified ints, JSON object keys); values are Pairing/BoardPairing ids.
 */
export const boardMappingSchema = z.object({
  offset: z.number().int().min(-500).max(500).optional(),
  manual: z.record(z.string().regex(/^\d+$/), z.string().min(1)).optional(),
});

export type BoardMappingInput = z.infer<typeof boardMappingSchema>;

export const broadcastSourceSchema = z
  .object({
    kind: z.enum(BROADCAST_SOURCE_KINDS),
    url: broadcastUrlSchema.nullable().default(null),
    pollSeconds: z
      .number()
      .int()
      .min(BROADCAST_POLL_SECONDS_MIN)
      .max(BROADCAST_POLL_SECONDS_MAX)
      .default(BROADCAST_POLL_SECONDS_DEFAULT),
    /** null = source covers the whole tournament. */
    roundId: z.string().min(1).nullable().default(null),
    boardMapping: boardMappingSchema.nullable().default(null),
    /** Result suggestions feed the ResultSubmission queue — opt-in, never auto-apply. */
    suggestResults: z.boolean().default(false),
  })
  .refine((s) => s.kind !== "PGN_URL" || (s.url !== null && isHttpUrl(s.url)), {
    message: "broadcastUrlRequired",
    path: ["url"],
  })
  .refine((s) => s.kind !== "LIVECHESS" || (s.url !== null && isLiveChessAddress(s.url)), {
    message: "broadcastUrlRequired",
    path: ["url"],
  });

export type BroadcastSourceInput = z.infer<typeof broadcastSourceSchema>;

export const broadcastSourceDefaults: BroadcastSourceInput = {
  kind: "PGN_URL",
  url: null,
  pollSeconds: BROADCAST_POLL_SECONDS_DEFAULT,
  roundId: null,
  boardMapping: null,
  suggestResults: false,
};

/**
 * Arbiter source form for the two pollable/connectable kinds (PGN_URL and
 * LIVECHESS; PGN_UPLOAD creates its source implicitly on upload). Maps to
 * broadcastSourceSchema on submit. URL scheme is validated per kind.
 */
export const broadcastSourceFormSchema = z
  .object({
    kind: z.enum(["PGN_URL", "LIVECHESS"]),
    url: broadcastUrlSchema.min(1, "broadcastUrlRequired"),
    // Registered with { valueAsNumber: true } in the form.
    pollSeconds: z
      .number()
      .int()
      .min(BROADCAST_POLL_SECONDS_MIN)
      .max(BROADCAST_POLL_SECONDS_MAX),
    /** "" = whole tournament. */
    roundId: z.string(),
    offset: z.number().int().min(-500).max(500),
    suggestResults: z.boolean(),
  })
  .refine((s) => (s.kind === "PGN_URL" ? isHttpUrl(s.url) : isLiveChessAddress(s.url)), {
    message: "broadcastUrlInvalid",
    path: ["url"],
  });

export type BroadcastSourceFormValues = z.infer<typeof broadcastSourceFormSchema>;

export const broadcastSourceFormDefaults: BroadcastSourceFormValues = {
  kind: "PGN_URL",
  url: "",
  pollSeconds: BROADCAST_POLL_SECONDS_DEFAULT,
  roundId: "",
  offset: 0,
  suggestResults: false,
};

/** Connection-test request for the arbiter LIVECHESS "test connection" button. */
export const broadcastTestConnectionSchema = z.object({
  url: broadcastUrlSchema.refine(isLiveChessAddress, { message: "broadcastUrlInvalid" }),
});

export type BroadcastTestConnectionInput = z.infer<typeof broadcastTestConnectionSchema>;

/** PATCH payload: any subset of the source fields plus pause/resume. */
export const broadcastSourceUpdateSchema = z.object({
  url: broadcastUrlSchema.nullable().optional(),
  pollSeconds: z
    .number()
    .int()
    .min(BROADCAST_POLL_SECONDS_MIN)
    .max(BROADCAST_POLL_SECONDS_MAX)
    .optional(),
  roundId: z.string().min(1).nullable().optional(),
  boardMapping: boardMappingSchema.nullable().optional(),
  suggestResults: z.boolean().optional(),
  status: z.enum(BROADCAST_SOURCE_STATUSES).optional(),
});

export type BroadcastSourceUpdateInput = z.infer<typeof broadcastSourceUpdateSchema>;

/**
 * Venue-relay ingest payload (Part B2): the relay normalizes LiveChess to a
 * PGN string and POSTs it. Size-capped like the upload route.
 */
export const broadcastRelayIngestSchema = z.object({
  pgn: z.string().min(1).max(BROADCAST_UPLOAD_MAX_BYTES),
});

export type BroadcastRelayIngestInput = z.infer<typeof broadcastRelayIngestSchema>;

/** Manual match: arbiter assigns an unmatched game to a pairing (or clears it). */
export const broadcastManualMatchSchema = z.object({
  // Exactly one of these set; cleared = both null.
  pairingId: z.string().min(1).nullable().default(null),
  boardPairingId: z.string().min(1).nullable().default(null),
});

export type BroadcastManualMatchInput = z.infer<typeof broadcastManualMatchSchema>;

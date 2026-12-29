import { z } from "zod";
import { contactEmail } from "./email";
import { isEmptyOrParseableDateString } from "./date-string";
import { isStoredSlugSentBack, publicSlugField, RESERVED_SLUGS } from "./slug";
import { EVENT_KINDS } from "@/lib/league/season";

// toEventDbData converts these with `new Date(...)`; an unparseable string
// becomes an Invalid Date that Prisma rejects with a
// PrismaClientValidationError → 500. The dateTo>=dateFrom refine below only
// catches garbage when BOTH dates are set (NaN comparisons are false), so a
// single-sided garbage value used to slip through. Reject it here (400).
const parseableDate = z
  .string()
  .optional()
  .or(z.literal(""))
  .refine(isEmptyOrParseableDateString, { message: "Invalid date" });

export const eventFormSchema = z
  .object({
    name: z.string().trim().min(1, "Event name is required").max(200),
    // The public slug rule shared with the tournament (./slug.ts, D5.5);
    // a stored slug sent back unchanged: `parseEventUpdate`.
    publicSlug: publicSlugField(RESERVED_SLUGS.event),
    description: z.string().max(5000).optional().or(z.literal("")),
    location: z.string().max(200).optional().or(z.literal("")),
    latitude: z.number().min(-90).max(90).optional().nullable(),
    longitude: z.number().min(-180).max(180).optional().nullable(),
    dateFrom: parseableDate,
    dateTo: parseableDate,
    organizer: z.string().max(200).optional().or(z.literal("")),
    website: z.string().max(500).optional().or(z.literal("")),
    email: contactEmail().optional().or(z.literal("")),
    heroImageUrl: z.string().url().optional().or(z.literal("")),
    // Team leagues (docs/plans/team-leagues.md, Phase 2): a LEAGUE_SEASON's
    // tournaments are its divisions. Absent: the stored kind / label stay.
    kind: z.enum(EVENT_KINDS).optional(),
    seasonLabel: z.string().trim().max(50).optional().or(z.literal("")),
  })
  .refine(
    (v) => {
      if (!v.dateFrom || !v.dateTo) return true;
      return new Date(v.dateTo) >= new Date(v.dateFrom);
    },
    { message: "End date must be on or after start date", path: ["dateTo"] },
  );

export type EventFormValues = z.infer<typeof eventFormSchema>;

/**
 * Validation of an event PUT (the full form) against the stored slug: a
 * stored slug sent back exactly as stored keeps saving even when it breaks
 * the slug rule (stored before the rule existed, D5.5) — the field counts as
 * left alone. A changed slug meets the rule; every other field is checked
 * as always. Throws the schema's `ZodError`.
 */
export function parseEventUpdate(body: unknown, storedSlug: string | null | undefined): EventFormValues {
  const sent = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  if (!sent || !isStoredSlugSentBack(sent.publicSlug, storedSlug)) return eventFormSchema.parse(body);
  return { ...eventFormSchema.parse({ ...sent, publicSlug: "" }), publicSlug: storedSlug as string };
}

export const eventDefaults: EventFormValues = {
  name: "",
  publicSlug: "",
  description: "",
  location: "",
  latitude: null,
  longitude: null,
  dateFrom: "",
  dateTo: "",
  organizer: "",
  website: "",
  email: "",
  heroImageUrl: "",
  kind: "STANDARD",
  seasonLabel: "",
};

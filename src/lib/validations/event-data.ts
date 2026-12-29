import type { EventFormValues } from "./event";
import { generateSlug } from "@/lib/slug";

/**
 * Transforms validated event form values into data suitable for Prisma.
 * Empty strings → null, date strings → Date. A blank publicSlug keeps the
 * stored one (`current`, the PUT: the public URL never moves because the
 * field was cleared, as the tournament settings PUT does) and is generated
 * on create.
 */
export function toEventDbData(validated: EventFormValues, current?: { publicSlug: string } | null) {
  return {
    name: validated.name,
    publicSlug: validated.publicSlug || current?.publicSlug || generateSlug(validated.name),
    description: validated.description || null,
    location: validated.location || null,
    latitude: validated.latitude ?? null,
    longitude: validated.longitude ?? null,
    dateFrom: validated.dateFrom ? new Date(validated.dateFrom) : null,
    dateTo: validated.dateTo ? new Date(validated.dateTo) : null,
    organizer: validated.organizer || null,
    website: validated.website || null,
    email: validated.email || null,
    heroImageUrl: validated.heroImageUrl || null,
    // Season fields (team leagues): written only when sent, so a client that
    // knows nothing of seasons never turns a season back into a plain event.
    ...(validated.kind !== undefined ? { kind: validated.kind } : {}),
    ...(validated.seasonLabel !== undefined ? { seasonLabel: validated.seasonLabel || null } : {}),
  };
}

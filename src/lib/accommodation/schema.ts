/**
 * Hotels the organiser names for a tournament of several days
 * (docs/plans/waitlist-fees-nearby-hotels.md), kept as JSON text in
 * `Tournament.accommodations`. Booking is between the guest and the hotel.
 */
import { z } from "zod";
import { leagueDay } from "@/lib/league/league-time";

const text = (max: number) => z.string().trim().max(max).optional();

export const accommodationSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: text(300),
  /** To the venue. */
  distanceKm: z.number().min(0).max(1000).optional(),
  /** The special price in words: "79 € per night, breakfast included". */
  price: text(200),
  code: text(100),
  /** Last day of the special price, YYYY-MM-DD. */
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  url: z.string().max(500).regex(/^https?:\/\/\S+$/i).optional(),
  contact: text(300),
});
export const accommodationsSchema = z.array(accommodationSchema).max(30);
export type Accommodation = z.infer<typeof accommodationSchema>;

function parse(value: string | null | undefined): Accommodation[] | null {
  if (!value) return [];
  try {
    const list = accommodationsSchema.safeParse(JSON.parse(value));
    return list.success ? list.data : null;
  } catch {
    return null;
  }
}

export const isAccommodationsText = (value: string | null | undefined) => parse(value) !== null;
export const readAccommodations = (value: string | null | undefined): Accommodation[] => parse(value) ?? [];

/** The special price ran out: its last day has passed in Germany. */
export const offerExpired = (a: Pick<Accommodation, "until">, now = new Date()) => !!a.until && a.until < leagueDay(now);

/** Hotels are for tournaments of more than one day. */
export const isSeveralDays = (from: Date | string | null | undefined, to: Date | string | null | undefined) => {
  if (!from || !to) return false;
  const day = (d: Date | string) => (typeof d === "string" ? d : d.toISOString()).slice(0, 10);
  return day(to) > day(from);
};

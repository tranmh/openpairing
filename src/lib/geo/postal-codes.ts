/**
 * Where a German postal code is, and how far apart two places are
 * (docs/plans/waitlist-fees-nearby-hotels.md). The data ships with the app:
 * no search asks a foreign service. Server only (the table is large).
 */
import { POSTAL_CODES_DE } from "./postal-codes-de";

export interface Place {
  code: string;
  name: string;
  lat: number;
  lng: number;
}

let table: Map<string, Place> | null = null;
const places = () =>
  (table ??= new Map(
    POSTAL_CODES_DE.split("|").map((row) => {
      const [code, name, lat, lng] = row.split(";");
      return [code, { code, name, lat: Number(lat), lng: Number(lng) }];
    }),
  ));

export const findPostalCode = (code: string | null | undefined): Place | null => places().get(code?.trim() ?? "") ?? null;

type Point = Pick<Place, "lat" | "lng">;

/** Great-circle distance in kilometres (haversine, mean radius of the earth). */
export function distanceKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The postal code nearest to a point; null when it is nowhere near Germany. */
export function nearestPostalCode(at: Point): Place | null {
  let best: Place | null = null;
  let bestKm = 50;
  for (const place of places().values()) {
    const km = distanceKm(at, place);
    if (km < bestKm) [best, bestKm] = [place, km];
  }
  return best;
}

/** Where a tournament is: its coordinates, its postal code, else a postal code written in its venue. */
export function tournamentPoint(t: { latitude: number | null; longitude: number | null; postalCode: string | null; location: string | null }): Point | null {
  if (t.latitude !== null && t.longitude !== null) return { lat: t.latitude, lng: t.longitude };
  const own = findPostalCode(t.postalCode);
  if (own) return own;
  // "Str. 12345" is a number too: the last five digits in a row that are a postal code.
  const written = [...(t.location ?? "").matchAll(/(?<!\d)\d{5}(?!\d)/g)].map((m) => findPostalCode(m[0])).filter((p) => p !== null);
  return written.at(-1) ?? null;
}

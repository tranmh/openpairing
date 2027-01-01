/** The search for tournaments nearby (docs/plans/waitlist-fees-nearby-hotels.md). */
import { z } from "zod";
import { db } from "@/lib/db";
import { leagueDay } from "@/lib/league/league-time";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { countEntrants } from "@/lib/registration/state";
import { distanceKm, findPostalCode, tournamentPoint, type Place } from "./postal-codes";

export const RADII = [10, 25, 50, 100, 200] as const;
export const TIME_CONTROLS = ["STANDARD", "RAPID", "BLITZ"] as const;
export const NEARBY_PAGE_SIZE = 20;

/** The visitor's own position (POST /api/public/geo/nearest). */
export const nearestSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

export interface NearbyQuery {
  plz: string;
  radius: number;
  timeControl: (typeof TIME_CONTROLS)[number] | null;
  /** YYYY-MM-DD, "" for no limit. */
  from: string;
  to: string;
  sort: "distance" | "date";
  page: number;
}

/** Reads the search from the address. Without a first day: from today on. */
export function readNearbyQuery(get: (name: string) => string | null, now = new Date()): NearbyQuery {
  const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "");
  const from = get("from");
  return {
    plz: (get("plz") ?? "").trim().slice(0, 10),
    radius: RADII.find((r) => r === Number(get("radius"))) ?? 50,
    timeControl: TIME_CONTROLS.find((c) => c === get("tc")) ?? null,
    from: from === null ? leagueDay(now) : day(from),
    to: day(get("to")),
    sort: get("sort") === "date" ? "date" : "distance",
    page: Math.max(1, Math.trunc(Number(get("page"))) || 1),
  };
}

export interface NearbyTournament {
  id: string;
  slug: string;
  name: string;
  km: number;
  location: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  timeControlType: string | null;
  /** Places left; null: no limit. */
  free: number | null;
}

export interface NearbyResult {
  place: Place;
  items: NearbyTournament[];
  total: number;
}

/** Null: no such postal code. */
export async function searchNearby(q: NearbyQuery): Promise<NearbyResult | null> {
  const place = findPostalCode(q.plz);
  if (!place) return null;
  const rows = await db.tournament.findMany({
    where: {
      ...PUBLISHED_TOURNAMENT_WHERE,
      ...(q.timeControl ? { timeControlType: q.timeControl } : {}),
      // Every tournament some day of which lies in the period; one without a date only when there is none.
      AND: [
        q.to ? { dateFrom: { lte: new Date(q.to) } } : {},
        q.from ? { OR: [{ dateTo: { gte: new Date(q.from) } }, { dateTo: null, dateFrom: { gte: new Date(q.from) } }] } : {},
      ],
    },
    select: { id: true, publicSlug: true, name: true, latitude: true, longitude: true, postalCode: true, location: true, dateFrom: true, dateTo: true, timeControlType: true, registrationMaxPlayers: true },
  });
  const near = rows.flatMap((t) => {
    const at = tournamentPoint(t);
    const km = at ? distanceKm(place, at) : Infinity;
    return km <= q.radius ? [{ ...t, km }] : [];
  });
  const start = (t: { dateFrom: Date | null }) => t.dateFrom?.getTime() ?? Infinity;
  const byDate = (a: (typeof near)[number], b: (typeof near)[number]) => start(a) - start(b) || 0;
  near.sort((a, b) => (q.sort === "date" ? byDate(a, b) || a.km - b.km : a.km - b.km || byDate(a, b)) || a.name.localeCompare(b.name));
  const items = await Promise.all(
    near.slice((q.page - 1) * NEARBY_PAGE_SIZE, q.page * NEARBY_PAGE_SIZE).map(async (t): Promise<NearbyTournament> => ({
      id: t.id,
      slug: t.publicSlug ?? t.id,
      name: t.name,
      km: t.km,
      location: t.location,
      dateFrom: t.dateFrom,
      dateTo: t.dateTo,
      timeControlType: t.timeControlType,
      free: t.registrationMaxPlayers === null ? null : Math.max(0, t.registrationMaxPlayers - (await countEntrants(db, t))),
    })),
  );
  return { place, items, total: near.length };
}

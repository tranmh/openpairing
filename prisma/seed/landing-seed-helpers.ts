/**
 * Pure, deterministic helpers for seeding landing-page visualisation data.
 *
 * NO Prisma import — this module is unit-tested in `__tests__/` as pure
 * functions (vitest runs in Node, no DB). Keep everything index-based and
 * free of `Math.random()` so re-running the seed is reproducible.
 *
 * Used by `prisma/seed/run.ts` to:
 *  - geocode the core `DEMO ...` tournaments (map tab needs lat/lon),
 *  - backdate `Tournament.createdAt` across the last ~12 months (sparkline).
 */

/**
 * City string → coordinates lookup. Keys MUST match the `location:` strings
 * used by the main DEMO tournament definitions in `seed/run.ts` (case-insensitive
 * lookup, see {@link coordsForLocation}). Coordinates are hand-picked OSM
 * centroids, reused from the showcase `CITIES` array where they overlap.
 *
 * "Online" / unknown / empty locations intentionally have NO entry so the
 * map's "Location TBD" fallback gets exercised for some tournaments.
 */
export const CITY_COORDS: Record<string, { lat: number; lon: number }> = {
  // ── Germany ──────────────────────────────────────────────
  "berlin, germany": { lat: 52.52, lon: 13.405 },
  "munich, germany": { lat: 48.137, lon: 11.575 },
  "hamburg, germany": { lat: 53.551, lon: 9.993 },
  "frankfurt, germany": { lat: 50.11, lon: 8.682 },
  "cologne, germany": { lat: 50.937, lon: 6.96 },
  "stuttgart, germany": { lat: 48.775, lon: 9.182 },
  "düsseldorf, germany": { lat: 51.227, lon: 6.773 },
  "leipzig, germany": { lat: 51.339, lon: 12.379 },
  "dresden, germany": { lat: 51.05, lon: 13.737 },
  "hannover, germany": { lat: 52.375, lon: 9.732 },
  // ── Austria ──────────────────────────────────────────────
  "vienna, austria": { lat: 48.208, lon: 16.373 },
  "salzburg, austria": { lat: 47.811, lon: 13.055 },
  "graz, austria": { lat: 47.071, lon: 15.439 },
  "innsbruck, austria": { lat: 47.269, lon: 11.404 },
  "klagenfurt, austria": { lat: 46.624, lon: 14.308 },
  "linz, austria": { lat: 48.306, lon: 14.286 },
  // ── Switzerland ──────────────────────────────────────────
  "zurich, switzerland": { lat: 47.377, lon: 8.541 },
  // Umlaut spelling used by the Chess960 + landing-showcase tournaments.
  "zürich, switzerland": { lat: 47.377, lon: 8.541 },
  "basel, switzerland": { lat: 47.559, lon: 7.588 },
  "bern, switzerland": { lat: 46.948, lon: 7.447 },
  "geneva, switzerland": { lat: 46.204, lon: 6.143 },
  // ── France ───────────────────────────────────────────────
  "paris, france": { lat: 48.857, lon: 2.353 },
  "lyon, france": { lat: 45.764, lon: 4.836 },
  // ── Benelux ──────────────────────────────────────────────
  "amsterdam, netherlands": { lat: 52.37, lon: 4.895 },
  "rotterdam, netherlands": { lat: 51.924, lon: 4.477 },
  "brussels, belgium": { lat: 50.85, lon: 4.348 },
  // ── Nordics ──────────────────────────────────────────────
  "copenhagen, denmark": { lat: 55.676, lon: 12.568 },
  "stockholm, sweden": { lat: 59.329, lon: 18.068 },
  "oslo, norway": { lat: 59.914, lon: 10.752 },
  "helsinki, finland": { lat: 60.169, lon: 24.938 },
  "reykjavik, iceland": { lat: 64.147, lon: -21.94 },
  // ── Central / Eastern Europe ─────────────────────────────
  "prague, czech republic": { lat: 50.075, lon: 14.437 },
  "warsaw, poland": { lat: 52.23, lon: 21.012 },
  "bratislava, slovakia": { lat: 48.146, lon: 17.107 },
  "budapest, hungary": { lat: 47.498, lon: 19.04 },
  "riga, latvia": { lat: 56.949, lon: 24.105 },
  "tallinn, estonia": { lat: 59.437, lon: 24.754 },
  "vilnius, lithuania": { lat: 54.687, lon: 25.28 },
  // ── Southern Europe ──────────────────────────────────────
  "rome, italy": { lat: 41.903, lon: 12.496 },
  "madrid, spain": { lat: 40.417, lon: -3.704 },
  "barcelona, spain": { lat: 41.385, lon: 2.173 },
  "lisbon, portugal": { lat: 38.722, lon: -9.139 },
  "athens, greece": { lat: 37.984, lon: 23.728 },
  // ── British Isles ────────────────────────────────────────
  "edinburgh, uk": { lat: 55.953, lon: -3.188 },
  "dublin, ireland": { lat: 53.35, lon: -6.26 },
};

/**
 * Case-insensitive, trimmed city → coordinates lookup.
 *
 * Returns `null` for "Online", unknown cities, and empty/nullish input so the
 * caller leaves `latitude`/`longitude` unset (exercising the map's
 * "Location TBD" fallback).
 */
export function coordsForLocation(
  location: string | null | undefined,
): { latitude: number; longitude: number } | null {
  if (!location) return null;
  const key = location.trim().toLowerCase();
  if (!key) return null;
  const hit = CITY_COORDS[key];
  if (!hit) return null;
  return { latitude: hit.lat, longitude: hit.lon };
}

/**
 * Deterministically distribute a tournament's `createdAt` across roughly the
 * last 12 months, based on its creation index. Powers the landing sparkline,
 * which buckets `Tournament.createdAt` by month over the last 12 months.
 *
 * `monthsAgo = index % 12` so consecutive tournaments fan out across distinct
 * months; the day-of-month varies too (`1 + (index % 25)`) for intra-month
 * spread. All results are <= `now` and within the last 12 months.
 */
export function seededCreatedAt(index: number, now: Date): Date {
  const monthsAgo = ((index % 12) + 12) % 12;
  const day = 1 + (Math.abs(index) % 25);
  const d = new Date(
    now.getFullYear(),
    now.getMonth() - monthsAgo,
    day,
    12,
    0,
    0,
    0,
  );
  // Guard against the rare day-overflow / DST edge landing after `now`
  // (e.g. monthsAgo === 0 and day > today's date). Clamp to `now`.
  if (d.getTime() > now.getTime()) {
    return new Date(now.getTime());
  }
  return d;
}

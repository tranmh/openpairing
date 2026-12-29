/**
 * Offline geocoding service for the club directory. Composes the town
 * extractor ({@link extractTown}) with the bundled gazetteer
 * ({@link lookupTown}) to fill coordinates for clubs that don't have any yet.
 *
 * It is incremental and non-destructive: only clubs with null coordinates are
 * scanned, and city/state are filled only when currently null. This guarantees
 * admin-uploaded CSV coordinates (and any city/state that came with them) are
 * never overwritten.
 */
import { db } from "@/lib/db";
import { extractTown } from "./club-town";
import { lookupTown, type PlaceCoord } from "./gazetteer";

/**
 * Cities whose GeoNames Germany records are stored ONLY under their English
 * exonym, so a direct German lookup misses (or, for "München", resolves to a
 * tiny same-name hamlet on the population tiebreak). Verified against the
 * bundled dump: only Munich and Nuremberg are affected — every other German
 * exonym city (Köln, Trier, Regensburg, Braunschweig, …) is stored under its
 * German name and resolves directly. Keys are the German town folded the same
 * way the gazetteer folds (umlaut-fold + lowercase); values are the English
 * name to feed into the gazetteer.
 */
const EXONYM_ALIASES: Record<string, string> = {
  muenchen: "Munich",
  nuernberg: "Nuremberg",
};

/** Folds a town to the key form used in {@link EXONYM_ALIASES}. This mirrors
 *  the gazetteer's umlaut-fold + lowercase ONLY for membership testing — the
 *  actual gazetteer lookup still receives the raw town string. */
function exonymKey(town: string): string {
  return town
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");
}

/**
 * Resolves a chess-club name to a town-level coordinate, offline. Returns the
 * first hit of the resolution chain, else null:
 *
 *  1. Exonym alias — if the extracted town maps to an English exonym, look that
 *     up and override the returned `city` back to the original German town.
 *  2. Direct — look the extracted town up as-is.
 *  3. Last-word fallback — for multi-word remainders ("Werder Bremen",
 *     "Schott Mainz"), try the final token ("Bremen", "Mainz").
 */
export function resolveClubCoord(clubName: string, stateHint?: string | null): PlaceCoord | null {
  const town = extractTown(clubName);
  if (town === null) return null;

  // 1. Exonym alias.
  const alias = EXONYM_ALIASES[exonymKey(town)];
  if (alias) {
    const hit = lookupTown(alias, stateHint);
    if (hit) return { ...hit, city: town };
  }

  // 2. Direct lookup.
  const direct = lookupTown(town, stateHint);
  if (direct) return direct;

  // 3. Last-word fallback for multi-word sponsor remainders.
  if (/\s/.test(town)) {
    const lastWord = town.split(/\s+/).filter((t) => t !== "").pop();
    if (lastWord) {
      const fallback = lookupTown(lastWord, stateHint);
      if (fallback) return fallback;
    }
  }

  return null;
}

export interface GeocodeClubsResult {
  scanned: number;
  geocoded: number;
}

/**
 * Fills coordinates for clubs that currently have none. Scans only
 * null-coordinate clubs (incremental + non-destructive), derives each club's
 * town from its name, and looks it up offline. On a hit, lat/lng are always set
 * (they were null) while city/state are filled only when currently null.
 */
export async function geocodeClubs(): Promise<GeocodeClubsResult> {
  const clubs = await db.club.findMany({
    where: { latitude: null, longitude: null },
    select: { id: true, name: true, city: true, state: true },
  });

  let geocoded = 0;
  for (const club of clubs) {
    const coord = resolveClubCoord(club.name);
    if (!coord) continue;

    await db.club.update({
      where: { id: club.id },
      data: {
        latitude: coord.lat,
        longitude: coord.lng,
        city: club.city ?? coord.city,
        state: club.state ?? coord.state,
      },
    });
    geocoded++;
  }

  return { scanned: clubs.length, geocoded };
}

/** Fire-and-forget wrapper: geocodes the directory but never throws, so a
 *  geocoding failure can't fail the caller. Logs and swallows errors.
 *  Mirrors {@link refreshClubsSafe}. */
export async function geocodeClubsSafe(): Promise<GeocodeClubsResult> {
  try {
    return await geocodeClubs();
  } catch (error) {
    console.error("[Club Geocode] failed:", error);
    return { scanned: 0, geocoded: 0 };
  }
}

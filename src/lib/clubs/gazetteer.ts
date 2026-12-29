/**
 * Offline town-name → coordinate gazetteer for placing chess clubs on a map
 * at town-level accuracy. No runtime network: the data is bundled from a
 * committed JSON dump built by `scripts/build-german-gazetteer.mjs` from the
 * GeoNames Germany place dump (CC BY 4.0 — see ./data/GEONAMES_LICENSE.txt).
 *
 * Town names are matched through the shared German normalizer
 * ({@link normalizeGermanName}), so callers pass the RAW town string —
 * the module folds umlauts/ß and lowercases internally.
 */
import { normalizeGermanName } from "@/lib/rating-lists/name-normalize";
import places from "./data/german-places.json";

export interface PlaceRecord {
  name: string;
  lat: number;
  lng: number;
  state: string | null;
  population: number;
}

export interface PlaceCoord {
  lat: number;
  lng: number;
  city: string;
  state: string | null;
}

export interface Gazetteer {
  lookupTown(town: string, stateHint?: string | null): PlaceCoord | null;
}

function toCoord(record: PlaceRecord): PlaceCoord {
  return { lat: record.lat, lng: record.lng, city: record.name, state: record.state };
}

/**
 * Builds an in-memory gazetteer from a set of place records. Records are
 * indexed by their normalized name; each bucket is sorted by population
 * descending so the most prominent place wins ties.
 */
export function createGazetteer(records: PlaceRecord[]): Gazetteer {
  const index = new Map<string, PlaceRecord[]>();
  for (const record of records) {
    const key = normalizeGermanName(record.name);
    const bucket = index.get(key);
    if (bucket) {
      bucket.push(record);
    } else {
      index.set(key, [record]);
    }
  }
  for (const bucket of index.values()) {
    bucket.sort((a, b) => b.population - a.population);
  }

  return {
    lookupTown(town: string, stateHint?: string | null): PlaceCoord | null {
      const key = normalizeGermanName(town);
      const bucket = index.get(key);
      if (!bucket || bucket.length === 0) return null;
      // Buckets are pre-sorted by population desc, so the first match is the
      // highest-population candidate within any filtered subset.
      if (stateHint) {
        const stateMatch = bucket.find((r) => r.state === stateHint);
        if (stateMatch) return toCoord(stateMatch);
      }
      return toCoord(bucket[0]);
    },
  };
}

/** Gazetteer bound to the bundled GeoNames-derived dataset. */
const bundled = createGazetteer(places as PlaceRecord[]);

/**
 * Look up a German town in the bundled dataset. Normalizes the input
 * internally (umlaut folding + lowercasing), so callers pass the raw town
 * string. Returns the highest-population match, preferring a candidate whose
 * state equals `stateHint` when one is supplied; `null` if no town matches.
 */
export function lookupTown(town: string, stateHint?: string | null): PlaceCoord | null {
  return bundled.lookupTown(town, stateHint);
}

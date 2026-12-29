import { db } from "@/lib/db";
import { normalizeGermanName } from "@/lib/rating-lists/name-normalize";

/**
 * Imports club location data (postcode / city / state / lat / long) from a CSV
 * and matches it onto existing `Club` rows. Matching is by DSB club code (zps)
 * first, then by normalized club name. The CSV is header-driven with flexible
 * column aliases (German + English), and the delimiter is auto-detected like
 * the national rating-list parser.
 *
 * Geo data lives outside the rating lists (schach.in's dataset isn't
 * downloadable), so an admin supplies this file; clubs without a coordinate
 * match simply stay off the map.
 */

export interface CoordinateRow {
  zps: string | null;
  name: string | null;
  postalCode: string | null;
  city: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface ImportCoordinatesResult {
  total: number;
  matched: number;
  unmatched: number;
}

const HEADER_ALIASES: Record<keyof CoordinateRow, string[]> = {
  zps: ["zps", "vkz", "clubcode", "club_code", "vereinsnummer", "code"],
  name: ["name", "club", "clubname", "verein", "vereinsname"],
  postalCode: ["plz", "postalcode", "postal_code", "postcode", "zip"],
  city: ["city", "ort", "stadt"],
  state: ["state", "bundesland", "land", "region"],
  latitude: ["lat", "latitude", "breite", "breitengrad"],
  longitude: ["lon", "lng", "long", "longitude", "laenge", "länge", "längengrad"],
};

function detectDelimiter(firstLine: string): string {
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = 0;
  for (const d of candidates) {
    const count = firstLine.split(d).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

/** Parses a coordinate value that may use a German decimal comma. */
function parseCoord(value: string): number | null {
  const n = parseFloat(value.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Pure CSV → rows parser. Unknown columns are ignored; a row with neither a
 *  zps nor a name is dropped (nothing to match on). */
export function parseCoordinatesCsv(content: string): CoordinateRow[] {
  const lines = content.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) return [];

  const delimiter = detectDelimiter(lines[0]);
  const headers = lines[0]
    .split(delimiter)
    .map((h) => h.trim().toLowerCase());

  // Map each CoordinateRow field to a column index via its aliases.
  const colOf: Partial<Record<keyof CoordinateRow, number>> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [
    keyof CoordinateRow,
    string[],
  ][]) {
    const idx = headers.findIndex((h) => aliases.includes(h));
    if (idx !== -1) colOf[field] = idx;
  }

  const rows: CoordinateRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(delimiter).map((v) => v.trim());
    const get = (field: keyof CoordinateRow): string => {
      const idx = colOf[field];
      return idx === undefined ? "" : (values[idx] ?? "").trim();
    };

    const zps = get("zps") || null;
    const name = get("name") || null;
    if (!zps && !name) continue;

    rows.push({
      zps,
      name,
      postalCode: get("postalCode") || null,
      city: get("city") || null,
      state: get("state") || null,
      latitude: get("latitude") ? parseCoord(get("latitude")) : null,
      longitude: get("longitude") ? parseCoord(get("longitude")) : null,
    });
  }
  return rows;
}

/** Parses the CSV and applies each row to a matching `Club` (zps, then name).
 *  Only the geo fields are written; aggregates are untouched. */
export async function importCoordinates(
  content: string,
): Promise<ImportCoordinatesResult> {
  const rows = parseCoordinatesCsv(content);

  const clubs = await db.club.findMany({
    select: { id: true, zps: true, clubKey: true, name: true },
  });
  const byZps = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const c of clubs) {
    if (c.zps) byZps.set(c.zps, c.id);
    byName.set(normalizeGermanName(c.name), c.id);
  }

  let matched = 0;
  for (const row of rows) {
    let clubId: string | undefined;
    if (row.zps) clubId = byZps.get(row.zps);
    if (!clubId && row.name) clubId = byName.get(normalizeGermanName(row.name));
    if (!clubId) continue;

    await db.club.update({
      where: { id: clubId },
      data: {
        postalCode: row.postalCode,
        city: row.city,
        state: row.state,
        latitude: row.latitude,
        longitude: row.longitude,
      },
    });
    matched++;
  }

  return { total: rows.length, matched, unmatched: rows.length - matched };
}

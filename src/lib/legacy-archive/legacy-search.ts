import type { MergedSearchEntry } from "@/lib/rating-lists/search-merge";

/**
 * Legacy (`LegacyPerson`) source for the public player search.
 *
 * A human who stopped playing before the current DWZ list was cut has no
 * `RatingListEntry` at all — they only exist in the portal64 archive. This
 * module maps such rows onto the same {@link MergedSearchEntry} shape the
 * current-list search returns (flagged `legacy: true`, no ratings) so the UI
 * renders one table with an "Archiv" badge instead of two result lists.
 *
 * Pure — DB access stays in `queries.ts`.
 */

export interface LegacyPersonSearchRow {
  pkz: string;
  name: string;
  vorname: string | null;
  title: string | null;
  fideId: string | null;
  birthYear: number | null;
  nation: string | null;
  sex: string | null;
}

/** Parsed form of a user's name query. The DSB spells names
 *  `"Nachname,Vorname"`; `LegacyPerson` keeps the two columns separate, so a
 *  query with a comma constrains both. A leading `*` means "contains" (same
 *  convention as the rating-list search). */
export interface LegacyNameQuery {
  surname: string;
  firstName: string | null;
  /** True when the caller prefixed `*` — substring instead of prefix match. */
  contains: boolean;
}

export function parseLegacyNameQuery(raw: string): LegacyNameQuery | null {
  let term = raw.trim();
  const contains = term.startsWith("*");
  if (contains) term = term.slice(1).trim();
  if (term.length < 2) return null;

  const comma = term.indexOf(",");
  if (comma === -1) return { surname: term, firstName: null, contains };

  const surname = term.slice(0, comma).trim();
  const firstName = term.slice(comma + 1).trim();
  if (surname.length < 2) return null;
  return { surname, firstName: firstName.length > 0 ? firstName : null, contains };
}

/** Display name in DSB order: `"Nachname, Vorname"`. */
export function formatLegacyPersonName(row: {
  name: string;
  vorname: string | null;
}): string {
  return row.vorname ? `${row.name}, ${row.vorname}` : row.name;
}

/** Maps an archive person onto the shared search-result shape. No ratings —
 *  the archive stores historical DWZ *evaluations*, not a current list value,
 *  so showing one in the DWZ column would imply a live rating. */
export function toLegacySearchEntry(
  row: LegacyPersonSearchRow,
): MergedSearchEntry {
  return {
    identityKey: `legacy:${row.pkz}`,
    name: formatLegacyPersonName(row),
    title: row.title ?? null,
    fideId: row.fideId ?? null,
    nationalId: null,
    pkz: row.pkz,
    birthDate: row.birthYear != null ? String(row.birthYear) : null,
    federation: row.nation ?? null,
    sex: row.sex ?? null,
    club: null,
    kFactor: null,
    dwzIndex: null,
    ratings: {},
    sources: [],
    legacy: true,
  };
}

/**
 * Appends archive-only people to a current-list result page.
 *
 * Rules:
 *  - a current-list hit for the same `pkz` (or `fideId`) always wins — the
 *    archive row is dropped, never merged, so no live rating is ever displayed
 *    against archive metadata;
 *  - archive rows keep their input order and land *after* the current rows;
 *  - the page never grows past `limit`.
 */
export function appendLegacyEntries(
  current: MergedSearchEntry[],
  legacyRows: LegacyPersonSearchRow[],
  limit: number,
): MergedSearchEntry[] {
  const room = Math.max(limit - current.length, 0);
  if (room === 0 || legacyRows.length === 0) return current;

  const knownPkz = new Set(
    current.map((e) => e.pkz).filter((v): v is string => !!v),
  );
  const knownFideIds = new Set(
    current.map((e) => e.fideId).filter((v): v is string => !!v),
  );

  const appended: MergedSearchEntry[] = [];
  const seen = new Set<string>();
  for (const row of legacyRows) {
    if (appended.length >= room) break;
    if (knownPkz.has(row.pkz) || seen.has(row.pkz)) continue;
    if (row.fideId && knownFideIds.has(row.fideId)) continue;
    seen.add(row.pkz);
    appended.push(toLegacySearchEntry(row));
  }

  return appended.length > 0 ? [...current, ...appended] : current;
}

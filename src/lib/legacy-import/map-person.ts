import {
  isFlagSet,
  toIntOrNull,
  toStringOrNull,
  toYearOrNull,
} from "./coerce";

/**
 * `mvdsb.person` → `LegacyPerson`, with the Datenschutz gate applied.
 *
 * Two rules the plan pins down (docs/plans/portal64-legacy-dwz-migration.md,
 * WP1):
 *
 * 1. **Datenschutz gate** — a person flagged `datenschutz` or `verstorben` is
 *    never imported. Their evaluations and games are consequently orphaned at
 *    ETL time too (the key lookup won't resolve), which is the intended
 *    privacy behaviour, not a bug. The importer reports the counts.
 * 2. **Identity fallback** — a person without a PKZ falls back to the
 *    `VKZ-Spielernummer` key (the same shape as `RatingListEntry.nationalId`),
 *    resolved through an injected membership lookup. If that too fails the row
 *    is *unmatchable residue*: counted and reported, never guessed at.
 */

export interface RawPersonRow {
  id: number | string;
  pkz?: string | number | null;
  name?: string | null;
  vorname?: string | null;
  geburtsdatum?: Date | string | null;
  titel?: string | null;
  geschlecht?: string | number | null;
  nation?: string | null;
  idfide?: string | number | null;
  datenschutz?: unknown;
  verstorben?: unknown;
  status?: string | number | null;
}

/** The membership row used to synthesise a `VKZ-Spielernummer` fallback key. */
export interface MembershipKeyCandidate {
  vkz?: string | null;
  spielernummer?: string | number | null;
}

/**
 * Injected `person.id` → membership resolver. The ETL prefetches this only for
 * the (small) set of persons whose `pkz` is empty, so the mapper stays pure and
 * synchronous.
 */
export type MembershipKeyLookup = (
  personId: number,
) => MembershipKeyCandidate | null | undefined;

export interface MappedPerson {
  /** Lifetime identity key: PKZ, or the `VKZ-Spielernummer` fallback. */
  pkz: string;
  name: string;
  vorname: string | null;
  birthYear: number | null;
  sex: string | null;
  title: string | null;
  nation: string | null;
  fideId: string | null;
}

export type PersonMapResult =
  | {
      kind: "mapped";
      person: MappedPerson;
      /** Which rule produced `person.pkz`. */
      keySource: "pkz" | "membership-fallback";
    }
  | { kind: "excluded"; reason: "datenschutz" | "verstorben" }
  | { kind: "unmatchable"; reason: "no-pkz" | "no-id" };

/**
 * `geschlecht` → the repo-wide sex convention used by
 * `RatingListEntry.sex` ("M" / "F" / "D", see dwz-parser.ts). The legacy column
 * carries either the German letters (M/W/D) or a numeric code (1 = male,
 * 2 = female) depending on the import vintage.
 */
export function normalizeSex(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim().toUpperCase();
  if (s === "") return null;
  if (s === "M" || s === "1") return "M";
  if (s === "W" || s === "F" || s === "2") return "F";
  if (s === "D" || s === "3") return "D";
  return null;
}

/** `VKZ-Spielernummer`, or null when either half is missing. */
export function membershipFallbackKey(
  candidate: MembershipKeyCandidate | null | undefined,
): string | null {
  if (!candidate) return null;
  const vkz = toStringOrNull(candidate.vkz);
  const nr = toStringOrNull(candidate.spielernummer);
  if (!vkz || !nr) return null;
  return `${vkz}-${nr}`;
}

export function mapPerson(
  row: RawPersonRow,
  membershipLookup?: MembershipKeyLookup,
): PersonMapResult {
  // Datenschutz gate first — a flagged person must not even reach the key
  // resolution, so nothing about them can leak into the residue report.
  if (isFlagSet(row.datenschutz)) {
    return { kind: "excluded", reason: "datenschutz" };
  }
  if (isFlagSet(row.verstorben)) {
    return { kind: "excluded", reason: "verstorben" };
  }

  const personId = toIntOrNull(row.id);
  if (personId === null) return { kind: "unmatchable", reason: "no-id" };

  const pkz = toStringOrNull(row.pkz);
  let key = pkz;
  let keySource: "pkz" | "membership-fallback" = "pkz";
  if (!key) {
    key = membershipFallbackKey(membershipLookup?.(personId));
    keySource = "membership-fallback";
  }
  if (!key) return { kind: "unmatchable", reason: "no-pkz" };

  const fideId = toIntOrNull(row.idfide);

  return {
    kind: "mapped",
    keySource,
    person: {
      pkz: key,
      // NOT NULL in Postgres; a nameless legacy row is still a valid rating
      // history subject, so it lands with an empty surname rather than being
      // dropped.
      name: toStringOrNull(row.name) ?? "",
      vorname: toStringOrNull(row.vorname),
      birthYear: toYearOrNull(row.geburtsdatum),
      sex: normalizeSex(row.geschlecht),
      title: toStringOrNull(row.titel),
      nation: toStringOrNull(row.nation)?.toUpperCase() ?? null,
      fideId: fideId !== null && fideId > 0 ? String(fideId) : null,
    },
  };
}

import type { RatingListType } from "@/generated/prisma/client";
import {
  countGermanDiacritics,
  nameMatchKey,
  normalizeGermanName,
} from "./name-normalize";

/**
 * Merges `RatingListEntry` rows for the search endpoint so the same human
 * appearing in DSB DWZ + FIDE Standard + FIDE Rapid + FIDE Blitz collapses
 * to one display row with up to four rating columns. Pure helpers — DB I/O
 * stays in the route handler.
 *
 * The merge runs in two passes:
 *
 *   - **Pass 1 — ID-based.** Group by the strongest available identity
 *     (fideId → pkz → nationalId, excluding the `-0` DSB placeholder).
 *     Mirrors the partial-unique indexes added by
 *     `idempotent-rating-list-import`. Safe.
 *
 *   - **Pass 2 — name fallback (`mergeByNameAndBirthDate`).** Closes the
 *     cross-provider gap where DSB and FIDE list the same human under
 *     incompatible IDs (DSB row has only `pkz`, FIDE row has only
 *     `fideId`, neither populates the other's column). When their
 *     normalized names match (Köhlmann ↔ Koehlmann, Weiß ↔ Weiss) **and**
 *     their birthDates match, the groups collapse. Restricted to *cross-
 *     provider* pairs (national-side ↔ FIDE-side) so two distinct humans
 *     in the same FIDE list with identical name+birthDate never collapse.
 *     Only a bucket of exactly one FIDE-side and one national-side group
 *     merges; with two candidates on either side the pairing is ambiguous
 *     and every row stays separate. False positives are still possible for cross-provider
 *     name+birthDate collisions — the arbiter can verify in the picker.
 */

/** Same shape as the legacy `findMany().include({ ratingList: ... })` result —
 *  every field the picker UI displays. `null` is the on-the-wire shape (Prisma
 *  serializes missing optional columns as null). */
export interface RawSearchEntry {
  id: string;
  name: string;
  title: string | null;
  rating: number;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  club: string | null;
  kFactor: number | null;
  /** DWZ evaluation index — only DWZ entries carry one (null elsewhere). */
  dwzIndex: number | null;
  /** DSB playing-right at this club's membership row: true = active, false =
   *  passive, null = unknown / non-DSB. Drives active-club selection in the
   *  merge — see {@link pickClub}. */
  membershipActive: boolean | null;
  ratingList: {
    type: RatingListType | string;
    validityPeriod: string | null;
  };
}

/** Merged row — one per human, with the per-list ratings indexed by type. */
export interface MergedSearchEntry {
  identityKey: string;
  name: string;
  title: string | null;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  club: string | null;
  kFactor: number | null;
  /** DWZ evaluation index from the human's DWZ source entry (null if the human
   *  has no DWZ row, or that row has no index). Drives the development-
   *  coefficient cap in the rating preview — a missing index on an established
   *  rated player is the root cause of the "+276" preview bug. */
  dwzIndex: number | null;
  /** Map of list type → rating. A human present in 3 FIDE lists has 3 keys. */
  ratings: Partial<Record<RatingListType, number>>;
  /** Source list summaries (one per contributing RatingListEntry). Sorted by
   *  the canonical type order from {@link LIST_TYPE_ORDER} for stable UI. */
  sources: { type: RatingListType | string; validityPeriod: string | null }[];
  /** True only for rows synthesized from the DWZ archive (`LegacyPerson`) by
   *  `src/lib/legacy-archive/legacy-search.ts` — the person is no longer on any
   *  current rating list. Absent/false on every merged rating-list row. The UI
   *  renders it as an "Archiv" badge and links to the archive profile. */
  legacy?: boolean;
}

/** Stable type ordering used for both result column order and "primary entry"
 *  picking when merging conflicting display fields (newest list wins is
 *  too noisy — picking the canonical FIDE Standard first is what UIs expect). */
const LIST_TYPE_ORDER: ReadonlyArray<string> = [
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
  "DWZ",
  "NATIONAL",
];

/** Provider classification — drives the cross-provider gate in Pass 2. We
 *  only allow name-fallback merging across these classes, never within. */
type Provider = "FIDE" | "NATIONAL";

function providerOf(type: string): Provider {
  if (type === "FIDE_STANDARD" || type === "FIDE_RAPID" || type === "FIDE_BLITZ") {
    return "FIDE";
  }
  return "NATIONAL";
}

/** Returns the merge key for a raw entry. See module doc for precedence. */
export function identityKeyFor(entry: RawSearchEntry): string {
  if (entry.fideId && entry.fideId.trim() !== "") return `fide:${entry.fideId}`;
  if (entry.pkz && entry.pkz.trim() !== "") return `pkz:${entry.pkz}`;
  if (
    entry.nationalId &&
    entry.nationalId.trim() !== "" &&
    !isNationalIdPlaceholder(entry.nationalId)
  ) {
    return `nat:${entry.nationalId}`;
  }
  // No reliable identity → degenerate to the entry's own id so it stays in
  // the result set as a 1-row "merge" (no other entry can collide with it).
  return `eid:${entry.id}`;
}

/** DWZ exports populate `nationalId` as `${vkz}-${mglNr}`; `…-0` means
 *  "no member number on file" and recurs across many distinct humans. We
 *  refuse to merge on those — same convention as the partial-unique index
 *  in `prisma/migrations/.../add_rating_list_entry_unique_keys/migration.sql`. */
function isNationalIdPlaceholder(nationalId: string): boolean {
  return nationalId.endsWith("-0");
}

/** Picks the first non-null value for a display field, preferring the entry
 *  with the highest-priority list type (FIDE Standard wins over DWZ on
 *  title/club mismatches). Falls back to the first non-null in input order
 *  if no priority entry has a value. {@link pickDisplayName} handles the
 *  `name` field separately — it prefers the German spelling. */
function pickDisplayValue<K extends keyof RawSearchEntry>(
  entries: RawSearchEntry[],
  field: K,
): RawSearchEntry[K] {
  const ordered = [...entries].sort(
    (a, b) =>
      orderIndex(a.ratingList.type) - orderIndex(b.ratingList.type),
  );
  for (const entry of ordered) {
    const value = entry[field];
    if (value !== null && value !== undefined && value !== "") {
      return value;
    }
  }
  return ordered[0][field];
}

/** Club picker — prefers the player's ACTIVE DSB membership.
 *
 *  A German player carries one `RatingListEntry` per club, each flagged active
 *  ("A") or passive ("P") in the DWZ export's Status column ({@link
 *  RawSearchEntry.membershipActive}). Only the active club is the player's
 *  authoritative playing club, so when an active membership with a club name
 *  exists we return its club — breaking ties by list-type priority and never
 *  letting row order or a higher-priority FIDE row's club override it.
 *
 *  When no entry is flagged active (FIDE-only humans, or DWZ rows imported
 *  before this column existed — both carry `membershipActive = null`), we fall
 *  back to the generic {@link pickDisplayValue} order so behaviour is
 *  unchanged for that data. */
function pickClub(entries: RawSearchEntry[]): string | null {
  const active = entries.filter(
    (e) => e.membershipActive === true && e.club != null && e.club !== "",
  );
  if (active.length > 0) {
    return pickDisplayValue(active, "club");
  }
  return pickDisplayValue(entries, "club");
}

/** The human's ACTIVE DSB membership row, when one exists.
 *
 *  `nationalId` is a per-club membership number (`<vkz>-<mglNr>`), so it must
 *  come from the SAME row as the club shown — {@link pickClub} preferring the
 *  active row while `nationalId` went through the generic
 *  {@link pickDisplayValue} could hand out the active club with a PASSIVE
 *  membership's number. Downstream, update-ratings matches players by that
 *  stored `nationalId` and would re-stamp the passive club on every refresh
 *  (user report: player active at Plochingen shown with his other club).
 *
 *  DSB allows at most one active membership; ties (bad data) break by list
 *  order for determinism. */
function pickActiveMembershipRow(
  entries: RawSearchEntry[],
): RawSearchEntry | null {
  const active = entries.filter((e) => e.membershipActive === true);
  if (active.length === 0) return null;
  return [...active].sort(
    (a, b) => orderIndex(a.ratingList.type) - orderIndex(b.ratingList.type),
  )[0];
}

/** Display name picker — prefers the spelling with the most German
 *  diacritics (so "Köhlmann" wins over "Koehlmann", "Weiß" over "Weiss"). DSB
 *  preserves the canonical German spelling; FIDE folds to ASCII. When
 *  diacritic counts tie we fall back to list-type priority (national-side
 *  first, since umlauts come from there). */
function pickDisplayName(entries: RawSearchEntry[]): string {
  let best: RawSearchEntry | null = null;
  let bestScore = -1;
  for (const entry of entries) {
    if (!entry.name) continue;
    const diacritics = countGermanDiacritics(entry.name);
    // Score: 100 * diacritic-count + national-priority bonus + length penalty
    // - diacritic count dominates.
    // - tied diacritics: national-provider entries win (canonical German).
    // - tied beyond that: shorter spelling wins (less likely to be initialed).
    const providerBonus = providerOf(entry.ratingList.type) === "NATIONAL" ? 10 : 0;
    const lengthPenalty = -entry.name.length * 0.001;
    const score = diacritics * 100 + providerBonus + lengthPenalty;
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }
  return best?.name ?? (entries[0]?.name ?? "");
}

function orderIndex(type: string): number {
  const i = LIST_TYPE_ORDER.indexOf(type);
  return i === -1 ? LIST_TYPE_ORDER.length : i;
}

/** Reduces raw entries to merged rows. Pure — no DB. Order is preserved
 *  from the input (callers paginate before merging or use the merge to
 *  shrink an over-fetched window). */
export function mergeRawEntries(
  rawEntries: RawSearchEntry[],
): MergedSearchEntry[] {
  // ── Pass 1 — group by ID-based identity. ──
  const groups = new Map<string, RawSearchEntry[]>();
  for (const entry of rawEntries) {
    const key = identityKeyFor(entry);
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(entry);
    } else {
      groups.set(key, [entry]);
    }
  }

  // ── Pass 2 — cross-provider name-fallback merge. ──
  // Within each (normalizedName, birthDate) bucket, fold the national-side
  // group into the FIDE-side group when neither already shares an ID with
  // the other. Skips groups with empty birthDate (too risky without a
  // disambiguator).
  mergeByNameAndBirthDate(groups);

  // ── Materialise. ──
  const merged: MergedSearchEntry[] = [];
  for (const [identityKey, entries] of groups) {
    const ratings: Partial<Record<RatingListType, number>> = {};
    for (const entry of entries) {
      // If the same human appears twice in the same list (shouldn't happen
      // post-dedup but defensively allowed), keep the larger rating — that's
      // the most-recent published number on FIDE/DSB export discrepancies.
      const existing = ratings[entry.ratingList.type as RatingListType];
      if (existing === undefined || entry.rating > existing) {
        ratings[entry.ratingList.type as RatingListType] = entry.rating;
      }
    }

    const sources = entries
      .map((entry) => ({
        type: entry.ratingList.type,
        validityPeriod: entry.ratingList.validityPeriod,
      }))
      .sort((a, b) => orderIndex(a.type) - orderIndex(b.type));

    // The DWZ index only exists on the DWZ source entry. Pick it from there;
    // fall back to any entry that happens to carry one (defensive).
    const dwzIndex =
      entries.find(
        (e) => e.ratingList.type === "DWZ" && e.dwzIndex != null,
      )?.dwzIndex ??
      entries.find((e) => e.dwzIndex != null)?.dwzIndex ??
      null;

    const activeMembership = pickActiveMembershipRow(entries);

    merged.push({
      identityKey,
      name: pickDisplayName(entries),
      title: pickDisplayValue(entries, "title"),
      fideId: pickDisplayValue(entries, "fideId"),
      nationalId:
        activeMembership?.nationalId ?? pickDisplayValue(entries, "nationalId"),
      pkz: pickDisplayValue(entries, "pkz"),
      birthDate: pickDisplayValue(entries, "birthDate"),
      federation: pickDisplayValue(entries, "federation"),
      sex: pickDisplayValue(entries, "sex"),
      club: pickClub(entries),
      kFactor: pickDisplayValue(entries, "kFactor"),
      dwzIndex,
      ratings,
      sources,
    });
  }
  return merged;
}

/** German-locale collator for display ordering. Reused across calls so we
 *  don't rebuild the (relatively expensive) collator per sort. */
const NAME_COLLATOR = new Intl.Collator("de", { sensitivity: "base" });

/** Sorts merged rows for display, comparing on {@link normalizeGermanName} so
 *  DSB ("Pokorny,Mihai", no space) and FIDE ("Pokorny, Mihai", space)
 *  spellings — and umlaut vs ASCII folds ("Müller" / "Mueller") — interleave
 *  alphabetically by surname then first name instead of clustering by the raw
 *  codepoint of the separator. Pure; returns a new array. Ties (same
 *  normalized name) break on `identityKey` so paging is deterministic. */
export function sortMergedEntries(
  entries: MergedSearchEntry[],
): MergedSearchEntry[] {
  return [...entries].sort((a, b) => {
    const byName = NAME_COLLATOR.compare(
      normalizeGermanName(a.name),
      normalizeGermanName(b.name),
    );
    if (byName !== 0) return byName;
    return a.identityKey < b.identityKey ? -1 : a.identityKey > b.identityKey ? 1 : 0;
  });
}

/** Mutates `groups` in place: when two groups represent the same human under
 *  different provider IDs (DSB pkz vs FIDE fideId), merge them by
 *  (normalizedName + birthDate). See module doc for the safety gate. */
function mergeByNameAndBirthDate(groups: Map<string, RawSearchEntry[]>): void {
  // (nameKey, birthDate) → list of group keys that match.
  const byNameAndBirth = new Map<string, string[]>();

  for (const [key, entries] of groups) {
    // The group's representative birthDate + name come from any entry — they
    // should agree across the group (entries share an ID), but we pick the
    // first non-empty for resilience.
    const birthDate = entries.find((e) => e.birthDate && e.birthDate.trim() !== "")?.birthDate;
    const name = entries.find((e) => e.name && e.name.trim() !== "")?.name;
    if (!birthDate || !name) continue;
    // Academic titles ("Müller,Hans,Dr.") are left out of the comparison.
    const nameKey = `${nameMatchKey(name)}|${birthDate}`;
    const bucket = byNameAndBirth.get(nameKey);
    if (bucket) {
      bucket.push(key);
    } else {
      byNameAndBirth.set(nameKey, [key]);
    }
  }

  for (const [, keyList] of byNameAndBirth) {
    if (keyList.length < 2) continue;
    // Partition group keys into FIDE-side and NATIONAL-side. We only merge
    // when the bucket contains both — same-provider name collisions stay
    // separate (two FIDE players with identical name+birthday are almost
    // certainly distinct humans, e.g. junior tournaments with siblings).
    const fideKeys: string[] = [];
    const natKeys: string[] = [];
    for (const key of keyList) {
      const provider = dominantProvider(groups.get(key)!);
      if (provider === "FIDE") fideKeys.push(key);
      else natKeys.push(key);
    }
    if (fideKeys.length === 0 || natKeys.length === 0) continue;
    // Ambiguous bucket: two FIDE-side groups carry two different FIDE ids,
    // two national-side groups two different DSB persons (pkz) — distinct
    // humans who share name and birth year ("Müller,Thomas" 1965 is not
    // rare). Folding them would make all but one vanish from the picker; we
    // cannot tell which pair is the same human, so nothing is merged and
    // every row stays visible.
    if (fideKeys.length > 1 || natKeys.length > 1) continue;
    // Two different ids of one kind (a DSB row carrying FIDE id X, the FIDE
    // row id Y) are two people: a name never overrides an id.
    if (idsConflict(groups.get(fideKeys[0])!, groups.get(natKeys[0])!)) continue;

    // Fold the NATIONAL-side group into the FIDE-side group. The resulting
    // merged group's identity key is the FIDE one — the FIDE ID is the
    // cross-system canonical, so we lean on it as the surviving identity.
    // (NATIONAL-only callers still get pkz/nationalId from pickDisplayValue.)
    const survivingBucket = groups.get(fideKeys[0])!;
    survivingBucket.push(...groups.get(natKeys[0])!);
    groups.delete(natKeys[0]);
  }
}

/** Whether two groups carry ids of one kind (FIDE id, DSB pkz) that share no value. */
function idsConflict(a: RawSearchEntry[], b: RawSearchEntry[]): boolean {
  const ids = (entries: RawSearchEntry[], pick: (e: RawSearchEntry) => string | null) =>
    new Set(entries.map((e) => pick(e)?.trim() ?? "").filter((v) => v !== ""));
  for (const pick of [(e: RawSearchEntry) => e.fideId, (e: RawSearchEntry) => e.pkz]) {
    const left = ids(a, pick);
    const right = ids(b, pick);
    if (left.size > 0 && right.size > 0 && ![...left].some((v) => right.has(v))) return true;
  }
  return false;
}

/** Returns the provider class of the majority of a group's entries (ties
 *  resolved to FIDE since the FIDE ID is the surviving identity). */
function dominantProvider(entries: RawSearchEntry[]): Provider {
  let fide = 0;
  let nat = 0;
  for (const entry of entries) {
    if (providerOf(entry.ratingList.type) === "FIDE") fide++;
    else nat++;
  }
  return fide >= nat ? "FIDE" : "NATIONAL";
}

/** Multiplier applied to the requested page size before hitting the DB —
 *  ensures we have enough raw rows to fill `limit` merged rows after grouping.
 *  Bounded at 4 (the max number of rating lists per human: 3 FIDE + 1
 *  national). Callers pass `limit` and we fetch `limit * OVERFETCH_FACTOR`. */
export const OVERFETCH_FACTOR = 4;

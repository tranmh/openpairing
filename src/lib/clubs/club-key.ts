import { normalizeGermanName } from "@/lib/rating-lists/name-normalize";
import { transliterate } from "@/lib/slug";

/**
 * Club grouping + slugging helpers for the materialized club directory.
 *
 * The grouping key (`clubKeyFor`) is what collapses many `RatingListEntry`
 * rows into one `Club`. We prefer the **DSB club code (vkz)** because it is a
 * stable per-club identifier that survives club-name spelling drift and is the
 * same key the coordinates dataset uses. DSB rows encode it as the prefix of
 * `nationalId` ("<vkz>-<mglNr>") and always carry a `pkz`; we gate vkz
 * extraction on `pkz` so a foreign national-ID that merely contains a dash
 * isn't mistaken for a DSB code. Non-DSB / FIDE-only rows fall back to a
 * normalized club-name key.
 */

/** Extracts the DSB club code (vkz) from a "<vkz>-<mglNr>" national id.
 *  Returns null for missing input, a leading dash, or a "0" club code. The
 *  "<vkz>-0" placeholder (no member number on file) still has a real vkz, so
 *  it is accepted — only an all-zero/empty vkz is rejected. */
export function vkzOf(nationalId: string | null | undefined): string | null {
  if (!nationalId) return null;
  const trimmed = nationalId.trim();
  if (trimmed === "") return null;
  const dashIdx = trimmed.indexOf("-");
  if (dashIdx <= 0) return null; // no dash, or dash is the first char
  const vkz = trimmed.slice(0, dashIdx).trim();
  if (vkz === "" || vkz === "0") return null;
  return vkz;
}

export interface ClubKeySource {
  nationalId?: string | null;
  /** DSB membership number — its presence marks the row as DSB-sourced, which
   *  is what licenses interpreting `nationalId` as "<vkz>-<mglNr>". */
  pkz?: string | null;
  club?: string | null;
}

/** Returns the stable grouping key for a rating-list row, or null when the row
 *  carries no usable club information. DSB rows key on "vkz:<code>"; everything
 *  else keys on "name:<normalized-club-name>". */
export function clubKeyFor(entry: ClubKeySource): string | null {
  if (entry.pkz && entry.pkz.trim() !== "") {
    const vkz = vkzOf(entry.nationalId);
    if (vkz) return `vkz:${vkz}`;
  }
  const club = entry.club?.trim();
  if (club) {
    const norm = normalizeGermanName(club);
    if (norm) return `name:${norm}`;
  }
  return null;
}

/** Returns the vkz embedded in a club key, or null for name-based keys. Used to
 *  populate `Club.zps` and to match the coordinates dataset by club code. */
export function zpsFromClubKey(clubKey: string): string | null {
  return clubKey.startsWith("vkz:") ? clubKey.slice(4) : null;
}

/** URL-safe slug for a club name: umlauts folded, lowercased, non-alphanumerics
 *  collapsed to single hyphens, trimmed. Returns "club" for an otherwise-empty
 *  result so a slug always exists (the caller still disambiguates duplicates). */
export function slugifyClub(name: string): string {
  // Other accents to their base letter ("Ébersberg" → "ebersberg"), as the
  // tournament slugs do; only new clubs get a slug (a stored one is kept).
  const slug = transliterate(normalizeGermanName(name))
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "club" : slug;
}

import crypto from "node:crypto";

/**
 * Derives a canonical cross-tournament profile key for a player.
 *
 * Priority:
 *   1. FIDE-ID    → `fide-{id}`
 *   2. DSB-ID combo (PKZ + DWZ index) → `dsb-{pkz}-{idx}`
 *   3. National-ID alone → `nat-{id}`
 *   4. Email hash → `email-<sha256-prefix>`
 *
 * Returns null when none of these are set (player can't be linked across
 * tournaments yet — they only have a tournament-local Player row).
 */
export function derivePlayerProfileKey(input: {
  fideId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  nationalId?: string | null;
  email?: string | null;
}): string | null {
  if (input.fideId) return `fide-${input.fideId.trim()}`;
  if (input.pkz && input.dwzIndex != null) {
    return `dsb-${input.pkz.trim()}-${input.dwzIndex}`;
  }
  if (input.nationalId) return `nat-${input.nationalId.trim()}`;
  if (input.email) {
    const hash = crypto
      .createHash("sha256")
      .update(input.email.toLowerCase().trim())
      .digest("hex")
      .slice(0, 12);
    return `email-${hash}`;
  }
  return null;
}

export type ParsedPlayerProfileKey =
  | { type: "fide"; fideId: string }
  | { type: "dsb"; pkz: string; dwzIndex: number }
  | { type: "nat"; nationalId: string }
  | { type: "email"; hash: string };

/**
 * Inverse of `derivePlayerProfileKey`. Single source of truth for parsing —
 * never `split("-")` a profile key manually.
 *
 * The PKZ may itself contain hyphens (e.g. "10-029"), so the dsb variant is
 * `dsb-<pkz>-<dwzIndex>` where <dwzIndex> is the digit run after the LAST
 * hyphen and <pkz> is everything between the `dsb-` prefix and that hyphen.
 * Round-trip invariant: `parsePlayerProfileKey(derivePlayerProfileKey(x))`
 * recovers `{pkz, dwzIndex}` for every non-empty PKZ and non-negative index.
 * (fide/nat/email keys are prefix + remainder, so hyphens in the id are safe.)
 *
 * Returns null for malformed or unknown keys.
 */
export function parsePlayerProfileKey(
  profileKey: string,
): ParsedPlayerProfileKey | null {
  if (profileKey.startsWith("fide-")) {
    const fideId = profileKey.slice("fide-".length);
    return fideId ? { type: "fide", fideId } : null;
  }
  if (profileKey.startsWith("dsb-")) {
    const match = /^dsb-(.+)-(\d+)$/.exec(profileKey);
    if (!match) return null;
    return { type: "dsb", pkz: match[1], dwzIndex: Number.parseInt(match[2], 10) };
  }
  if (profileKey.startsWith("nat-")) {
    const nationalId = profileKey.slice("nat-".length);
    return nationalId ? { type: "nat", nationalId } : null;
  }
  if (profileKey.startsWith("email-")) {
    const hash = profileKey.slice("email-".length);
    return hash ? { type: "email", hash } : null;
  }
  return null;
}

/**
 * Identity shape shared by submitted registration payloads, stored
 * Registration.playerData JSON, and Player rows — the three pools the
 * duplicate-registration guard compares against.
 */
export interface RegistrationIdentity {
  name: string;
  fideId?: string | null;
  nationalId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  /** ISO date string (registration JSON) or Date (Player row). */
  birthDate?: string | Date | null;
}

/**
 * Name normalisation for identity comparison. Unlike `normalizePlayerName`
 * (slug-oriented, strips non-ASCII entirely), this keeps unicode letters so
 * non-Latin names don't all collapse to the empty string and false-match.
 */
function normalizeIdentityName(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function birthYearOf(birthDate: RegistrationIdentity["birthDate"]): number | null {
  if (!birthDate) return null;
  const d = birthDate instanceof Date ? birthDate : new Date(birthDate);
  return Number.isNaN(d.getTime()) ? null : d.getUTCFullYear();
}

/**
 * Decide whether two registration identities refer to the same person.
 * Used by the public registration endpoint's duplicate guard (Bug: the
 * Registration table has no unique constraint, so double-clicked submits
 * minted N identical PENDING rows).
 *
 * Precedence (mirrors derivePlayerProfileKey, WITHOUT the email fallback —
 * a parent registers several kids from one mailbox, so email must never be
 * the identity key):
 *   1. FIDE-ID on both sides → compare ids.
 *   2. nationalId on both sides → compare ids.
 *   3. DSB combo (pkz + dwzIndex) on both sides → compare combos.
 *   4. Fallback: normalised name; when both sides know a birth year it must
 *      match, otherwise same name alone counts as the same person.
 *
 * Known limitation (documented, accepted): two genuinely distinct players
 * with the identical name and no distinguishing id/birth data on either
 * side are treated as duplicates — the arbiter can still add the second
 * player manually.
 */
export function isSameRegistrationIdentity(
  a: RegistrationIdentity,
  b: RegistrationIdentity,
): boolean {
  const aFide = a.fideId?.trim();
  const bFide = b.fideId?.trim();
  if (aFide && bFide) return aFide === bFide;

  const aNat = a.nationalId?.trim();
  const bNat = b.nationalId?.trim();
  if (aNat && bNat) return aNat === bNat;

  const aPkz = a.pkz?.trim();
  const bPkz = b.pkz?.trim();
  if (aPkz && bPkz && a.dwzIndex != null && b.dwzIndex != null) {
    return aPkz === bPkz && a.dwzIndex === b.dwzIndex;
  }

  if (normalizeIdentityName(a.name) !== normalizeIdentityName(b.name)) {
    return false;
  }
  const aYear = birthYearOf(a.birthDate);
  const bYear = birthYearOf(b.birthDate);
  if (aYear != null && bYear != null) return aYear === bYear;
  return true;
}

/**
 * Normalises a player display name into a kebab-case slug. Used when a
 * claimed profile picks a publicSlug, but defaulting from the player's name.
 */
export function normalizePlayerName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

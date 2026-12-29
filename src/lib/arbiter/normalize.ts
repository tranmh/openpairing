import { transliterate } from "@/lib/slug";

/**
 * The arbiter identity key, `ArbiterAlias.normalizedName` (decision D5.8,
 * docs/plans/arbiter-case-decisions.md). One rule, written so that SQL can
 * reproduce it character by character: the migration
 * `prisma/migrations/20261215161000_arbiter_alias_transliterated_keys` re-keyed
 * the stored rows with a PL/pgSQL twin of this function. Change this rule
 * only together with a new data migration of the stored keys.
 *
 * Every character class below is an explicit code-point list (no `\s`,
 * `\p{…}`), so the twin uses the same lists.
 */

/** Invisible format characters (soft hyphen, zero-width space / joiners, direction marks, BOM): removed. */
const FORMAT_CHARS =
  /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g;

/** Every white space JavaScript's `\s` knows (the BOM is a format character above): one plain space. */
const SPACES = /[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/g;

/**
 * Separators after transliteration: every ASCII character but a-z / 0-9,
 * Latin-1 punctuation and symbols (U+0080–U+00BF, × ÷), spacing modifier
 * letters (ʼ ʻ ˈ, used as apostrophes), general and supplemental punctuation
 * (’ ‘ – — …), CJK punctuation, the katakana middle dot and fullwidth ASCII
 * punctuation. A run of them is one dash. Every other character — letters
 * of every script, their remaining marks, other digits — stays in the key.
 */
const SEPARATORS =
  /[\u0000-\u002f\u003a-\u0060\u007b-\u00bf\u00d7\u00f7\u02b0-\u02ff\u2000-\u206f\u2e00-\u2e7f\u3000-\u303f\u30fb\uff00-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]+/g;

// Title prefixes commonly seen in TRF chiefArbiter strings and chess names.
// Matched case-insensitively at the beginning of the name, followed by a
// space. Each prefix is stripped iteratively so stacked titles like
// "Dr. IA Müller" collapse cleanly.
const TITLE_PREFIXES = [
  "Dr.",
  "Dr",
  "IA",
  "FA",
  "NA",
  "FI",
  "FT",
  "GM",
  "WGM",
  "IM",
  "WIM",
  "FM",
  "WFM",
  "CM",
  "WCM",
];

const TITLE_ALTERNATION = TITLE_PREFIXES.map((p) => p.replace(/\./g, "\\.")).join("|");
const PREFIX_PATTERN = new RegExp(`^ *(?:${TITLE_ALTERNATION})(?= )`, "i");

/** The name with format characters removed, white space as single spaces, and its title prefixes stripped. */
function stripTitles(raw: string): string {
  let working = raw.replace(FORMAT_CHARS, "").replace(SPACES, " ").trim();
  let prev: string;
  do {
    prev = working;
    working = working.replace(PREFIX_PATTERN, "").trim();
  } while (working !== prev && working.length > 0);
  return working;
}

/**
 * Normalises a free-text arbiter name (TRF chiefArbiter or form input) into
 * the identity key of its ArbiterAlias row; also the stub page's URL segment
 * `/public/arbiters/<key>`.
 *
 * Rules (D5.8):
 * - Invisible format characters (zero-width space, soft hyphen, BOM, …) are removed.
 * - Stacked title prefixes are stripped ("Dr. IA GM Smith" → "Smith"); a
 *   title after the name ("Smith (IA)") is not.
 * - Latin letters are transliterated like slugs ({@link transliterate}):
 *   ä → ae, ö → oe, ü → ue, ß → ss, ø → o, ł → l, every other accent
 *   dropped (é → e, č → c, İ / ı → i). "Weiß" and "Weiss" are one arbiter;
 *   "Müller" and "Muller" stay two ("mueller" / "muller").
 * - Lowercase; spaces, commas, hyphens, apostrophes and other punctuation
 *   become one dash; no dash at either end. Name order is kept: "Müller,
 *   Hans" and "Hans Müller" are two keys (the arbiter claims both).
 * - Letters of other scripts stay as they are, lowercased, with the accents
 *   U+0300–U+036F dropped like Latin ones ("Иванов, Иван" → "иванов-иван";
 *   й → и, ё → е). Only a name without any letter or digit returns "".
 * - The result is NFC.
 *
 * Idempotent: normalising a key returns it unchanged.
 */
export function normalizeArbiterName(raw: string): string {
  if (!raw) return "";
  const working = stripTitles(raw);
  if (working === "") return "";
  return transliterate(working)
    .replace(SEPARATORS, "-")
    .replace(/^-+|-+$/g, "")
    .normalize("NFC");
}

const LEGACY_PREFIX_PATTERN = new RegExp(`^\\s*(?:${TITLE_ALTERNATION})(?=\\s)`, "i");

/**
 * The key rows were stored with before D5.8: accents stripped (NFD), every
 * other character (ß, ø, ł, every non-Latin letter included) a dash. Kept
 * only to find what the old rule pointed to: an old `/public/arbiters/<key>`
 * link, and the rows the D5.8 migration had to leave under their old key
 * (two different users had claimed the rows it would have merged).
 */
export function legacyArbiterKey(raw: string): string {
  if (!raw) return "";
  let working = raw.trim();
  if (working === "") return "";
  let prev: string;
  do {
    prev = working;
    working = working.replace(LEGACY_PREFIX_PATTERN, "").trim();
  } while (working !== prev && working.length > 0);
  return working
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

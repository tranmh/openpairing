const MAX_SLUG_LENGTH = 80;
const MIN_SLUG_LENGTH = 3;

/** German letters spelled out (ä → ae, ß → ss), as German URLs and file names write them. */
const GERMAN_LETTERS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss", ẞ: "ss" };
/** Latin letters that are not a base letter plus an accent (no NFD decomposition). */
const OTHER_LETTERS: Record<string, string> = {
  ø: "o", ł: "l", đ: "d", ð: "d", ħ: "h", ı: "i", ŀ: "l", æ: "ae", œ: "oe", þ: "th",
};

/**
 * Latin text spelled with the letters a-z: the German umlauts and ß written
 * out (ä → ae, ö → oe, ü → ue, ß → ss), ø / ł / đ / æ / œ / þ as their base
 * letters, every other accent dropped (é → e, č → c). Lowercase. Letters of
 * other scripts stay as they are (the caller drops what it cannot use).
 */
export function transliterate(input: string): string {
  return input
    .normalize("NFC")
    .toLowerCase()
    .replace(/[äöüßẞ]/g, (c) => GERMAN_LETTERS[c])
    .replace(/[øłđðħıŀæœþ]/g, (c) => OTHER_LETTERS[c])
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Normalizes a string into a URL-safe slug segment: {@link transliterate}d
 * ("Groß-Gerau" → "gross-gerau", "Łódź" → "lodz"), only [a-z0-9-], runs of
 * other characters as one dash, no dash at either end.
 *
 * Only new slugs and file names use it: a stored slug is never generated
 * again, so a changed rule does not move a public URL.
 */
export function slugify(input: string): string {
  return transliterate(input)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Truncates a slug prefix so that `-${suffix}` always fits within
 * MAX_SLUG_LENGTH. The timestamp suffix is the uniqueness component: if
 * truncation ever cut it off, the result would be deterministic for a given
 * input, and slugs land in `@unique` columns — a second copy/import of a
 * long-named tournament would generate the SAME slug and crash with a
 * unique-constraint violation instead of succeeding.
 */
function fitPrefix(prefix: string, suffix: string): string {
  const trimmed = prefix
    .slice(0, MAX_SLUG_LENGTH - suffix.length - 1)
    .replace(/-+$/, "");
  return trimmed || "tournament";
}

/**
 * Generates a unique slug from a name with a timestamp suffix.
 * Always produces a valid slug (3-80 chars, lowercase alphanumeric + hyphens).
 * The suffix always survives truncation — see fitPrefix.
 */
export function generateSlug(name: string): string {
  const suffix = Date.now().toString(36);
  const base = slugify(name);
  const stem = base.length >= MIN_SLUG_LENGTH ? base : "tournament";
  return `${fitPrefix(stem, suffix)}-${suffix}`;
}

/**
 * Generates a derived slug for copy/split/import operations.
 * Combines a source slug with an optional label and timestamp, truncated to
 * 80 chars. The suffix always survives truncation — see fitPrefix.
 */
export function deriveSlug(sourceSlug: string, label?: string): string {
  const suffix = Date.now().toString(36);
  const parts = [sourceSlug];
  if (label) {
    const slugLabel = slugify(label);
    if (slugLabel) parts.push(slugLabel);
  }
  return `${fitPrefix(parts.join("-"), suffix)}-${suffix}`;
}

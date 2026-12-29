/**
 * German-umlaut + ß handling for cross-list player matching.
 *
 * Real-world case: the DSB DWZ export keeps the canonical German spelling
 * ("Köhlmann, Max", "Müller, Hans", "Weiß, Sabine") while the FIDE export
 * folds those characters to ASCII ("Koehlmann", "Mueller", "Weiss"). Without
 * a normalization layer the same human shows up twice in the picker.
 *
 * Two related concerns:
 *
 *   - **Comparison / merge fallback.** {@link normalizeGermanName} folds
 *     umlauts + ß and lowercases so two spellings produce the same key.
 *     Used in {@link mergeRawEntries} as a (name + birthDate) fallback when
 *     no ID-based merge fires.
 *
 *   - **Search input.** A user typing "Köhlmann" should also find the FIDE
 *     row "Koehlmann", and vice versa. {@link expandGermanNameVariants}
 *     returns all spellings of an input so the route can OR-expand its
 *     name filter. The expansion is bounded — there are at most 4 umlaut
 *     classes per input character, so name length N has ≤ 2^N variants but
 *     real names cap at 2-3 umlauts (8 variants) in practice.
 *
 * Display-side preference (pick the German spelling when both are
 * available) lives in `search-merge.ts:pickDisplayName`.
 */

/** Pairs of "German source character" → "FIDE ASCII fold". Lower- and
 *  upper-case are listed separately so case is preserved during display
 *  variant generation. */
export const GERMAN_FOLD_PAIRS: ReadonlyArray<[string, string]> = [
  ["ä", "ae"],
  ["ö", "oe"],
  ["ü", "ue"],
  ["Ä", "Ae"],
  ["Ö", "Oe"],
  ["Ü", "Ue"],
  ["ß", "ss"],
];

/** Reverse map for search-input expansion: when the user typed the ASCII
 *  variant we also try the umlaut variant. ß has no upper-case form in
 *  pre-2017 orthography; we treat "SS" → "ß" as ambiguous and skip it
 *  (would over-match on common all-caps strings like "WASSER"). */
const ASCII_TO_GERMAN_PAIRS: ReadonlyArray<[string, string]> = [
  ["ae", "ä"],
  ["oe", "ö"],
  ["ue", "ü"],
  ["Ae", "Ä"],
  ["Oe", "Ö"],
  ["Ue", "Ü"],
  // All-caps surnames ("MUELLER, Hans" — Swiss-Manager style) must find the
  // umlauted DSB row too; the search is case-insensitive, so "MÜLLER" does.
  ["AE", "Ä"],
  ["OE", "Ö"],
  ["UE", "Ü"],
  ["ss", "ß"],
];

/**
 * Folds German umlauts + ß to ASCII, lowercases, collapses internal
 * whitespace, and canonicalises the "Last,First" separator so two
 * spellings of the same name produce the same key.
 *
 * The separator step removes whitespace around commas: DSB exports use
 * "Tran,Minh" (no space) while FIDE writes "Tran, Minh". Both folded
 * to the no-space form here.
 *
 * Examples:
 *   "Köhlmann,Max"   → "koehlmann,max"
 *   "Koehlmann, Max" → "koehlmann,max"
 *   "Tran , Minh"      → "tran,minh"
 */
export function normalizeGermanName(name: string): string {
  // NFC first: a decomposed "u\u0308" (macOS, some CSV exports) is the same
  // letter as "ü" and must fold the same way.
  let out = name.normalize("NFC");
  for (const [from, to] of GERMAN_FOLD_PAIRS) {
    out = out.split(from).join(to);
  }
  return out
    .trim()
    .toLowerCase()
    .replace(/\s*,\s*/g, ",")
    .replace(/\s+/g, " ");
}

/**
 * Returns every comma-spacing variant of an input — at minimum the input
 * itself plus the "other" spacing convention. Names without a comma
 * separator pass through unchanged.
 *
 * Examples:
 *   "Tran,Minh"   → ["Tran,Minh", "Tran, Minh"]
 *   "Tran, Minh"  → ["Tran, Minh", "Tran,Minh"]
 *   "Tran , Minh" → ["Tran , Minh", "Tran,Minh", "Tran, Minh"]
 *   "Schmidt"     → ["Schmidt"]
 *
 * Used by the search route to expand a query like "Tran,Minh" so it also
 * finds the FIDE row "Tran, Minh", and vice versa.
 */
export function expandCommaSpacingVariants(input: string): string[] {
  if (!input.includes(",")) return [input];
  const variants = new Set<string>();
  variants.add(input);
  variants.add(input.replace(/\s*,\s*/g, ","));
  variants.add(input.replace(/\s*,\s*/g, ", "));
  return Array.from(variants);
}

/**
 * Returns every spelling of the input that could correspond to the same
 * German name. The original is always first; ASCII↔umlaut substitutions
 * follow. Caps the output at 8 variants — real names with more than three
 * umlaut classes are vanishingly rare, and the cap guards against
 * worst-case OR-expansion in the SQL WHERE clause.
 *
 * Examples:
 *   "Köhlmann"  → ["Köhlmann", "Koehlmann"]
 *   "Mueller" → ["Mueller", "Müller"]
 *   "Müller"  → ["Müller", "Mueller"]
 *   "Weiß"    → ["Weiß", "Weiss"]
 *   "Weiss"   → ["Weiss", "Weiß"]
 */
export function expandGermanNameVariants(input: string): string[] {
  const trimmed = input.normalize("NFC").trim();
  if (trimmed.length === 0) return [];

  const variants = new Set<string>();
  variants.add(trimmed);

  // Forward fold: every umlaut → ASCII. Always-safe substitution.
  const folded = trimmed
    .split("")
    .map((char) => {
      for (const [from, to] of GERMAN_FOLD_PAIRS) {
        if (char === from) return to;
      }
      return char;
    })
    .join("");
  if (folded !== trimmed) variants.add(folded);

  // Reverse fold: every ASCII bigram → umlaut. Less safe (ambiguous in
  // general — "auer" could be "äuer" or stay "auer") so we do a single
  // replacement per occurrence and stop at 8 variants. Iteratively expand
  // each existing variant by replacing one occurrence at a time.
  const queue = Array.from(variants);
  while (queue.length > 0 && variants.size < 8) {
    const candidate = queue.shift()!;
    for (const [from, to] of ASCII_TO_GERMAN_PAIRS) {
      const idx = candidate.indexOf(from);
      if (idx === -1) continue;
      const next =
        candidate.slice(0, idx) + to + candidate.slice(idx + from.length);
      if (!variants.has(next)) {
        variants.add(next);
        queue.push(next);
        if (variants.size >= 8) break;
      }
    }
  }

  return Array.from(variants);
}

/**
 * Counts diacritic/special characters in a string — used by the merge step
 * to prefer the DSB (umlauted) spelling over the FIDE (ASCII-folded)
 * spelling when both are present for the same human.
 */
export function countGermanDiacritics(name: string): number {
  let count = 0;
  for (const char of name.normalize("NFC")) {
    if (char === "ä" || char === "ö" || char === "ü") count++;
    if (char === "Ä" || char === "Ö" || char === "Ü") count++;
    if (char === "ß") count++;
  }
  return count;
}

/** Words of academic titles / degrees ("Dr.", "Prof.", "Dipl.-Ing.", "Dr. med.", "Dr. h.c."). */
const ACADEMIC_TITLE_WORDS = new Set([
  "prof", "dr", "dipl", "ing", "mag", "med", "dent", "vet", "rer", "nat", "pol", "oec", "phil",
  "jur", "habil", "kfm", "inf", "theol", "paed", "sc", "h", "c",
]);

/**
 * Whether a token (lower case, no spaces) is an academic title or degree:
 * "dr.", "dr", "prof.", "dipl.-ing.", "dr.-ing.", "med.". Initials ("h.",
 * "h.c.") are not; "h.c." counts only after another title (see
 * {@link nameMatchKey}). A word without a dot counts only for "dr" and "prof".
 */
function isAcademicTitleToken(token: string): boolean {
  if (token === "dr" || token === "prof") return true;
  if (!token.includes(".")) return false;
  const words = token.split(/[.-]+/).filter((w) => w !== "");
  if (words.length === 0 || !words.every((w) => ACADEMIC_TITLE_WORDS.has(w))) return false;
  return words.some((w) => w !== "h" && w !== "c");
}

/**
 * The key two spellings of one person's name are compared by, FOR MATCHING
 * ONLY (never displayed or stored): {@link normalizeGermanName}, then
 * academic titles and degrees dropped — the DSB list writes them as a third
 * part ("Müller,Hans,Dr."), FIDE leaves them out ("Mueller, Hans").
 *
 *   "Müller,Hans,Dr."        → "mueller,hans"
 *   "Mueller, Dr. Hans"      → "mueller,hans"
 *   "Schmidt,Eva,Prof. Dr."  → "schmidt,eva"
 *   "Meier,H."               → "meier,h."   (an initial stays)
 *   "Meier,H.C."             → "meier,h.c." (initials, no title before them)
 */
export function nameMatchKey(name: string): string {
  return normalizeGermanName(name)
    .split(",")
    .map((part) => {
      const tokens = part.split(" ").filter((token) => token !== "");
      // "h.c." (honoris causa) is a title only next to one ("Dr. h.c.").
      const titled = tokens.some(isAcademicTitleToken);
      return tokens
        .filter((token) => !isAcademicTitleToken(token) && !(titled && token === "h.c."))
        .join(" ");
    })
    .filter((part) => part !== "")
    .join(",");
}

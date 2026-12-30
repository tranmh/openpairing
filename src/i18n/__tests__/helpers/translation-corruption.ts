/**
 * Detectors for machine-translation corruption in the message bundles.
 *
 * The bulk translation run that produced the 29 non-source locales left
 * three kinds of junk behind that a human reader spots instantly but the
 * key/placeholder parity tests cannot see:
 *
 *  - stutter: a word or short phrase repeated back to back
 *    ("Yardım Yardım Yardım …", "Web Sitesi Web Sitesi"),
 *  - blow-ups: a value wildly longer than its English source (usually the
 *    same stutter, or a sentence that has nothing to do with the key),
 *  - leaked artefacts: the "Q" residue the MT engine left where it
 *    protected `{placeholders}` and "&" ("{name}Q", "QQ0Q"), and
 *    translator-context notes copied into the value ("@info:tooltip",
 *    "City name (optional, …)", "france. kgm", "XNUMX" transliterated),
 *  - mangled invariant data: the operator's e-mail, phone, postal address
 *    and statute citations on the legal pages.
 *
 * Kept as pure functions so the test and ad-hoc audit scripts share them.
 */

export interface Entry {
  key: string;
  value: string;
}

/** Flatten a nested bundle into dotted keys with string leaves. */
export function flattenBundle(
  obj: Record<string, unknown>,
  prefix = "",
): Entry[] {
  const out: Entry[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      out.push(...flattenBundle(v as Record<string, unknown>, key));
    } else if (typeof v === "string") {
      out.push({ key, value: v });
    }
  }
  return out;
}

/**
 * Fields of a help content object (`src/app/help/content*.ts`) that are
 * never translated: section anchors, emoji icons, copyable snippets and
 * in-app link targets. Parity tests pin them byte-identical instead.
 */
const HELP_UNTRANSLATED_FIELDS = new Set(["id", "icon", "code", "url"]);

/**
 * Flatten a help content object into dotted paths with string leaves
 * (array elements get their index: `playerSection.0.items.2.title`), so a
 * locale's value can be compared with the English one at the same path.
 * Untranslated fields are left out.
 */
export function flattenHelpContent(node: unknown, prefix = ""): Entry[] {
  const out: Entry[] = [];
  const children: [string, unknown][] = Array.isArray(node)
    ? node.map((v, i) => [String(i), v])
    : typeof node === "object" && node !== null
      ? Object.entries(node)
      : [];
  for (const [k, v] of children) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      if (!HELP_UNTRANSLATED_FIELDS.has(k)) out.push({ key, value: v });
    } else {
      out.push(...flattenHelpContent(v, key));
    }
  }
  return out;
}

/**
 * Replace ICU syntax and rich-text tags with a separator so neither the
 * argument names nor the plural/select keywords take part in the word
 * comparison, while the literal text inside plural branches still does.
 */
export function stripMessageSyntax(msg: string): string {
  return msg
    .replace(/<[^<>]*>/g, " | ") // <b>, </link>
    .replace(/\bSie sie\b/g, "Sie") // German: "legen Sie sie an", you + them
    .replace(/\{\s*\w+\s*,\s*\w+\s*,/g, " | ") // {count, plural,
    .replace(/\{\s*\w+\s*(?:,\s*\w+\s*)?\}/g, " | ") // {name} / {n, number}
    .replace(/[{}#]/g, " | ");
}

// A word is a run of letters (plus combining marks, so Arabic shadda or
// decomposed accents do not split it). Letters joined by an apostrophe, a
// hyphen or the Catalan middle dot form one word: "URL'er", "en-tap",
// "Cancel·la", "orang-orang".
const WORD = String.raw`\p{L}[\p{L}\p{M}]*(?:['’·\-]\p{L}[\p{L}\p{M}]*)*`;
const TOKEN_RE = new RegExp(`${WORD}|\\S`, "gu");
const WORD_RE = new RegExp(`^${WORD}$`, "u");

/** Longest phrase (in words) checked for back-to-back repetition. */
const MAX_PHRASE_WORDS = 3;

/**
 * Rule (a): return every word or phrase of up to three words that is
 * immediately followed by itself (case-insensitive). Single words must
 * have at least two letters; any punctuation between the two copies
 * breaks the match ("hyvä — hyvä" is not a stutter).
 */
export function findRepeatedPhrases(value: string): string[] {
  const tokens = stripMessageSyntax(value).match(TOKEN_RE) ?? [];
  const hits: string[] = [];
  for (let n = 1; n <= MAX_PHRASE_WORDS; n++) {
    for (let i = 0; i + 2 * n <= tokens.length; i++) {
      const first = tokens.slice(i, i + n);
      const second = tokens.slice(i + n, i + 2 * n);
      if (!first.every((t) => WORD_RE.test(t))) continue;
      if (n === 1 && first[0].replace(/\p{M}/gu, "").length < 2) continue;
      const same = first.every(
        (t, j) => t.toLocaleLowerCase() === second[j].toLocaleLowerCase(),
      );
      if (same) hits.push(first.join(" "));
    }
  }
  return [...new Set(hits)];
}

/** Rule (b) thresholds: flagged only when BOTH are exceeded. */
export const LENGTH_RATIO_LIMIT = 3;
export const LENGTH_EXCESS_LIMIT = 30;

/**
 * Rule (b): a translation more than 3x as long as its English source AND
 * more than 30 characters longer. The absolute floor keeps short labels
 * whose natural translation is wordy ("Peak" → "Առավելագույն վարկանիշ",
 * "Rated" → "Valido per la valutazione") out; no genuine translation in
 * the shipped bundles comes close to both limits.
 */
export function isLengthBlowUp(value: string, source: string): boolean {
  const v = [...value].length;
  const s = [...source].length;
  return v > LENGTH_RATIO_LIMIT * s && v - s > LENGTH_EXCESS_LIMIT;
}

/**
 * Rule (d): artefacts of the machine-translation pipeline.
 *  - `}Q`, `QQ`, `Q&`, `Q{`: residue of the engine's placeholder / "&"
 *    protection ("{name}Q", "QQ0Q" for "&").
 *  - KDE-catalogue context notes copied into the value: "@info",
 *    "<country>. kgm", "City/Constellation name (optional…)",
 *    "Noun, a list of items", "Error message", "date=" (a wiki template).
 *  - "XNUMX" (and its Cyrillic transliteration "НУМК") — the engine's
 *    stand-in for digits.
 * Only flagged when the English source does not contain the same marker.
 */
export const JUNK_MARKER_RE =
  /\}Q|QQ|Q[&{]|@ ?info\b|\bkgm\b|name \(optional|Noun, a list|Error message|date=|XNUMX|НУМК/;

export function hasJunkMarker(value: string, source: string): boolean {
  return JUNK_MARKER_RE.test(value) && !JUNK_MARKER_RE.test(source);
}

/**
 * Shorter forms of the same "&" / placeholder residue that JUNK_MARKER_RE
 * misses: a lone `&Q` ("Ebeveynler &Q Trençiler", "Pairings &Q") and a
 * digit between two Qs glued to a word ("SQ0Q Bracket"), and its Cyrillic
 * transliteration "КК0КК" ("Сачувај КК0КК Затвори"). Applied to the help
 * content and the message bundles alike.
 */
export const SHORT_RESIDUE_RE = /&Q\b|Q\dQ|КК\d+КК/;

/** {@link hasJunkMarker} plus {@link SHORT_RESIDUE_RE}. */
export function hasJunkMarkerStrict(value: string, source: string): boolean {
  return (
    hasJunkMarker(value, source) ||
    (SHORT_RESIDUE_RE.test(value) && !SHORT_RESIDUE_RE.test(source))
  );
}

/**
 * The other trace of the same "&" protection: one side of "X & Y" lost, so
 * the value begins or ends with the ampersand ("Rezultati parova &",
 * "& sluiten opslaan", "& Xoá"). Applied to the message bundles; the help
 * content still carries about 200 such values (docs/plans/
 * open-issues-after-refactoring.md, translations).
 */
export const DANGLING_AMPERSAND_RE = /^\s*&|&\s*$/;

export function hasDanglingAmpersand(value: string, source: string): boolean {
  return DANGLING_AMPERSAND_RE.test(value) && !DANGLING_AMPERSAND_RE.test(source);
}

const EMAIL_SRC = String.raw`[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}`;
const EMAIL_ALL_RE = new RegExp(EMAIL_SRC, "gu");
const EMAIL_ONE_RE = new RegExp(EMAIL_SRC, "u");
/** Example addresses a locale may localise ("ihre@email.de", "ana@örnek.com"). */
const EXAMPLE_EMAIL_DOMAINS = new Set(["example.com", "email.com"]);
const PHONE_RE = /\+\d[\d ]{6,}\d/g;
/** German statutes cited on the legal pages; they have no translation. */
const STATUTE_RE = /\b(TMG|RStV)\b/g;
const SECTION_RE = /§§?\s*(\d+)/g;
/**
 * Imprint operator name and postal address: a legal identification that
 * must stay deliverable, so never translated or transliterated.
 */
const VERBATIM_KEYS = new Set([
  "legal.impressum.providerName",
  "legal.impressum.providerStreet",
  "legal.impressum.providerCity",
]);

/**
 * Rule (e): data that must survive translation unchanged. The MT run
 * mangled the operator's contact details on the legal pages (spaces
 * around "@", wrong digits, "kde-l10n-vi@kde.org", the street translated
 * as "Kateqoriya 9", i.e. "Category 9"), which no wording rule can see.
 *  - every real e-mail address and phone number in the English source
 *    appears verbatim; an example address (example.com / email.com) may
 *    be localised but must stay a well-formed address,
 *  - cited German statutes (TMG, RStV) keep their abbreviation and, in
 *    the same value, every section number,
 *  - the imprint operator name, street and city are copied verbatim.
 */
export function findInvariantViolations(
  key: string,
  value: string,
  source: string,
): string[] {
  const problems: string[] = [];
  for (const address of source.match(EMAIL_ALL_RE) ?? []) {
    const domain = address.split("@")[1].toLowerCase();
    if (EXAMPLE_EMAIL_DOMAINS.has(domain)) {
      if (!EMAIL_ONE_RE.test(value) || /\s@|@\s/.test(value)) {
        problems.push(`example e-mail not well-formed (en: ${address})`);
      }
    } else if (!value.includes(address)) {
      problems.push(`e-mail ${address} missing`);
    }
  }
  for (const phone of source.match(PHONE_RE) ?? []) {
    if (!value.includes(phone)) problems.push(`phone ${phone} missing`);
  }
  const statutes = new Set(source.match(STATUTE_RE) ?? []);
  for (const statute of statutes) {
    if (!new RegExp(`\\b${statute}\\b`).test(value)) {
      problems.push(`statute ${statute} missing`);
    }
  }
  // Section numbers only where a statute is cited ("FIDE C.04.2 §2.1" in
  // a help text is prose, not a legal citation).
  if (statutes.size > 0) {
    for (const [, section] of source.matchAll(SECTION_RE)) {
      if (!new RegExp(`(^|\\D)${section}(\\D|$)`).test(value)) {
        problems.push(`section number ${section} missing`);
      }
    }
  }
  if (VERBATIM_KEYS.has(key) && value !== source) {
    problems.push(`must equal en verbatim (${JSON.stringify(source)})`);
  }
  return problems;
}

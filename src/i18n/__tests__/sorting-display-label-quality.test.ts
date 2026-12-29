import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * R8 guard: the rating-criterion labels (`sortingDisplay.*`) and the
 * "Sorting/Display" field label (`tournament.sortingDisplay`) are interpolated
 * into the pre-R1 sort dialog, its select, the players/teams notices and
 * tooltips. Machine-translation debris there reads as nonsense to arbiters,
 * so it is pinned for every non-source locale:
 *
 * - English abbreviations "Nat"/"Int" copied verbatim (capitalised; lowercase
 *   local abbreviations like fr/ro "nat."/"int." are fine) and their
 *   transliterations (Нат., Инт., نات, 纳特, Nasi, Nata.);
 * - text glued onto the ICU select ("Int.{fideType");
 * - Latin words (3+ letters) in non-Latin-script locales, except Elo / FIDE;
 * - known garbage / untranslated field labels (e.g. "shopping/playing",
 *   "registration", "playback", English "Sorting"/"Display").
 */
const MESSAGES = resolve(__dirname, "../../../messages");
const SOURCE = new Set(["en", "de"]);
const NON_LATIN = new Set(["ar", "bg", "el", "hy", "ja", "mk", "ru", "sr", "uk", "zh"]);
const LATIN_ALLOWED = new Set(["Elo", "FIDE", "fideType", "select", "other", "FIDE_RAPID", "FIDE_BLITZ"]);
const LABEL_KEYS = [
  "NATIONAL_RATING",
  "INTERNATIONAL_RATING",
  "INT_THEN_NAT_RATING",
  "NAT_THEN_INT_RATING",
  "RATING_MAX",
  "NATIONAL_RATING_ONLY",
  "INTERNATIONAL_RATING_ONLY",
];
const FIELD_LABEL_DENY = ["Sorting", "Display", "Qeydiyyat", "Kiểu", "التسوق", "اللعب", "播放"];
const ABBREV_DEBRIS = /\b(Nat|Int)\b|Нат\.|Инт\.|نات|纳特|\bNasi\b|\bNata\./;

const locales = readdirSync(MESSAGES)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.replace(/\.json$/, ""))
  .filter((l) => !SOURCE.has(l));

function load(locale: string) {
  return JSON.parse(readFileSync(resolve(MESSAGES, `${locale}.json`), "utf8")) as {
    sortingDisplay: Record<string, string>;
    tournament: { sortingDisplay: string };
  };
}

function problems(locale: string, value: string): string[] {
  const out: string[] = [];
  if (ABBREV_DEBRIS.test(value)) out.push("copied/transliterated Nat/Int abbreviation");
  if (/[A-Za-z.]\{fideType/.test(value)) out.push("text glued onto {fideType");
  if (NON_LATIN.has(locale)) {
    const latin = (value.match(/[A-Za-z_]{3,}/g) ?? []).filter((w) => !LATIN_ALLOWED.has(w));
    if (latin.length > 0) out.push(`Latin words: ${latin.join(", ")}`);
  }
  return out;
}

describe("sortingDisplay labels are free of machine-translation debris", () => {
  for (const locale of locales) {
    it(`${locale}.json`, () => {
      const bundle = load(locale);
      const found: string[] = [];
      for (const key of LABEL_KEYS) {
        for (const p of problems(locale, bundle.sortingDisplay[key])) {
          found.push(`sortingDisplay.${key}: ${p} — ${bundle.sortingDisplay[key]}`);
        }
      }
      const field = bundle.tournament.sortingDisplay;
      for (const bad of FIELD_LABEL_DENY) {
        if (field.includes(bad)) found.push(`tournament.sortingDisplay contains "${bad}" — ${field}`);
      }
      for (const p of problems(locale, field)) found.push(`tournament.sortingDisplay: ${p} — ${field}`);
      expect(found).toEqual([]);
    });
  }
});

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { locales } from "../config";
import { flattenBundle } from "./helpers/translation-corruption";

/**
 * "Save" machine-translated in the wrong sense: Russian "Скачать" (download)
 * or "Спасти" (rescue), Arabic "أنقذ" (rescue). The parity tests only
 * compare keys, so "Скачать & Close" passed them all (Altbach day, F-B5).
 */

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

function load(locale: string): Map<string, string> {
  return new Map(
    flattenBundle(
      JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8")),
    ).map((e) => [e.key, e.value]),
  );
}

const en = load("en");

/** Wrong-sense words for "save", per locale. */
const WRONG_SAVE: Record<string, RegExp> = {
  ru: /скача|спас/i,
  ar: /نقذ/,
};

/** en values that use "save" in the sense of storing data. */
const SAVE_KEYS = [...en.entries()]
  .filter(([, v]) => /\bsav(e|ed|es|ing)\b/i.test(v))
  .map(([k]) => k);

describe("save labels", () => {
  for (const [locale, wrong] of Object.entries(WRONG_SAVE)) {
    it(`${locale}.json translates "save" as storing, not downloading or rescuing`, () => {
      const bundle = load(locale);
      const bad = SAVE_KEYS.filter((k) => wrong.test(bundle.get(k) ?? "")).map(
        (k) => `${k}: ${bundle.get(k)}`,
      );
      expect(bad).toEqual([]);
    });
  }

  it("ru.json translates download / upload / run in their own sense", () => {
    const ru = load("ru");
    const bad = [...en.entries()]
      .filter(([k, v]) => /\b(upload|run)\b/i.test(v) && !/download/i.test(v) && /скача/i.test(ru.get(k) ?? ""))
      .map(([k]) => `${k}: ${ru.get(k)}`);
    expect(bad).toEqual([]);
  });

  for (const locale of locales.filter((l) => l !== "en")) {
    it(`${locale}.json: "Save & Close" / "Save & Add Another" are translated whole`, () => {
      const bundle = load(locale);
      for (const key of ["common.saveAndClose", "common.saveAndAddAnother"]) {
        const value = bundle.get(key) ?? "";
        expect(value, `${locale}:${key}`).not.toMatch(/\b(Save|Close|Add)\b/);
        if (WRONG_SAVE[locale]) expect(value, `${locale}:${key}`).not.toMatch(WRONG_SAVE[locale]);
      }
    });
  }
});

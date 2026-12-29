import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";
import { locales, defaultLocale } from "../config";

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

function loadBundle(locale: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8")
  );
}

/**
 * Recursively collect all leaf keys from a nested object.
 * Returns paths like "common.save", "tournament.name".
 */
function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      keys.push(...collectKeys(value as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys;
}

/**
 * Recursively collect all leaf values from a nested object.
 */
function collectEntries(
  obj: Record<string, unknown>,
  prefix = ""
): { key: string; value: unknown }[] {
  const entries: { key: string; value: unknown }[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      entries.push(
        ...collectEntries(value as Record<string, unknown>, path)
      );
    } else {
      entries.push({ key: path, value });
    }
  }
  return entries;
}

/**
 * Extract top-level interpolation placeholders from an ICU message string.
 * Handles simple {var} placeholders and ICU plural/select {var, plural, ...} patterns.
 * Only returns the variable names, not the literal text inside plural/select blocks.
 */
function extractPlaceholders(msg: string): string[] {
  const placeholders: string[] = [];
  let depth = 0;
  let i = 0;

  while (i < msg.length) {
    if (msg[i] === "{") {
      if (depth === 0) {
        // Find the variable name (first word after {)
        const start = i + 1;
        let end = start;
        while (end < msg.length && /\w/.test(msg[end])) end++;
        const name = msg.slice(start, end);
        if (name) placeholders.push(name);
      }
      depth++;
    } else if (msg[i] === "}") {
      depth--;
    }
    i++;
  }

  return placeholders.sort();
}

describe("i18n config", () => {
  it("has 'de' as default locale", () => {
    expect(defaultLocale).toBe("de");
  });

  it("supports the chess-results.com language set (31 locales)", () => {
    // Source-of-truth bundles.
    expect(locales).toContain("de");
    expect(locales).toContain("en");
    // The chess-results.com language set we mirror (Faroese excluded — no
    // reliable machine-translation source available).
    const expected = [
      "de", "en", "fr", "ro", "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr",
      "cs", "da", "fi", "el", "id", "it", "ja", "mk", "lt", "nl", "pl",
      "pt", "ru", "sr", "sk", "sv", "tr", "uk", "vi",
    ];
    expect([...locales].sort()).toEqual([...expected].sort());
    expect(locales).toHaveLength(31);
  });
});

describe("additional-locale parity (every non-source locale vs en)", () => {
  const enKeys = collectKeys(en).sort();
  const enEntries = collectEntries(en);

  // Every locale except the two source-authored bundles (de is checked against
  // en separately below). Loaded from disk so new locales are covered without
  // touching this file.
  const additionalLocales = locales.filter((l) => l !== "en" && l !== "de");

  for (const name of additionalLocales) {
    const bundle = loadBundle(name);
    describe(`${name}.json`, () => {
      const localeKeys = collectKeys(bundle).sort();

      it(`has the same top-level namespaces as en.json`, () => {
        expect(Object.keys(bundle).sort()).toEqual(Object.keys(en).sort());
      });

      it(`has the exact same set of keys as en.json`, () => {
        const onlyInEn = enKeys.filter((k) => !localeKeys.includes(k));
        const onlyInLocale = localeKeys.filter((k) => !enKeys.includes(k));
        if (onlyInEn.length > 0) {
          throw new Error(
            `Keys in en.json missing from ${name}.json:\n  ${onlyInEn.join("\n  ")}`
          );
        }
        if (onlyInLocale.length > 0) {
          throw new Error(
            `Keys in ${name}.json missing from en.json:\n  ${onlyInLocale.join("\n  ")}`
          );
        }
      });

      it(`has no empty values`, () => {
        const empty = collectEntries(bundle).filter(
          (e) => typeof e.value === "string" && e.value.trim() === ""
        );
        if (empty.length > 0) {
          throw new Error(
            `Empty values in ${name}.json:\n  ${empty.map((e) => e.key).join("\n  ")}`
          );
        }
      });

      it(`has only string values`, () => {
        const nonString = collectEntries(bundle).filter(
          (e) => typeof e.value !== "string"
        );
        if (nonString.length > 0) {
          throw new Error(
            `Non-string values in ${name}.json:\n  ${nonString
              .map((e) => `${e.key}: ${typeof e.value}`)
              .join("\n  ")}`
          );
        }
      });

      it(`has interpolation placeholders matching en.json`, () => {
        const localeMap = new Map(
          collectEntries(bundle).map((e) => [e.key, e.value])
        );
        const mismatches: string[] = [];
        for (const entry of enEntries) {
          if (typeof entry.value !== "string") continue;
          const localeValue = localeMap.get(entry.key);
          if (typeof localeValue !== "string") continue;
          const a = extractPlaceholders(entry.value);
          const b = extractPlaceholders(localeValue);
          if (JSON.stringify(a) !== JSON.stringify(b)) {
            mismatches.push(
              `${entry.key}: EN has {${a.join(", ")}}, ${name.toUpperCase()} has {${b.join(", ")}}`
            );
          }
        }
        if (mismatches.length > 0) {
          throw new Error(
            `Interpolation placeholder mismatches:\n  ${mismatches.join("\n  ")}`
          );
        }
      });

      it(`is actually translated (not copied from en.json)`, () => {
        const localeMap = new Map(
          collectEntries(bundle).map((e) => [e.key, e.value])
        );
        let identical = 0;
        let total = 0;
        for (const entry of enEntries) {
          if (typeof entry.value !== "string") continue;
          total++;
          if (entry.value === localeMap.get(entry.key)) identical++;
        }
        expect(identical / total).toBeLessThan(0.25);
      });
    });
  }
});

describe("translation file structure", () => {
  const enKeys = collectKeys(en).sort();
  const deKeys = collectKeys(de).sort();

  it("en.json and de.json have the same top-level namespaces", () => {
    const enNamespaces = Object.keys(en).sort();
    const deNamespaces = Object.keys(de).sort();
    expect(enNamespaces).toEqual(deNamespaces);
  });

  it("en.json and de.json have the exact same set of keys", () => {
    const onlyInEn = enKeys.filter((k) => !deKeys.includes(k));
    const onlyInDe = deKeys.filter((k) => !enKeys.includes(k));

    if (onlyInEn.length > 0) {
      throw new Error(
        `Keys in en.json missing from de.json:\n  ${onlyInEn.join("\n  ")}`
      );
    }
    if (onlyInDe.length > 0) {
      throw new Error(
        `Keys in de.json missing from en.json:\n  ${onlyInDe.join("\n  ")}`
      );
    }
  });

  it("no translation value is empty string", () => {
    const enEntries = collectEntries(en);
    const deEntries = collectEntries(de);

    const emptyEn = enEntries.filter(
      (e) => typeof e.value === "string" && e.value.trim() === ""
    );
    const emptyDe = deEntries.filter(
      (e) => typeof e.value === "string" && e.value.trim() === ""
    );

    if (emptyEn.length > 0) {
      throw new Error(
        `Empty values in en.json:\n  ${emptyEn.map((e) => e.key).join("\n  ")}`
      );
    }
    if (emptyDe.length > 0) {
      throw new Error(
        `Empty values in de.json:\n  ${emptyDe.map((e) => e.key).join("\n  ")}`
      );
    }
  });

  it("all translation values are strings", () => {
    const enEntries = collectEntries(en);
    const deEntries = collectEntries(de);

    const nonStringEn = enEntries.filter(
      (e) => typeof e.value !== "string"
    );
    const nonStringDe = deEntries.filter(
      (e) => typeof e.value !== "string"
    );

    if (nonStringEn.length > 0) {
      throw new Error(
        `Non-string values in en.json:\n  ${nonStringEn.map((e) => `${e.key}: ${typeof e.value}`).join("\n  ")}`
      );
    }
    if (nonStringDe.length > 0) {
      throw new Error(
        `Non-string values in de.json:\n  ${nonStringDe.map((e) => `${e.key}: ${typeof e.value}`).join("\n  ")}`
      );
    }
  });

  it("German translations are actually different from English (not just copied)", () => {
    const enEntries = collectEntries(en);
    const deEntries = collectEntries(de);
    const deMap = new Map(deEntries.map((e) => [e.key, e.value]));

    let identical = 0;
    let total = 0;
    const identicalKeys: string[] = [];

    for (const entry of enEntries) {
      if (typeof entry.value !== "string") continue;
      total++;
      const deValue = deMap.get(entry.key);
      if (entry.value === deValue) {
        identical++;
        identicalKeys.push(entry.key);
      }
    }

    // Some keys are legitimately identical (names like "OpenPairing", abbreviations, etc.)
    // But the majority should differ
    const identicalRatio = identical / total;
    expect(identicalRatio).toBeLessThan(0.25);
  });

  it("interpolation placeholders in en.json match de.json", () => {
    const enEntries = collectEntries(en);
    const deEntries = collectEntries(de);
    const deMap = new Map(deEntries.map((e) => [e.key, e.value]));

    const mismatches: string[] = [];

    for (const entry of enEntries) {
      if (typeof entry.value !== "string") continue;
      const deValue = deMap.get(entry.key);
      if (typeof deValue !== "string") continue;

      const enPlaceholders = extractPlaceholders(entry.value);
      const dePlaceholders = extractPlaceholders(deValue);

      if (JSON.stringify(enPlaceholders) !== JSON.stringify(dePlaceholders)) {
        mismatches.push(
          `${entry.key}: EN has {${enPlaceholders.join(", ")}}, DE has {${dePlaceholders.join(", ")}}`
        );
      }
    }

    if (mismatches.length > 0) {
      throw new Error(
        `Interpolation placeholder mismatches:\n  ${mismatches.join("\n  ")}`
      );
    }
  });
});

describe("translation content quality", () => {
  it("German translations don't contain English-only words like 'the', 'is', 'for'", () => {
    const deEntries = collectEntries(de);
    // These patterns indicate untranslated English text
    // Only check longer values (short ones might legitimately contain these words)
    const suspiciousEntries: string[] = [];

    for (const entry of deEntries) {
      if (typeof entry.value !== "string") continue;
      if (entry.value.length < 15) continue;
      // Skip keys that are expected to contain English (product names, technical terms)
      if (entry.key.includes("manifest")) continue;
      if (entry.key.includes("poweredBy")) continue;

      // Check for common English function words that wouldn't appear in German
      if (/\bthe\b/i.test(entry.value) && !/\btheme\b/i.test(entry.value)) {
        suspiciousEntries.push(`${entry.key}: "${entry.value}"`);
      }
    }

    if (suspiciousEntries.length > 0) {
      throw new Error(
        `Potentially untranslated German values (contain 'the'):\n  ${suspiciousEntries.join("\n  ")}`
      );
    }
  });

  it("timeControlTypeHelp reflects FIDE thresholds without overlap at the 10/60 min boundaries", () => {
    // FIDE Appendix B: a Blitz game is one where each player has 10 minutes or less.
    // FIDE Appendix A: a Rapid game is one where each player has more than 10 minutes
    // but less than 60 minutes. Standard is therefore ≥ 60 min.
    //
    // A range string like "10–60" overlaps both Blitz (at 10) and Standard (at 60),
    // so the Rapid range must be expressed with strict inequalities.
    const deHelp = de.tournament.timeControlTypeHelp;
    const enHelp = en.tournament.timeControlTypeHelp;

    expect(deHelp).not.toMatch(/10\s*[-–—]\s*60/);
    expect(enHelp).not.toMatch(/10\s*[-–—]\s*60/);

    // The Blitz upper bound and Standard lower bound must remain stated correctly.
    expect(deHelp).toMatch(/Blitz[^.]*≤\s*10/);
    expect(enHelp).toMatch(/Blitz[^.]*≤\s*10/);
    expect(deHelp).toMatch(/Standard\s*≥\s*60/);
    expect(enHelp).toMatch(/Standard\s*≥\s*60/);
  });

  it("English translations don't contain German-only characters (ä,ö,ü,ß) accidentally", () => {
    const enEntries = collectEntries(en);
    const germanChars = /[äöüßÄÖÜ]/;

    const suspicious = enEntries.filter(
      (e) =>
        typeof e.value === "string" &&
        germanChars.test(e.value) &&
        // Legal pages reference official German addresses (Göppingen, Königstraße,
        // Otto-Ostrowski-Straße) which retain their German spelling in any language.
        !e.key.startsWith("legal.")
    );

    if (suspicious.length > 0) {
      throw new Error(
        `English values contain German characters:\n  ${suspicious.map((e) => `${e.key}: "${e.value}"`).join("\n  ")}`
      );
    }
  });
});

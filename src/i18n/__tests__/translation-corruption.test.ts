import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { locales } from "../config";
import { allHelpContent } from "@/app/help/resolve-content";
import {
  flattenBundle,
  flattenHelpContent,
  findRepeatedPhrases,
  isLengthBlowUp,
  hasJunkMarker,
  hasJunkMarkerStrict,
  hasDanglingAmpersand,
  findInvariantViolations,
  LENGTH_EXCESS_LIMIT,
  LENGTH_RATIO_LIMIT,
  type Entry,
} from "./helpers/translation-corruption";

/**
 * Scans every value of all 31 bundles for machine-translation corruption
 * (see helpers/translation-corruption.ts for the rules). The parity tests
 * in translations.test.ts only compare keys and placeholders, so a Turkish
 * "Help" link reading "Yardım" 51 times (about 2000 px wide, overflowing
 * the header) passed them all.
 */

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

function loadEntries(locale: string): Entry[] {
  return flattenBundle(
    JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8")),
  );
}

/**
 * Legitimate back-to-back repetitions, keyed `locale:key`. Each one was
 * checked by hand against the en/de source. Only add an entry when the
 * language genuinely repeats the word (grammar or reduplication) — never
 * to silence real stutter.
 */
const REPEAT_ALLOWLIST: Record<string, string> = {
  // German relative pronoun followed by article: "Angaben, die die FIDE … braucht".
  "de:tournament.trfMissingDataBody": "German grammar: relative 'die' + article 'die'",
  // "…, die die Schwelle … erreicht haben" — same construction.
  "de:playerProfile.milestoneChip.hint": "German grammar: relative 'die' + article 'die'",
  // "können Sie sie … abbrechen" — formal 'Sie' (you) + object 'sie' (it).
  "de:legal.datenschutz.s15Content": "German grammar: subject 'Sie' + object 'sie'",
  // "schließen Sie sie ab" — formal 'Sie' + object 'sie'.
  "de:stagesApi.stageTransitionPending": "German grammar: subject 'Sie' + object 'sie'",
  // "Stel … in in de toernooiinstellingen" — separable verb particle 'in' + preposition 'in'.
  "nl:pairing.preflightBlanketDefaultNotConfigured": "Dutch grammar: verb particle 'in' + preposition 'in'",
  // "Seorang pemain baru baru saja mendaftar" — 'baru' (new) + 'baru saja' (just).
  "id:notifications.newPlayerGreeting": "Indonesian: adjective 'baru' (new) followed by adverb 'baru saja' (just)",
  // "Hamı hamı ilə" — "everyone with everyone", the idiom for all-play-all.
  "az:wizard.typeDesc.ROUND_ROBIN": "Azerbaijani idiom 'hamı hamı ilə' = everyone against everyone",
  "az:wizard.typeDesc.RR_TEAM": "Azerbaijani idiom 'hamı hamı ilə' = everyone against everyone",
  // "luôn luôn" is the standard reduplicated form of "always".
  "vi:selfService.resultEntryHelp": "Vietnamese reduplication 'luôn luôn' = always",
  "vi:legal.impressum.linksContent": "Vietnamese reduplication 'luôn luôn' = always",
  // "song song" is one word: parallel / side by side.
  "vi:playerCompare.explainer": "Vietnamese word 'song song' = side by side",
  // "masa masa" = board by board (distributive reduplication).
  "tr:tournamentNav.help.pairings": "Turkish distributive reduplication 'masa masa' = board by board",
  // "birer birer" = one by one.
  "tr:arbiterHelp.overview.addPlayersManually": "Turkish distributive reduplication 'birer birer' = one by one",
};

const en = new Map(loadEntries("en").map((e) => [e.key, e.value]));
const bundles = new Map(locales.map((l) => [l, loadEntries(l)]));

function fmt(locale: string, key: string, value: string, note: string) {
  const shown = value.length > 120 ? `${value.slice(0, 120)}…` : value;
  return `${locale}:${key} [${note}] ${JSON.stringify(shown)}`;
}

describe("translation corruption: repeated words (rule a)", () => {
  for (const locale of locales) {
    it(`${locale}.json has no stuttered words or phrases`, () => {
      const hits: string[] = [];
      for (const { key, value } of bundles.get(locale)!) {
        if (`${locale}:${key}` in REPEAT_ALLOWLIST) continue;
        const repeats = findRepeatedPhrases(value);
        if (repeats.length > 0) {
          hits.push(fmt(locale, key, value, `repeats: ${repeats.join(" / ")}`));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }

  it("every allowlist entry still exists and still repeats (no stale entries)", () => {
    const stale: string[] = [];
    for (const id of Object.keys(REPEAT_ALLOWLIST)) {
      const [locale, ...rest] = id.split(":");
      const key = rest.join(":");
      const entry = bundles
        .get(locale as (typeof locales)[number])
        ?.find((e) => e.key === key);
      if (!entry || findRepeatedPhrases(entry.value).length === 0) {
        stale.push(id);
      }
    }
    expect(stale, stale.join("\n")).toEqual([]);
  });
});

describe(`translation corruption: length blow-up (rule b: > ${LENGTH_RATIO_LIMIT}x and > ${LENGTH_EXCESS_LIMIT} chars longer than en)`, () => {
  for (const locale of locales.filter((l) => l !== "en")) {
    it(`${locale}.json has no value wildly longer than its English source`, () => {
      const hits: string[] = [];
      for (const { key, value } of bundles.get(locale)!) {
        const source = en.get(key);
        if (source === undefined) continue;
        if (isLengthBlowUp(value, source)) {
          hits.push(
            fmt(locale, key, value, `${[...source].length} -> ${[...value].length} chars`),
          );
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("translation corruption: machine-translation artefacts (rule d)", () => {
  for (const locale of locales) {
    it(`${locale}.json has no placeholder residue (short forms included) or leaked translator notes`, () => {
      const hits: string[] = [];
      for (const { key, value } of bundles.get(locale)!) {
        // The strict rule, as for the help content: also a lone "&Q" and "Q0Q".
        if (hasJunkMarkerStrict(value, en.get(key) ?? "")) {
          hits.push(fmt(locale, key, value, "artefact"));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("translation corruption: one side of an \"X & Y\" lost (rule d)", () => {
  for (const locale of locales) {
    it(`${locale}.json has no value that begins or ends with a stray "&"`, () => {
      const hits: string[] = [];
      for (const { key, value } of bundles.get(locale)!) {
        if (hasDanglingAmpersand(value, en.get(key) ?? "")) {
          hits.push(fmt(locale, key, value, "dangling &"));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("translation corruption: invariant data (rule e)", () => {
  for (const locale of locales.filter((l) => l !== "en")) {
    it(`${locale}.json keeps e-mail addresses, phone numbers, statutes and the imprint address intact`, () => {
      const hits: string[] = [];
      for (const { key, value } of bundles.get(locale)!) {
        const problems = findInvariantViolations(key, value, en.get(key) ?? "");
        if (problems.length > 0) {
          hits.push(fmt(locale, key, value, problems.join("; ")));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("translation corruption detectors", () => {
  it("flags mangled contact data, statutes and imprint address", () => {
    const k = "legal.impressum.contactEmail";
    expect(findInvariantViolations(k, "info @ example.org", "info@example.org")).toHaveLength(1);
    expect(findInvariantViolations(k, "info@example.org", "info@example.org")).toEqual([]);
    const p = "magicLink.emailPlaceholder";
    expect(findInvariantViolations(p, "ihre@email.de", "your@email.com")).toEqual([]);
    expect(findInvariantViolations(p, "din @ email.com", "your@email.com")).toHaveLength(1);
    expect(
      findInvariantViolations("x", "+ 49 176 2423 5453", "+49 176 2423 5453"),
    ).toHaveLength(1);
    expect(
      findInvariantViolations("x", "Informasi sesuai dengan lima TMG", "Information pursuant to § 5 TMG"),
    ).toEqual(["section number 5 missing"]);
    expect(
      findInvariantViolations("x", "TMG:n 5 §:n mukaiset tiedot", "Information pursuant to § 5 TMG"),
    ).toEqual([]);
    expect(
      findInvariantViolations("x", "voir FIDE C.04.2", "matches FIDE C.04.2 §2.1"),
    ).toEqual([]); // section numbers only count next to a cited statute
    expect(
      findInvariantViolations("legal.impressum.providerStreet", "Kateqoriya 9", "Planckweg 9"),
    ).toHaveLength(1);
  });

  it("flags single-word and phrase stutter, ignores punctuation-separated and ICU syntax", () => {
    expect(findRepeatedPhrases("Yardım Yardım Yardım")).toEqual(["Yardım"]);
    expect(findRepeatedPhrases("Web Sitesi Web Sitesi")).toContain("Web Sitesi");
    expect(findRepeatedPhrases("Hayır hayır")).toEqual(["Hayır"]);
    expect(findRepeatedPhrases("Насколько хорошо — хорошо")).toEqual([]);
    expect(findRepeatedPhrases("{count} {count} players")).toEqual([]);
    expect(
      findRepeatedPhrases("{n, plural, one {# Runde} other {# Runden}}"),
    ).toEqual([]);
    expect(findRepeatedPhrases("Kun http og https URL'er er tilladt.")).toEqual([]);
    expect(findRepeatedPhrases("Cancel·la la subscripció")).toEqual([]);
    expect(findRepeatedPhrases("a a b")).toEqual([]); // single letters ignored
  });

  it("flags length blow-ups only past both thresholds", () => {
    expect(isLengthBlowUp("Yardım ".repeat(51), "Help")).toBe(true);
    expect(isLengthBlowUp("Առավելագույն վարկանիշ", "Peak")).toBe(false);
  });

  it("flags MT residue but not when the source has the same text", () => {
    expect(hasJunkMarker("{name}Q е изтеглен", "{name} has been withdrawn")).toBe(true);
    expect(hasJunkMarker("Tallenna QQ0Q Sulje", "Save & Close")).toBe(true);
    expect(hasJunkMarker("@ info: tooltip", "Bulk update failed")).toBe(true);
    expect(hasJunkMarker("Buchholzfrance. kgm", "Buchholz")).toBe(true);
    expect(hasJunkMarker("Speichern & schließen", "Save & Close")).toBe(false);
    expect(hasDanglingAmpersand("Rezultati parova &", "Pairings & Results")).toBe(true);
    expect(hasDanglingAmpersand("& sluiten opslaan", "Save & Close")).toBe(true);
    expect(hasDanglingAmpersand("Paarungen & Ergebnisse", "Pairings & Results")).toBe(false);
    expect(hasDanglingAmpersand("Q&A", "Q&A")).toBe(false);
  });
});

// ─── Help page content (src/app/help/content*.ts) ──────────────────────
//
// The /help page does not read the message bundles: every locale has its
// own content object (de/en hand-authored in content.ts, the rest in
// content.<locale>.ts). The same bulk MT run produced them, so they carry
// the same corruption ("Oyunçular üçün &QQQQ…" made /help in Azerbaijani
// scroll ~2,950 px sideways). Same rules, English source at the same path.

const helpEntries = new Map(
  locales.map((l) => [l, flattenHelpContent(allHelpContent[l])]),
);
const helpEn = new Map(helpEntries.get("en")!.map((e) => [e.key, e.value]));

/**
 * Legitimate back-to-back repetitions in help content, keyed
 * `locale:path`. Same policy as REPEAT_ALLOWLIST.
 */
const HELP_REPEAT_ALLOWLIST: Record<string, string> = {
  // "Si vous vous inscrivez" — subject 'vous' + reflexive 'vous' of 's'inscrire'.
  "fr:playerSection.4.items.3.content": "French grammar: subject 'vous' + reflexive 'vous'",
  // "Als je je registreert" — subject 'je' + reflexive 'je' of 'zich registreren'.
  "nl:playerSection.4.items.3.content": "Dutch grammar: subject 'je' + reflexive 'je'",
  // "ayrı ayrı" = separately (adverbial reduplication).
  "tr:arbiterSection.26.items.6.content": "Turkish reduplication 'ayrı ayrı' = separately",
  // "adım adım" = step by step.
  "tr:arbiterSection.28.items.2.content": "Turkish reduplication 'adım adım' = step by step",
};

describe("help content corruption: repeated words (rule a)", () => {
  for (const locale of locales) {
    it(`help content (${locale}) has no stuttered words or phrases`, () => {
      const hits: string[] = [];
      for (const { key, value } of helpEntries.get(locale)!) {
        if (`${locale}:${key}` in HELP_REPEAT_ALLOWLIST) continue;
        const repeats = findRepeatedPhrases(value);
        if (repeats.length > 0) {
          hits.push(fmt(locale, key, value, `repeats: ${repeats.join(" / ")}`));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }

  it("every help allowlist entry still exists and still repeats (no stale entries)", () => {
    const stale: string[] = [];
    for (const id of Object.keys(HELP_REPEAT_ALLOWLIST)) {
      const [locale, ...rest] = id.split(":");
      const key = rest.join(":");
      const entry = helpEntries
        .get(locale as (typeof locales)[number])
        ?.find((e) => e.key === key);
      if (!entry || findRepeatedPhrases(entry.value).length === 0) {
        stale.push(id);
      }
    }
    expect(stale, stale.join("\n")).toEqual([]);
  });
});

describe(`help content corruption: length blow-up (rule b: > ${LENGTH_RATIO_LIMIT}x and > ${LENGTH_EXCESS_LIMIT} chars longer than en)`, () => {
  for (const locale of locales.filter((l) => l !== "en")) {
    it(`help content (${locale}) has no value wildly longer than its English source`, () => {
      const hits: string[] = [];
      for (const { key, value } of helpEntries.get(locale)!) {
        const source = helpEn.get(key);
        if (source === undefined) continue;
        if (isLengthBlowUp(value, source)) {
          hits.push(
            fmt(locale, key, value, `${[...source].length} -> ${[...value].length} chars`),
          );
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("help content corruption: machine-translation artefacts (rule d)", () => {
  for (const locale of locales) {
    it(`help content (${locale}) has no placeholder residue or leaked translator notes`, () => {
      const hits: string[] = [];
      for (const { key, value } of helpEntries.get(locale)!) {
        if (hasJunkMarkerStrict(value, helpEn.get(key) ?? "")) {
          hits.push(fmt(locale, key, value, "artefact"));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("help content corruption: invariant data (rule e)", () => {
  for (const locale of locales.filter((l) => l !== "en")) {
    it(`help content (${locale}) keeps e-mail addresses, phone numbers and statutes intact`, () => {
      const hits: string[] = [];
      for (const { key, value } of helpEntries.get(locale)!) {
        const problems = findInvariantViolations(key, value, helpEn.get(key) ?? "");
        if (problems.length > 0) {
          hits.push(fmt(locale, key, value, problems.join("; ")));
        }
      }
      expect(hits, hits.join("\n")).toEqual([]);
    });
  }
});

describe("help content: short residue detector", () => {
  it("flags a lone &Q and a Q<digit>Q glued to a word, not ordinary text", () => {
    expect(hasJunkMarkerStrict("Ebeveynler &Q Trençiler", "Parents & Coaches")).toBe(true);
    expect(hasJunkMarkerStrict("Pairings &Q", "Pairings & Results")).toBe(true);
    expect(hasJunkMarkerStrict("&Q 再オープン", "Complete & Reopen")).toBe(true);
    expect(hasJunkMarkerStrict("SQ0Q Bracket Generation", "Seeding & Bracket Generation")).toBe(true);
    // The Cyrillic transliteration of the same "&" residue (sr: "Сачувај КК0КК Затвори").
    expect(hasJunkMarkerStrict("Сачувај КК0КК Затвори", "Save & Close")).toBe(true);
    expect(hasJunkMarkerStrict("Q&A und FAQ", "Q&A and FAQ")).toBe(false);
    expect(hasJunkMarkerStrict("Qualität & Quoten", "Quality & odds")).toBe(false);
  });
});

describe("help content flattening", () => {
  it("indexes array elements and skips untranslated fields", () => {
    expect(
      flattenHelpContent({
        pageTitle: "Help",
        playerSection: [
          {
            id: "a",
            icon: "🌐",
            title: "T",
            items: [{ title: "I", content: "C", code: "x", href: { label: "L", url: "/u" }, badges: ["B"] }],
          },
        ],
      }),
    ).toEqual([
      { key: "pageTitle", value: "Help" },
      { key: "playerSection.0.title", value: "T" },
      { key: "playerSection.0.items.0.title", value: "I" },
      { key: "playerSection.0.items.0.content", value: "C" },
      { key: "playerSection.0.items.0.href.label", value: "L" },
      { key: "playerSection.0.items.0.badges.0", value: "B" },
    ]);
  });

  it("covers the help content of every supported locale", () => {
    for (const locale of locales) {
      expect(helpEntries.get(locale)!.length, locale).toBeGreaterThan(100);
    }
  });
});

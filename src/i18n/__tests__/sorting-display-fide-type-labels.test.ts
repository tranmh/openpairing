import { describe, it, expect } from "vitest";
import { createTranslator } from "use-intl/core";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";

// Arbiter complaint: when the tournament is set to FIDE Rapid or FIDE Blitz,
// the sortingDisplay dropdown options still read as generic "International
// Rating"/"Internationale Wertung", so arbiters can't tell that the int.
// column actually holds the matching flavour. The fix is to thread the
// tournament's `fideRatingType` into the labels via an ICU `select` so the
// option text spells out Standard / Rapid / Blitz.

const FLAVOURED_KEYS = [
  "INTERNATIONAL_RATING",
  "INT_THEN_NAT_RATING",
  "NAT_THEN_INT_RATING",
  "RATING_MAX",
  "INTERNATIONAL_RATING_ONLY",
] as const;

const FIDE_TYPES = {
  FIDE_STANDARD: { de: "Standard", en: "Standard" },
  FIDE_RAPID: { de: "Rapid", en: "Rapid" },
  FIDE_BLITZ: { de: "Blitz", en: "Blitz" },
} as const;

function translatorFor(locale: "de" | "en") {
  const messages = locale === "de" ? de : en;
  return createTranslator({
    locale,
    namespace: "sortingDisplay",
    messages,
  });
}

describe("sortingDisplay labels reflect tournament.fideRatingType", () => {
  for (const locale of ["de", "en"] as const) {
    describe(`${locale}.json`, () => {
      const t = translatorFor(locale);

      for (const key of FLAVOURED_KEYS) {
        for (const [fideType, marker] of Object.entries(FIDE_TYPES)) {
          it(`${key} with fideType=${fideType} mentions "${marker[locale]}"`, () => {
            const label = t(key, { fideType });
            expect(label).toContain(marker[locale]);
          });
        }
      }

      it("NATIONAL_RATING and NATIONAL_RATING_ONLY do NOT carry FIDE flavour", () => {
        // National rating is by definition the DSB/national list, not FIDE.
        // We render these without any FIDE marker.
        for (const key of ["NATIONAL_RATING", "NATIONAL_RATING_ONLY"] as const) {
          const standard = t(key, { fideType: "FIDE_STANDARD" });
          const blitz = t(key, { fideType: "FIDE_BLITZ" });
          // Same string regardless of fideType.
          expect(standard).toBe(blitz);
          // And does NOT spell out a FIDE flavour.
          expect(standard).not.toMatch(/Blitz|Rapid/);
        }
      });

      it("Rapid/Blitz labels spell out the Standard-Elo fallback step", () => {
        // Arbiter complaint #2: a Rapid tournament label reading
        // "Int. Rapid-Elo dann Nat. Wertung" implies the DWZ is next when
        // the Rapid Elo is missing — but FIDE practice (and
        // src/lib/rating-lists/fide-fallback.ts) falls back to the
        // STANDARD Elo first. Every flavoured label must mention it.
        for (const key of FLAVOURED_KEYS) {
          for (const fideType of ["FIDE_RAPID", "FIDE_BLITZ"] as const) {
            expect(
              t(key, { fideType }),
              `${key} (${fideType}, ${locale}) omits the Standard-Elo fallback`,
            ).toContain("Standard");
          }
        }
      });

      it("each flavour produces a distinct label per key", () => {
        for (const key of FLAVOURED_KEYS) {
          const labels = new Set(
            Object.keys(FIDE_TYPES).map((fideType) => t(key, { fideType })),
          );
          expect(
            labels.size,
            `${key} renders identically across Standard/Rapid/Blitz — fideType placeholder missing?`,
          ).toBe(3);
        }
      });
    });
  }

  it("sortingDisplayHelp tooltip mentions the FIDE rating type", () => {
    // The help text under the dropdown needs to call out that "international"
    // tracks the tournament's FIDE list type, so arbiters know the column
    // already matches Blitz when they've chosen Blitz.
    expect(de.tournament.sortingDisplayHelp).toMatch(/FIDE.*(Standard|Rapid|Blitz|Listenart)/i);
    expect(en.tournament.sortingDisplayHelp).toMatch(/FIDE.*(Standard|Rapid|Blitz|list type)/i);
  });

  it("sortingDisplayHelp explains the Rapid/Blitz → Standard-Elo fallback", () => {
    expect(de.tournament.sortingDisplayHelp).toMatch(/Standard-Elo/);
    expect(en.tournament.sortingDisplayHelp).toMatch(/Standard Elo/);
  });

  it("every locale spells the Standard-Elo fallback in the Rapid/Blitz branches", async () => {
    // All 31 bundles, not just de/en: each flavoured label's FIDE_RAPID and
    // FIDE_BLITZ branch must carry the locale's own Standard term (taken
    // from the same message's `other` branch), so no locale implies
    // "flavour Elo, else national rating".
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(__dirname, "../../../messages");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const bundle = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
      for (const key of FLAVOURED_KEYS) {
        const msg: string = bundle.sortingDisplay[key];
        const other = msg.match(/other\s*\{([^{}]*)\}/)?.[1].trim();
        expect(other, `${file} ${key}: no other branch`).toBeTruthy();
        for (const flavour of ["FIDE_RAPID", "FIDE_BLITZ"] as const) {
          const branch = msg.match(new RegExp(`${flavour}\\s*\\{([^{}]*)\\}`))?.[1] ?? "";
          expect(
            branch,
            `${file} ${key} ${flavour} branch omits the Standard fallback ("${other}")`,
          ).toContain(other!);
        }
      }
    }
  });

  it("rapidBlitzRatingChainHint exists in every locale without the {option} placeholder", async () => {
    // The hint is shown for every Rapid/Blitz tournament (settings form,
    // wizard, public players header) and must state the fallback chain
    // WITHOUT the "recommended sorting" tail of rapidBlitzSortingHint.
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.join(__dirname, "../../../messages");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const bundle = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
      const hint = bundle.tournament?.rapidBlitzRatingChainHint;
      expect(hint, `${file} missing tournament.rapidBlitzRatingChainHint`).toBeTruthy();
      expect(hint, `${file} hint still carries the {option} placeholder`).not.toContain("{option}");
    }
    expect(de.tournament.rapidBlitzRatingChainHint).toMatch(/Standard-Elo/);
    expect(en.tournament.rapidBlitzRatingChainHint).toMatch(/Standard Elo/);
  });
});

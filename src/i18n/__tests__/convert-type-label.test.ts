import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { locales } from "../config";
import { flattenBundle } from "./helpers/translation-corruption";

/**
 * `tournament.convertType` labels the button that changes a tournament's
 * format; two texts send the arbiter to that button by quoting the label
 * verbatim. Several labels were machine translations of the wrong sense
 * (pl "Przelicz" = recalculate, az "Kompaniya növü" = company type, ar
 * "المنبعثة" = emitted) or half English (tr "Convert Turnuva Türü")
 * (Altbach day, F-B4).
 */

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

function load(locale: string): Map<string, string> {
  return new Map(
    flattenBundle(
      JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8")),
    ).map((e) => [e.key, e.value]),
  );
}

const QUOTING_KEYS = ["tournament.typeChangeViaConvertHint", "tournamentApi.typeChangeUseConvert"];

/** The corrected labels ("Convert tournament type"). */
const LABELS: Record<string, string> = {
  ar: "تحويل نوع البطولة",
  az: "Turnir növünü çevir",
  ca: "Converteix el tipus de torneig",
  cs: "Převést typ turnaje",
  da: "Konverter turneringstype",
  el: "Μετατροπή τύπου τουρνουά",
  ja: "大会形式を変換",
  pl: "Zmień typ turnieju",
  pt: "Converter tipo de torneio",
  sv: "Konvertera turneringstyp",
  tr: "Turnuva türünü dönüştür",
  uk: "Змінити тип турніру",
  vi: "Chuyển đổi thể thức giải đấu",
};

describe("tournament.convertType", () => {
  for (const [locale, label] of Object.entries(LABELS)) {
    it(`${locale}: the label means "convert tournament type"`, () => {
      expect(load(locale).get("tournament.convertType")).toBe(label);
    });
  }

  for (const locale of locales) {
    it(`${locale}: the texts that point at the button quote its label verbatim`, () => {
      const bundle = load(locale);
      const label = bundle.get("tournament.convertType")!;
      for (const key of QUOTING_KEYS) {
        expect(bundle.get(key), `${locale}:${key}`).toContain(label);
      }
    });
  }
});

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createTranslator } from "use-intl/core";
import { BADGE_CATALOG, SHIPPED_BADGE_TYPES } from "../catalog";
import { badgeMessageValues } from "../display";

/**
 * The shipped badges' descriptions in all 31 bundles take their number from
 * the catalogue (`{count}`, the badge's threshold) instead of a literal, so
 * the copy cannot drift from the detector; they format with an ICU plural
 * where the number would change the noun (Arabic: 10 → "بطولات").
 */
const dir = path.join(process.cwd(), "messages");
const bundles = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(path.join(dir, f), "utf8"))] as const);

describe("badge descriptions", () => {
  it("badgeMessageValues: the catalogue's threshold as count", () => {
    for (const type of SHIPPED_BADGE_TYPES) {
      expect(badgeMessageValues(type)).toEqual({ count: BADGE_CATALOG[type].threshold });
    }
  });

  for (const [locale, messages] of bundles) {
    it(`${locale}: every shipped description takes {count} and formats with the catalogue's number`, () => {
      const t = createTranslator({ locale, namespace: "badges", messages });
      for (const type of SHIPPED_BADGE_TYPES) {
        const raw = messages.badges[type].description as string;
        expect(raw, `${locale} ${type}`).toContain("{count");
        const text = t(`${type}.description` as never, badgeMessageValues(type) as never);
        expect(text, `${locale} ${type}`).not.toContain("{");
        expect(text.replace(/[  \s.,]/g, ""), `${locale} ${type}`).toMatch(
          new RegExp(String(BADGE_CATALOG[type].threshold)),
        );
      }
    });
  }

  it("Arabic: ten tournaments use the plural of few (بطولات)", () => {
    const ar = bundles.find(([l]) => l === "ar")![1];
    const t = createTranslator({ locale: "ar", namespace: "badges", messages: ar });
    expect(t("IRON_PLAYER_10.description" as never, { count: 10 } as never)).toContain("بطولات");
  });
});

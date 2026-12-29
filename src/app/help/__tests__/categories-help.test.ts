/**
 * Follow-up F-B2: the help's categories and tools items in every locale.
 *
 * - Every category type of `CATEGORY_TYPES` (AGE, AGE_MIN, RATING, GRADE) has
 *   an item in the "Categories & Prizes" section; GRADE had none.
 * - The "Prize Configuration" item once said prizes could be assigned to
 *   categories when they could not; since D6.3 they can (category prizes).
 * - The type conversion works after rounds were played too; the "Convert
 *   Tournament Format" item said it did not.
 * - The developer "Category Filters" item names all four filter types.
 */
import { describe, expect, it } from "vitest";
import { contentEn, type HelpContent, type HelpSection } from "../content";
import { allHelpContent } from "../resolve-content";
import { CATEGORY_TYPES } from "@/lib/category/predicate";

function sectionWithBadge(content: HelpContent, badge: string): HelpSection {
  const section = content.arbiterSection.find((s) => s.items.some((item) => item.badges?.includes(badge)));
  if (!section) throw new Error(`no arbiter section with the badge ${badge}`);
  return section;
}

const enIndex = (title: string) => {
  for (const [s, section] of contentEn.arbiterSection.entries()) {
    const i = section.items.findIndex((item) => item.title === title);
    if (i >= 0) return [s, i] as const;
  }
  throw new Error(title);
};

describe.each(Object.entries(allHelpContent))("%s", (_locale, content) => {
  it("has one categories item per category type, GRADE included", () => {
    const section = sectionWithBadge(content, "AGE");
    const badges = section.items.flatMap((item) => item.badges ?? []);
    expect(badges).toEqual([...CATEGORY_TYPES]);
  });

  it("the developer category filters item names every filter type", () => {
    const item = content.developerSection.flatMap((s) => s.items).find((i) => i.content.includes("src/lib/category/"));
    expect(item, "category filters item").toBeDefined();
    for (const type of CATEGORY_TYPES) expect(item!.content).toContain(type);
  });

  it("the GRADE item, the prize item and the conversion item differ from the old texts", () => {
    const [s, i] = enIndex("Prize Configuration");
    const prize = content.arbiterSection[s].items[i];
    // The old claim, in the words of the hand-authored bundles.
    expect(prize.content).not.toMatch(/assign them to categories|ordne sie Kategorien/);
    const [cs, ci] = enIndex("Convert Tournament Format");
    const convert = content.arbiterSection[cs].items[ci];
    expect(convert.content).not.toMatch(/Only possible if no rounds|Nur möglich, wenn noch keine Runden/);
    // A truncated conversion text is far shorter than the prize item; since
    // D6.3 the prize item is long (category prizes, double prizes, rounding),
    // so a full conversion text is about half of it, not more.
    expect(convert.content.length).toBeGreaterThan(prize.content.length / 3);
  });
});

describe("hand-authored bundles (en, de)", () => {
  it("en: category prizes and the double-prize rule are described (D6.3); conversion after rounds is described", () => {
    const [s, i] = enIndex("Prize Configuration");
    expect(contentEn.arbiterSection[s].items[i].content).toContain("Category prizes");
    expect(contentEn.arbiterSection[s].items[i].content).toContain("No double prizes");
    const [cs, ci] = enIndex("Convert Tournament Format");
    expect(contentEn.arbiterSection[cs].items[ci].content).toContain("After rounds were played");
  });

  it("tr: the tools titles are Turkish (no 'Convert Turnuva Format', no 'Turnuva Turnuvası')", () => {
    const titles = allHelpContent.tr.arbiterSection.flatMap((section) => section.items.map((item) => item.title));
    for (const title of titles) {
      expect(title).not.toMatch(/^Convert |Turnuva Turnuvası/);
    }
  });
});

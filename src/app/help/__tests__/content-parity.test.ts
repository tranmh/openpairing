import { describe, it, expect } from "vitest";
import {
  contentDe,
  contentEn,
  type HelpContent,
  type HelpSection,
} from "../content";
import { allHelpContent } from "../resolve-content";
import { locales } from "@/i18n/config";

const LOCALES: Record<string, HelpContent> = allHelpContent;

const SECTION_GROUPS = [
  "playerSection",
  "arbiterSection",
  "adminSection",
  "developerSection",
] as const;

// Language-independent skeleton: section/item counts and icons (emoji) must be
// identical across ALL four locales so the page renders structurally the same
// regardless of language. German authors its own ids/badges, so those are NOT
// compared cross-locale here.
function countsShape(content: HelpContent) {
  return SECTION_GROUPS.map((group) =>
    (content[group] as HelpSection[]).map((section) => ({
      icon: section.icon,
      itemCount: section.items.length,
    })),
  );
}

// Stricter shape (ids + badges) — fr/ro were translated FROM contentEn with the
// instruction to keep ids/icons/badges byte-identical, so they must match it.
function idBadgeShape(content: HelpContent) {
  return SECTION_GROUPS.map((group) =>
    (content[group] as HelpSection[]).map((section) => ({
      id: section.id,
      icon: section.icon,
      items: section.items.map((item) => ({ badges: item.badges ?? null })),
    })),
  );
}

// Copyable snippets and in-app link targets are code, never translated: they
// must be byte-identical in EVERY locale, German included.
function codeShape(content: HelpContent) {
  return SECTION_GROUPS.map((group) =>
    (content[group] as HelpSection[]).map((section) =>
      section.items.map((item) => ({
        code: item.code ?? null,
        hrefUrl: item.href?.url ?? null,
      })),
    ),
  );
}

const referenceCounts = JSON.stringify(countsShape(contentEn));
const referenceCode = JSON.stringify(codeShape(contentEn));
const referenceIdBadges = JSON.stringify(idBadgeShape(contentEn));

describe("help content parity across locales", () => {
  for (const [locale, content] of Object.entries(LOCALES)) {
    describe(locale, () => {
      it("matches the reference section/item counts and icons", () => {
        expect(JSON.stringify(countsShape(content))).toBe(referenceCounts);
      });

      it("has byte-identical code snippets and link targets", () => {
        expect(JSON.stringify(codeShape(content))).toBe(referenceCode);
      });

      it("has non-empty translated strings", () => {
        expect(content.pageTitle.trim()).not.toBe("");
        expect(content.pageSubtitle.trim()).not.toBe("");
        for (const group of SECTION_GROUPS) {
          for (const section of content[group] as HelpSection[]) {
            expect(section.title.trim()).not.toBe("");
            for (const item of section.items) {
              expect(item.title.trim()).not.toBe("");
              expect(item.content.trim()).not.toBe("");
              if (item.href) expect(item.href.label.trim()).not.toBe("");
            }
          }
        }
      });
    });
  }

  it("every non-source locale is actually translated (not a de/en copy)", () => {
    for (const locale of locales) {
      if (locale === "de" || locale === "en") continue;
      const content = allHelpContent[locale];
      expect(content.pageSubtitle, locale).not.toBe(contentDe.pageSubtitle);
      expect(content.pageSubtitle, locale).not.toBe(contentEn.pageSubtitle);
    }
  });

  it("every non-source locale preserves the English ids, icons, and badges", () => {
    for (const locale of locales) {
      if (locale === "de" || locale === "en") continue;
      expect(JSON.stringify(idBadgeShape(allHelpContent[locale])), locale).toBe(
        referenceIdBadges,
      );
    }
  });
});

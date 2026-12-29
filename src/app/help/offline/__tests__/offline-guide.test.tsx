/**
 * Phase 5 F: the offline user guide. Its exit-code table is the launcher's
 * own (every code, in the guide's language, nothing else), so it cannot
 * drift; the JaVaFo credit is exactly "JaVaFo — rrweb.org/javafo"; German
 * and English have the same sections; other locales get English with a note.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LAUNCHER_EXIT, LAUNCHER_EXIT_CODES } from "@/lib/offline/launcher-exit-codes";
import { OFFLINE_GUIDES, offlineGuideFor } from "../guide-content";
import { OfflineGuideView } from "../offline-guide";

function html(locale: string): string {
  const { guide, lang, translated } = offlineGuideFor(locale);
  return renderToStaticMarkup(<OfflineGuideView guide={guide} lang={lang} translated={translated} />);
}

describe("offline guide", () => {
  for (const lang of ["de", "en"] as const) {
    it(`${lang}: one row per launcher exit code, with its cause and action, in order`, () => {
      const out = html(lang);
      const rows = [...out.matchAll(/data-exit-code="(\d+)"/g)].map((m) => Number(m[1]));
      expect(rows).toEqual(LAUNCHER_EXIT_CODES.map((e) => e.code));
      expect(rows).toEqual(Object.values(LAUNCHER_EXIT).sort((a, b) => a - b));
      for (const e of LAUNCHER_EXIT_CODES) {
        const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
        expect(out).toContain(esc(e[lang].cause));
        expect(out).toContain(esc(e[lang].action));
      }
    });
  }

  it("the JaVaFo credit, exactly", () => {
    expect(html("de")).toContain(">JaVaFo — rrweb.org/javafo</a>");
    expect(html("en")).toContain(">JaVaFo — rrweb.org/javafo</a>");
  });

  it("German and English have the same sections; every exit code the prose names exists", () => {
    expect(OFFLINE_GUIDES.de.sections.length).toBe(OFFLINE_GUIDES.en.sections.length);
    const known = new Set<number>(LAUNCHER_EXIT_CODES.map((e) => e.code));
    for (const g of Object.values(OFFLINE_GUIDES)) {
      for (const p of g.sections.flatMap((s) => s.paragraphs)) {
        for (const m of p.matchAll(/Exit-Code (\d+)|exit code (\d+)/g)) expect(known.has(Number(m[1] ?? m[2]))).toBe(true);
      }
    }
  });

  it("another locale: the English guide with its note; German and English without", () => {
    expect(html("fr")).toContain('data-testid="offline-guide-untranslated"');
    expect(html("fr")).toContain('lang="en"');
    expect(html("de")).not.toContain("offline-guide-untranslated");
    expect(html("en")).not.toContain("offline-guide-untranslated");
  });
});

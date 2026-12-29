/**
 * Phase 6: the team-league user guide — German and English have the same
 * sections (same ids, same paragraph counts); other locales get English
 * with a note; every section is in the table of contents.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LEAGUE_GUIDES, leagueGuideFor } from "../guide-content";
import { LeagueGuideView } from "../league-guide";

const html = (locale: string) => {
  const { guide, lang, translated } = leagueGuideFor(locale);
  return renderToStaticMarkup(<LeagueGuideView guide={guide} lang={lang} translated={translated} />);
};

describe("league guide", () => {
  it("German and English have the same sections and paragraph counts", () => {
    expect(LEAGUE_GUIDES.de.sections.map((s) => [s.id, s.paragraphs.length])).toEqual(
      LEAGUE_GUIDES.en.sections.map((s) => [s.id, s.paragraphs.length]),
    );
  });

  it("every section is linked from the table of contents", () => {
    const out = html("de");
    for (const s of LEAGUE_GUIDES.de.sections) {
      expect(out).toContain(`href="#${s.id}"`);
      expect(out).toContain(`id="${s.id}"`);
    }
  });

  it("de and en are not marked untranslated; another locale shows English with the note", () => {
    expect(html("de")).not.toContain("league-guide-untranslated");
    expect(html("en")).not.toContain("league-guide-untranslated");
    const fr = html("fr");
    expect(fr).toContain('lang="en"');
    expect(fr).toContain(LEAGUE_GUIDES.en.untranslatedNote);
  });
});

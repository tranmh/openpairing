/// <reference types="vitest/globals" />
import {
  contentDe,
  contentEn,
  type HelpContent,
  type HelpSection,
} from "../content";

function allSections(content: HelpContent) {
  return [
    ...content.playerSection,
    ...content.arbiterSection,
    ...content.adminSection,
    ...content.developerSection,
  ];
}

function validateContent(content: HelpContent, lang: string) {
  describe(`${lang} content`, () => {
    it("has page title and subtitle", () => {
      expect(content.pageTitle).toBeTruthy();
      expect(content.pageSubtitle).toBeTruthy();
    });

    it("has TOC title and section titles", () => {
      expect(content.tocTitle).toBeTruthy();
      expect(content.playerSectionTitle).toBeTruthy();
      expect(content.arbiterSectionTitle).toBeTruthy();
      expect(content.adminSectionTitle).toBeTruthy();
      expect(content.developerSectionTitle).toBeTruthy();
    });

    it("has player sections with unique IDs", () => {
      expect(content.playerSection.length).toBeGreaterThanOrEqual(7);
      const ids = content.playerSection.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("has arbiter sections with unique IDs", () => {
      expect(content.arbiterSection.length).toBeGreaterThanOrEqual(14);
      const ids = content.arbiterSection.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("has admin sections with unique IDs", () => {
      expect(content.adminSection.length).toBeGreaterThanOrEqual(4);
      const ids = content.adminSection.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("has developer sections with unique IDs", () => {
      expect(content.developerSection.length).toBeGreaterThanOrEqual(5);
      const ids = content.developerSection.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("all IDs are unique across all four sections combined", () => {
      const ids = allSections(content).map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("all IDs are valid HTML anchor IDs (lowercase, hyphens, digits only)", () => {
      for (const section of allSections(content)) {
        expect(section.id).toMatch(/^[a-z0-9-]+$/);
      }
    });

    it("every section has title, icon, and at least one item", () => {
      for (const section of allSections(content)) {
        expect(section.title).toBeTruthy();
        expect(section.icon).toBeTruthy();
        expect(section.items.length).toBeGreaterThanOrEqual(1);
      }
    });

    it("every item has title and content", () => {
      for (const section of allSections(content)) {
        for (const item of section.items) {
          expect(item.title).toBeTruthy();
          expect(item.content).toBeTruthy();
        }
      }
    });

    it("no item content or title contains typographic quotes that break JS parsing", () => {
      for (const section of allSections(content)) {
        for (const item of section.items) {
          expect(item.title).not.toMatch(/[“”]/);
          expect(item.content).not.toMatch(/[“”]/);
        }
      }
    });

    it("no content string is just whitespace", () => {
      for (const section of allSections(content)) {
        expect(section.title.trim().length).toBeGreaterThan(0);
        for (const item of section.items) {
          expect(item.title.trim().length).toBeGreaterThan(0);
          expect(item.content.trim().length).toBeGreaterThan(0);
        }
      }
    });

    it("badges are non-empty strings when present", () => {
      for (const section of allSections(content)) {
        for (const item of section.items) {
          if (item.badges) {
            expect(item.badges.length).toBeGreaterThan(0);
            for (const badge of item.badges) {
              expect(badge.trim().length).toBeGreaterThan(0);
            }
          }
        }
      }
    });

    it("tournament-formats item lists all seven TournamentType values", () => {
      const formatTexts = content.arbiterSection
        .flatMap((s) => s.items)
        .map((i) => `${i.title}\n${i.content}\n${(i.badges ?? []).join(" ")}`)
        .join("\n");
      // All seven enum values must be discoverable somewhere in the arbiter section.
      // We accept either the English or German conventional spellings.
      const swiss = /swiss|schweizer/i;
      const rr = /round\s*robin|rundenturnier/i;
      const swissTeam = /swiss\s*team|schweizer.*mannschaft|swiss.*mannschaft/i;
      const rrTeam = /rr\s*team|rundenturnier.*mannschaft/i;
      const wam = /\bwam\b/i;
      const ko = /knockout|k\.\s*o\.|ko-system/i;
      const koTeam = /knockout\s*team|ko.*mannschaft|mannschafts.*knockout|mannschafts.*k\.o\./i;
      expect(formatTexts).toMatch(swiss);
      expect(formatTexts).toMatch(rr);
      expect(formatTexts).toMatch(swissTeam);
      expect(formatTexts).toMatch(rrTeam);
      expect(formatTexts).toMatch(wam);
      expect(formatTexts).toMatch(ko);
      expect(formatTexts).toMatch(koTeam);
    });
  });
}

describe("help content", () => {
  validateContent(contentDe, "German");
  validateContent(contentEn, "English");

  it("DE and EN have the same number of player sections", () => {
    expect(contentDe.playerSection.length).toBe(
      contentEn.playerSection.length
    );
  });

  it("DE and EN have the same number of arbiter sections", () => {
    expect(contentDe.arbiterSection.length).toBe(
      contentEn.arbiterSection.length
    );
  });

  it("DE and EN have the same number of admin sections", () => {
    expect(contentDe.adminSection.length).toBe(contentEn.adminSection.length);
  });

  it("DE and EN have the same number of developer sections", () => {
    expect(contentDe.developerSection.length).toBe(
      contentEn.developerSection.length
    );
  });

  it("DE and EN sections have matching item counts at each index", () => {
    const deAll = allSections(contentDe);
    const enAll = allSections(contentEn);
    expect(deAll.length).toBe(enAll.length);
    for (let i = 0; i < deAll.length; i++) {
      expect(deAll[i].items.length).toBe(enAll[i].items.length);
    }
  });

  it("DE and EN admin/developer sections have the same item counts at each index", () => {
    expect(contentDe.adminSection.length).toBe(contentEn.adminSection.length);
    expect(contentDe.developerSection.length).toBe(
      contentEn.developerSection.length
    );
    for (let i = 0; i < contentDe.adminSection.length; i++) {
      expect(contentDe.adminSection[i].items.length).toBe(
        contentEn.adminSection[i].items.length
      );
    }
    for (let i = 0; i < contentDe.developerSection.length; i++) {
      expect(contentDe.developerSection[i].items.length).toBe(
        contentEn.developerSection[i].items.length
      );
    }
  });

  it("covers key player topics", () => {
    const enTitles = contentEn.playerSection.map((s) =>
      s.title.toLowerCase()
    );
    expect(enTitles).toEqual(
      expect.arrayContaining([
        expect.stringContaining("registration"),
        expect.stringContaining("portal"),
        expect.stringContaining("check-in"),
        expect.stringContaining("result"),
        expect.stringContaining("tiebreak"),
      ])
    );
  });

  it("covers key arbiter topics", () => {
    const enTitles = contentEn.arbiterSection.map((s) =>
      s.title.toLowerCase()
    );
    expect(enTitles).toEqual(
      expect.arrayContaining([
        expect.stringContaining("tournament creation"),
        expect.stringContaining("player management"),
        expect.stringContaining("pairing"),
        expect.stringContaining("tiebreak"),
        expect.stringContaining("round management"),
        expect.stringContaining("team"),
        expect.stringContaining("export"),
      ])
    );
  });

  it("covers key German arbiter topics", () => {
    const deTitles = contentDe.arbiterSection.map((s) =>
      s.title.toLowerCase()
    );
    expect(deTitles).toEqual(
      expect.arrayContaining([
        expect.stringContaining("turnier"),
        expect.stringContaining("spieler"),
        expect.stringContaining("auslosung"),
        expect.stringContaining("feinwertung"),
        expect.stringContaining("runden"),
        expect.stringContaining("mannschaft"),
      ])
    );
  });

  it("covers key admin topics in EN", () => {
    const text = contentEn.adminSection
      .flatMap((s) => [s.title, ...s.items.map((i) => `${i.title} ${i.content}`)])
      .join("\n")
      .toLowerCase();
    expect(text).toMatch(/user management|users/);
    expect(text).toMatch(/job/);
    expect(text).toMatch(/system/);
    expect(text).toMatch(/notification|alert|email/);
  });

  it("covers key developer topics in EN", () => {
    const text = contentEn.developerSection
      .flatMap((s) => [s.title, ...s.items.map((i) => `${i.title} ${i.content}`)])
      .join("\n")
      .toLowerCase();
    expect(text).toMatch(/prisma/);
    expect(text).toMatch(/vitest|test/);
    expect(text).toMatch(/docker/);
    expect(text).toMatch(/tiebreak|pairing/);
  });

  // ─── Focused content-coverage tests (per locale, per item) ─────────────

  function findFormatsItem(content: HelpContent) {
    return content.arbiterSection
      .flatMap((s) => s.items)
      .find((i) => /format/i.test(i.title));
  }

  function flatten(sections: HelpSection[]) {
    return sections
      .flatMap((s) => [
        s.title,
        ...s.items.map(
          (i) => `${i.title} ${i.content} ${(i.badges ?? []).join(" ")}`
        ),
      ])
      .join("\n");
  }

  it("DE Tournament Formats item enumerates all seven TournamentType values within the item itself", () => {
    const item = findFormatsItem(contentDe);
    expect(item).toBeDefined();
    const text = `${item!.title}\n${item!.content}\n${(item!.badges ?? []).join(" ")}`;
    expect(text).toMatch(/swiss/i);
    expect(text).toMatch(/round\s*robin|rundenturnier/i);
    expect(text).toMatch(/swiss\s*team|schweizer.*mannschaft/i);
    expect(text).toMatch(/rr\s*team|rundenturnier.*mannschaft/i);
    expect(text).toMatch(/\bwam\b/i);
    expect(text).toMatch(/knockout|\bk\.-o\./i);
    expect(text).toMatch(/knockout\s*team|mannschafts-k\.-o\./i);
  });

  it("EN Tournament Formats item enumerates all seven TournamentType values within the item itself", () => {
    const item = findFormatsItem(contentEn);
    expect(item).toBeDefined();
    const text = `${item!.title}\n${item!.content}\n${(item!.badges ?? []).join(" ")}`;
    expect(text).toMatch(/swiss/i);
    expect(text).toMatch(/round\s*robin/i);
    expect(text).toMatch(/swiss\s*team/i);
    expect(text).toMatch(/rr\s*team/i);
    expect(text).toMatch(/\bwam\b/i);
    expect(text).toMatch(/knockout/i);
    expect(text).toMatch(/knockout\s*team/i);
  });

  // Player-section gap closures
  it("DE player section mentions Knockout, WAM, invite-only, PWA/offline, and magic link", () => {
    const text = flatten(contentDe.playerSection).toLowerCase();
    expect(text).toMatch(/knockout|k\.-o\./);
    expect(text).toMatch(/\bwam\b/);
    expect(text).toMatch(/einladung|invite/);
    expect(text).toMatch(/pwa|offline|installieren/);
    expect(text).toMatch(/magic.?link/);
  });

  it("EN player section mentions Knockout, WAM, invite-only, PWA/offline, and magic link", () => {
    const text = flatten(contentEn.playerSection).toLowerCase();
    expect(text).toMatch(/knockout/);
    expect(text).toMatch(/\bwam\b/);
    expect(text).toMatch(/invite|invitation/);
    expect(text).toMatch(/pwa|offline|install/);
    expect(text).toMatch(/magic.?link/);
  });

  // Arbiter-section gap closures
  it("DE arbiter section mentions Collaborators (FULL/OPERATIONS), TRF import, and Pre-R1 sort warning", () => {
    const text = flatten(contentDe.arbiterSection);
    expect(text).toMatch(/Mitarbeiter|Collaborator/i);
    expect(text).toMatch(/\bFULL\b/);
    expect(text).toMatch(/\bOPERATIONS\b/);
    expect(text).toMatch(/TRF/);
    expect(text).toMatch(/Sortier|sort/i);
    expect(text).toMatch(/Runde\s*1|Pre-?R1/i);
  });

  it("EN arbiter section mentions Collaborators (FULL/OPERATIONS), TRF import, and Pre-R1 sort warning", () => {
    const text = flatten(contentEn.arbiterSection);
    expect(text).toMatch(/Collaborator/i);
    expect(text).toMatch(/\bFULL\b/);
    expect(text).toMatch(/\bOPERATIONS\b/);
    expect(text).toMatch(/TRF/);
    expect(text).toMatch(/sort/i);
    expect(text).toMatch(/round\s*1|pre-?r1/i);
  });

  // Admin section: tighten to require concrete admin features
  it("DE admin section names manual triggers (DWZ sync, DB backup, purge) and OOM watcher", () => {
    const text = flatten(contentDe.adminSection);
    expect(text).toMatch(/DWZ/);
    expect(text).toMatch(/Backup/i);
    expect(text).toMatch(/Purge|löschen/i);
    expect(text).toMatch(/OOM/);
    expect(text).toMatch(/SSE|Server-Sent/i);
  });

  it("EN admin section names manual triggers (DWZ sync, DB backup, purge) and OOM watcher", () => {
    const text = flatten(contentEn.adminSection);
    expect(text).toMatch(/DWZ/);
    expect(text).toMatch(/backup/i);
    expect(text).toMatch(/purge/i);
    expect(text).toMatch(/OOM/);
    expect(text).toMatch(/SSE|Server-Sent/i);
  });

  // Developer section: tighten to require concrete dev features
  it("DE developer section names install-bbp, seed, prisma migrate, vitest, e2e drivers", () => {
    const text = flatten(contentDe.developerSection);
    expect(text).toMatch(/install-bbp/);
    expect(text).toMatch(/seed/i);
    expect(text).toMatch(/prisma\s+migrate|prisma\.migrate/i);
    expect(text).toMatch(/vitest/i);
    expect(text).toMatch(/e2e|playwright/i);
    expect(text).toMatch(/registry|engine/i);
  });

  it("EN developer section names install-bbp, seed, prisma migrate, vitest, e2e drivers", () => {
    const text = flatten(contentEn.developerSection);
    expect(text).toMatch(/install-bbp/);
    expect(text).toMatch(/seed/i);
    expect(text).toMatch(/prisma\s+migrate|prisma\.migrate/i);
    expect(text).toMatch(/vitest/i);
    expect(text).toMatch(/e2e|playwright/i);
    expect(text).toMatch(/registry|engine/i);
  });

  // No section ID collides between Player and Arbiter (existing) plus new sections
  it("section IDs across all four sections do not include leading/trailing hyphens or doubles", () => {
    for (const c of [contentDe, contentEn]) {
      const ids = [
        ...c.playerSection,
        ...c.arbiterSection,
        ...c.adminSection,
        ...c.developerSection,
      ].map((s) => s.id);
      for (const id of ids) {
        expect(id).not.toMatch(/^-|-$|--/);
      }
    }
  });
});

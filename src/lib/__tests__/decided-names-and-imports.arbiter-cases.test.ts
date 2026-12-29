/**
 * Decision record D5: names in slugs (transliterated), names in the starting
 * order (German collation), the arbiter key (transliterated, D5.8), club slugs,
 * and an imported tournament whose end date lies before its start date.
 * Expected values by hand from the rule.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "@echecs/trf";
import { TournamentStatus, TournamentType } from "@/generated/prisma/client";
import { generateSlug, slugify, transliterate } from "@/lib/slug";
import { compareNames, compareSortKeys, getSortKey, isSortedByRating } from "@/lib/player-sorting";
import { normalizeArbiterName } from "@/lib/arbiter/normalize";
import { slugifyClub } from "@/lib/clubs/club-key";
import { trfToTournamentInput, type TrfWarning } from "@/lib/trf/transform";
import { preprocessAltFormByes } from "@/lib/trf/preprocess";
import { importTournament } from "@/lib/parsers/swt/transform";
import type { SwtFile } from "@/lib/parsers/swt/decode";
import { validateImportTournament } from "@/lib/ingest/persist";
import { tournamentDefaults } from "@/lib/validations/tournament";

describe("transliterate / slugify", () => {
  it.each([
    ["Müller", "mueller"],
    ["Groß-Gerau", "gross-gerau"],
    ["GROSSE STRASSE", "grosse-strasse"],
    ["Straße", "strasse"],
    ["ẞ", "ss"],
    ["Ärzte Öl Übung", "aerzte-oel-uebung"],
    ["Østergaard", "ostergaard"],
    ["Łukasz Wałęsa", "lukasz-walesa"],
    ["Đorđević", "dordevic"],
    ["Æbeltoft", "aebeltoft"],
    ["Œuvre", "oeuvre"],
    ["Þór", "thor"],
    ["Ébersberg", "ebersberg"],
    ["Čestmír", "cestmir"],
    ["Ñandú", "nandu"],
    ["İstanbul", "istanbul"],
    ["Bad Dürkheim Open 2026", "bad-duerkheim-open-2026"],
    ["--Open--", "open"],
    ["a  --  b", "a-b"],
    ["Шахматы", ""],
  ])("slugify(%j) → %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it("precomposed and decomposed umlauts give the same result", () => {
    expect(slugify("Müller")).toBe("mueller");
    expect(transliterate("Müller")).toBe("mueller");
  });

  it("slugify is idempotent", () => {
    for (const n of ["Groß-Gerau", "Łódź", "Ørsted Ærø", "a--b"]) expect(slugify(slugify(n))).toBe(slugify(n));
  });

  it("transliterate keeps other scripts (the caller drops them)", () => {
    expect(transliterate("Шах")).toBe("шах");
  });

  it("a new tournament slug spells the umlaut out", () => {
    expect(generateSlug("Groß Open")).toMatch(/^gross-open-[0-9a-z]+$/);
  });
});

describe("normalizeArbiterName: the arbiter key transliterates like slugs (D5.8)", () => {
  it.each([
    ["Groß", "gross"],
    ["Müller", "mueller"],
    ["IA Øster", "oster"],
    ["Dr. IA Hans Weiß", "hans-weiss"],
  ])("%j → %j", (name, key) => {
    expect(normalizeArbiterName(name)).toBe(key);
  });
});

describe("slugifyClub: accents to the base letter", () => {
  it.each([
    ["Ébersberg", "ebersberg"],
    ["SC Göppingen", "sc-goeppingen"],
    ["Schachfreunde Weißenburg", "schachfreunde-weissenburg"],
    ["SK Ørsted", "sk-orsted"],
    ["Šachový klub Žilina", "sachovy-klub-zilina"],
    ["!!!", "club"],
  ])("%j → %j", (name, slug) => {
    expect(slugifyClub(name)).toBe(slug);
  });
});

describe("starting order: names in German collation", () => {
  const p = (name: string, rating = 2000) => ({ ratingNational: rating, ratingInternational: 0, name });
  const order = (names: string[]) => {
    const key = getSortKey("NATIONAL_RATING");
    return names
      .map((n) => p(n))
      .sort((a, b) => compareSortKeys(key(a), key(b)))
      .map((x) => x.name);
  };

  it("Müller before Zug (ü with u)", () => {
    expect(order(["Zug", "Müller"])).toEqual(["Müller", "Zug"]);
  });

  it("Muller, Müller, Mustermann (DIN 5007-1: ü like u, the plain letter first)", () => {
    expect(order(["Mustermann", "Müller", "Muller"])).toEqual(["Muller", "Müller", "Mustermann"]);
  });

  it("particles stay part of the name, case does not decide: de Vries among the D, von Platen among the V", () => {
    expect(order(["Zander", "von Platen", "Adler", "de Vries", "Ebert"])).toEqual([
      "Adler",
      "de Vries",
      "Ebert",
      "von Platen",
      "Zander",
    ]);
  });

  it("Øster and Åberg next to O and A", () => {
    expect(order(["Pohl", "Øster", "Baum", "Åberg"])).toEqual(["Åberg", "Baum", "Øster", "Pohl"]);
  });

  it("the rating still comes first", () => {
    const key = getSortKey("NATIONAL_RATING");
    expect(compareSortKeys(key(p("Zug", 2100)), key(p("Adler", 2000)))).toBeLessThan(0);
  });

  it("a total order: names equal to the collator fall back to code points, never 0 for different names", () => {
    expect(compareNames("Muller", "Muller")).toBe(0);
    expect(compareNames("Müller", "Müller")).not.toBe(0);
    expect(Math.sign(compareNames("Müller", "Müller"))).toBe(-Math.sign(compareNames("Müller", "Müller")));
  });

  it("same input, same order on every run (deterministic)", () => {
    const names = ["Ärger", "Alice", "alice", "Zug", "Müller", "Ötztal", "de Vries", "Dörr"];
    expect(order(names)).toEqual(order([...names].reverse()));
  });

  it("the checker accepts the order the resort produces", () => {
    const sorted = order(["Zug", "Müller", "alice", "Bob"]).map((name, i) => ({ ...p(name), startingRank: i + 1 }));
    expect(isSortedByRating(sorted, "NATIONAL_RATING")).toBe(true);
  });

  it("starting ranks stored in code point order are flagged before round 1 (a warning, not a silent re-sort)", () => {
    const stored = [
      { ...p("Zug"), startingRank: 1 },
      { ...p("Müller"), startingRank: 2 },
    ];
    expect(isSortedByRating(stored, "NATIONAL_RATING")).toBe(false);
    // The ranks themselves are untouched: only the resort writes them.
    expect(stored.map((x) => x.startingRank)).toEqual([1, 2]);
  });
});

describe("import: an end date before the start date", () => {
  const loadTrf = () =>
    parse(
      preprocessAltFormByes(
        readFileSync(join(__dirname, "../trf/__tests__/fixtures/crafted/fully-played.trf"), "utf-8"),
      ),
    )!;

  it("TRF: the end date is dropped with a warning, then a finished event gets its start date as end", () => {
    const trf = loadTrf();
    trf.startDate = "2025-04-05";
    trf.endDate = "2025-04-01";
    const input = trfToTournamentInput(trf);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    expect(input.tournament.dateFrom).toBe("2025-04-05");
    expect(input.tournament.dateTo).toBe("2025-04-05");
    expect(input.warnings).toContainEqual(
      expect.objectContaining({ code: "MISSING_DATE", context: { raw: "2025-04-01" } }),
    );
  });

  it("TRF: correct dates stay as they are, no warning", () => {
    const trf = loadTrf();
    trf.startDate = "2025-04-01";
    trf.endDate = "2025-04-05";
    const input = trfToTournamentInput(trf);
    expect([input.tournament.dateFrom, input.tournament.dateTo]).toEqual(["2025-04-01", "2025-04-05"]);
    expect(input.warnings.filter((w) => w.code === "MISSING_DATE")).toEqual([]);
  });

  const swtFile = (startDate: string, endDate: string) =>
    ({
      kind: "individual",
      rounds: 7,
      roundsPlayed: 0,
      roundsPaired: 0,
      roundRobin: false,
      timeControl: "",
      header: { title: "Open", shortTitle: "", startDate, endDate },
      entries: [],
      boardsPerTeam: 0,
      teams: [],
    }) as unknown as SwtFile;

  it("SWT: the end date is dropped with a warning, the start date stays", () => {
    const warnings: TrfWarning[] = [];
    const t = importTournament(swtFile("05.04.2025", "01.04.2025"), {}, warnings, TournamentStatus.SETUP, TournamentType.SWISS);
    expect(t.dateFrom).toBe("2025-04-05");
    expect(t.dateTo).toBeUndefined();
    expect(warnings).toContainEqual(expect.objectContaining({ code: "MISSING_DATE", context: { raw: "01.04.2025" } }));
  });

  it("SWT: a one-day event keeps both dates", () => {
    const warnings: TrfWarning[] = [];
    const t = importTournament(swtFile("05.04.2025", "05.04.2025"), {}, warnings, TournamentStatus.SETUP, TournamentType.SWISS);
    expect([t.dateFrom, t.dateTo]).toEqual(["2025-04-05", "2025-04-05"]);
    expect(warnings).toEqual([]);
  });

  it("validateImportTournament never fails on reversed dates (any other importer)", () => {
    const v = validateImportTournament({ ...tournamentDefaults, name: "X", dateFrom: "2025-04-05", dateTo: "2025-04-01" });
    expect(v.dateFrom).toBe("2025-04-05");
    expect(v.dateTo).toBeUndefined();
  });

  it("validateImportTournament keeps correct dates", () => {
    const v = validateImportTournament({ ...tournamentDefaults, name: "X", dateFrom: "2025-04-01", dateTo: "2025-04-05" });
    expect([v.dateFrom, v.dateTo]).toEqual(["2025-04-01", "2025-04-05"]);
  });
});

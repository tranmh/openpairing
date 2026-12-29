/**
 * The arbiter looks a player up by name and the same human must match across
 * the DSB list (canonical German spelling, "Nachname,Vorname") and the FIDE
 * list (ASCII fold, "Nachname, Vorname"). Expected values are worked out by
 * hand from the fold rules: ä→ae, ö→oe, ü→ue, ß→ss, lower-case, comma
 * spacing removed, inner whitespace collapsed.
 */
import {
  nameMatchKey,
  normalizeGermanName,
  expandGermanNameVariants,
  expandCommaSpacingVariants,
  countGermanDiacritics,
} from "../name-normalize";

describe("normalizeGermanName — one key for one human", () => {
  it.each([
    ["Müller, Hans", "Mueller,Hans"],
    ["Müller,Hans", "MUELLER, HANS"],
    ["Größ, Jörg", "Groess, Joerg"],
    ["Weiß,Sabine", "Weiss , Sabine"],
    ["Schäfer-Öztürk, Ayşe", "Schaefer-Oeztuerk, Ayşe"],
    ["  Bäcker ,  Uwe  ", "Baecker,Uwe"],
    ["ÜBERALL, Änne", "ueberall, aenne"],
    ["Löw,Joachim", "LOEW,JOACHIM"],
  ])("%j and %j fold to the same key", (a, b) => {
    expect(normalizeGermanName(a)).toBe(normalizeGermanName(b));
  });

  it.each([
    ["Müller, Hans", "mueller,hans"],
    ["Weiß, Sabine", "weiss,sabine"],
    ["Groß-Schäfer, Jörg", "gross-schaefer,joerg"],
    ["van  der   Berg, Jan", "van der berg,jan"],
    ["Tran\tMinh", "tran minh"],
    ["Mustermann,Max,Dr.", "mustermann,max,dr."],
  ])("%j → %j", (input, expected) => {
    expect(normalizeGermanName(input)).toBe(expected);
  });

  it("a decomposed umlaut (u + U+0308, as macOS writes it) folds like the precomposed ü", () => {
    expect(normalizeGermanName("Müller, Hans")).toBe("mueller,hans");
    expect(normalizeGermanName("Müller, Hans")).toBe(normalizeGermanName("Müller, Hans"));
  });

  it("a decomposed Ö in a surname folds to oe", () => {
    expect(normalizeGermanName("Özdemir, Can")).toBe("oezdemir,can");
  });

  it("different humans stay different: Müller vs Muller (no umlaut) are not the same key", () => {
    // "Muller" (French) is not "Müller" (German) — the fold is ü→ue, never ü→u.
    expect(normalizeGermanName("Muller, Jean")).not.toBe(normalizeGermanName("Müller, Jean"));
  });

  it("first name and surname order matter: 'Hans, Peter' is not 'Peter, Hans'", () => {
    expect(normalizeGermanName("Hans, Peter")).not.toBe(normalizeGermanName("Peter, Hans"));
  });

  it("hyphenated double surname keeps its hyphen (not a separator)", () => {
    expect(normalizeGermanName("Meyer-Lüdenscheid, Eva")).toBe("meyer-luedenscheid,eva");
  });

  it("is idempotent on its own output", () => {
    const once = normalizeGermanName("  Schröder ,  Gerhard ");
    expect(normalizeGermanName(once)).toBe(once);
  });

  it("characters outside the German fold are kept (é, ł are not ASCII-folded)", () => {
    expect(normalizeGermanName("Hervé, Łukasz")).toBe("hervé,łukasz");
  });
});

describe("expandGermanNameVariants — what the search tries", () => {
  it("original first, ASCII fold second", () => {
    const v = expandGermanNameVariants("Schröder");
    expect(v[0]).toBe("Schröder");
    expect(v[1]).toBe("Schroeder");
  });

  it("an all-caps ASCII surname also tries the umlaut spelling (MUELLER → MÜLLER)", () => {
    expect(expandGermanNameVariants("MUELLER")).toContain("MÜLLER");
  });

  it("an all-caps OE and AE also unfold (SCHOENEMANN → SCHÖNEMANN, BAER → BÄR)", () => {
    expect(expandGermanNameVariants("SCHOENEMANN")).toContain("SCHÖNEMANN");
    expect(expandGermanNameVariants("BAER")).toContain("BÄR");
  });

  it("all-caps SS is never unfolded to ß (WASSER stays WASSER)", () => {
    expect(expandGermanNameVariants("WASSER")).toEqual(["WASSER"]);
  });

  it("a decomposed umlaut in the input is searched as the precomposed letter", () => {
    const v = expandGermanNameVariants("Müller");
    expect(v).toContain("Müller");
    expect(v).toContain("Mueller");
  });

  it("two umlauts: Jörg Müller unfolds both from the ASCII spelling", () => {
    const v = expandGermanNameVariants("Joerg Mueller");
    expect(v).toContain("Jörg Mueller");
    expect(v).toContain("Joerg Müller");
    expect(v).toContain("Jörg Müller");
  });

  it("an umlauted input folds every umlaut at once (one fold, not per letter)", () => {
    expect(expandGermanNameVariants("Jörg Müller")).toContain("Joerg Mueller");
  });

  it("never yields more than 8 variants, even for 'Aeoeuesss Ueberoesterreicher'", () => {
    const v = expandGermanNameVariants("Aeoeuesss Ueberoesterreicher");
    expect(v.length).toBeLessThanOrEqual(8);
    expect(v[0]).toBe("Aeoeuesss Ueberoesterreicher");
  });

  it("has no duplicates", () => {
    const v = expandGermanNameVariants("Mueller-Mueller");
    expect(new Set(v).size).toBe(v.length);
  });

  it("whitespace only → nothing to search", () => {
    expect(expandGermanNameVariants("   \t ")).toEqual([]);
  });

  it("a FIDE id typed into the box is passed through as-is", () => {
    expect(expandGermanNameVariants(" 4100018 ")).toEqual(["4100018"]);
  });

  it("ß in the input folds to ss", () => {
    expect(expandGermanNameVariants("Strauß")).toContain("Strauss");
  });
});

describe("expandCommaSpacingVariants — DSB 'Last,First' vs FIDE 'Last, First'", () => {
  it("two commas (DSB academic title form) are canonicalised everywhere", () => {
    expect(expandCommaSpacingVariants("Muster, Max, Dr.")).toEqual([
      "Muster, Max, Dr.",
      "Muster,Max,Dr.",
    ]);
  });

  it("a trailing comma (surname only) yields both spacings", () => {
    expect(expandCommaSpacingVariants("Müller,")).toEqual(["Müller,", "Müller, "]);
  });

  it("a tab after the comma is normalised like a space", () => {
    expect(expandCommaSpacingVariants("Müller,\tHans")).toEqual([
      "Müller,\tHans",
      "Müller,Hans",
      "Müller, Hans",
    ]);
  });
});

describe("countGermanDiacritics — which spelling is the German one", () => {
  it.each([
    ["Müller", 1],
    ["Mueller", 0],
    ["Größe-Weiß", 3],
    ["ÄÖÜäöüß", 7],
    ["Hervé", 0],
    ["Müller", 1],
  ])("%j has %i German diacritic(s)", (name, n) => {
    expect(countGermanDiacritics(name)).toBe(n);
  });
});

describe("nameMatchKey — academic titles left out for matching", () => {
  it.each([
    ["Müller,Hans,Dr.", "mueller,hans"],
    ["Mueller, Hans", "mueller,hans"],
    ["Mueller, Dr. Hans", "mueller,hans"],
    ["Schmidt,Eva,Prof. Dr.", "schmidt,eva"],
    ["Schmidt,Eva,Prof.Dr.", "schmidt,eva"],
    ["Schmidt,Eva,Dipl.-Ing.", "schmidt,eva"],
    ["Schmidt,Eva,Dr.-Ing.", "schmidt,eva"],
    ["Schmidt,Eva,Dr. med.", "schmidt,eva"],
    ["Schmidt,Eva,Dr. rer. nat.", "schmidt,eva"],
    ["Schmidt,Eva,Dr. h.c.", "schmidt,eva"],
    ["Schmidt,Eva,Mag.", "schmidt,eva"],
    ["Schmidt,Eva,Dr", "schmidt,eva"],
    ["Meier,H.", "meier,h."],
    ["Meier,H.C.", "meier,h.c."],
    ["Drescher,Ingo", "drescher,ingo"],
    ["Ing,Li", "ing,li"],
    ["Medina,Dr", "medina"],
  ])("%j → %j", (input, expected) => {
    expect(nameMatchKey(input)).toBe(expected);
  });

  it("normalizeGermanName (display / sort key) still keeps the title", () => {
    expect(normalizeGermanName("Müller,Hans,Dr.")).toBe("mueller,hans,dr.");
  });
});

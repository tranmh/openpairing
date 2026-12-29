/**
 * The arbiter imports a player list (CSV from a spreadsheet, the club's
 * registration export) and a national rating list (custom CSV or the
 * fixed-width BSB281 file). Expected values follow RFC 4180 quoting, the
 * documented column layouts, and the rule that a rating is a whole,
 * non-negative number with 0 = unrated.
 */
import { parseRatingCell, parseQuotedCsvLine, detectDelimiter } from "../csv-line";
import { parseCsvPlayers, previewCsv, guessPlayerField } from "../csv-parser";
import { parseBsb281, previewBsb281 } from "../bsb281";
import { parseNationalList, previewNationalFile } from "@/lib/rating-lists/national-parser";

describe("parseRatingCell — what a spreadsheet writes into the rating column", () => {
  it.each([
    ["1850", 1850],
    [" 1850 ", 1850],
    ["1.850", 1850],
    ["2,105", 2105],
    ["1 850", 1850],
    ["1 850", 1850],
    ["1'850", 1850],
    ["1850.0", 1850],
    ["1850,0", 1850],
    ["1850*", 1850],
    ["0", 0],
    ["", 0],
    ["-", 0],
    ["k.A.", 0],
    ["-120", 0],
    ["2.882", 2882],
    ["999", 999],
    ["1.850,00", 1850],
    ["1,850.00", 1850],
    ["1850.5", 1850],
    ["1850,5", 1850],
    ["2.5", 2],
  ])("%j → %i", (raw, expected) => {
    expect(parseRatingCell(raw)).toBe(expected);
  });
});

describe("parseCsvPlayers — a German Excel export (semicolon, quoted names)", () => {
  const mapping = { Name: "name", DWZ: "ratingNational", Elo: "ratingInternational", Verein: "club", Titel: "title", "FIDE-ID": "fideId" } as const;

  it("'1.850' in the DWZ column is 1850, not 1 (regression)", () => {
    const csv = 'Name;DWZ;Elo\n"Müller, Hans";1.850;1.902\n';
    const [p] = parseCsvPlayers(csv, mapping);
    expect(p.ratingNational).toBe(1850);
    expect(p.ratingInternational).toBe(1902);
  });

  it("BOM + semicolons + CRLF + quoted 'Nachname, Vorname'", () => {
    const csv = '﻿Name;DWZ;Verein\r\n"Weiß, Änne";1420;"SV Ödheim"\r\n"Groß, Jörg";;SK Ulm\r\n';
    const players = parseCsvPlayers(csv, mapping);
    expect(players.map((p) => [p.name, p.ratingNational, p.club])).toEqual([
      ["Weiß, Änne", 1420, "SV Ödheim"],
      ["Groß, Jörg", 0, "SK Ulm"],
    ]);
  });

  it("an unrated player (empty rating) imports as 0, not dropped", () => {
    const [p] = parseCsvPlayers("Name;DWZ\nNeu, Nina;\n", mapping);
    expect(p).toMatchObject({ name: "Neu, Nina", ratingNational: 0 });
  });

  it("a negative rating typed by mistake becomes unrated (0)", () => {
    const [p] = parseCsvPlayers("Name;DWZ\nX, Y;-5\n", mapping);
    expect(p.ratingNational).toBe(0);
  });

  it("a FIDE id with spaces around it is trimmed", () => {
    const [p] = parseCsvPlayers("Name;FIDE-ID\nA, B; 4100018 \n", mapping);
    expect(p.fideId).toBe("4100018");
  });

  it("WGM / WIM / CM in the title column are kept as written", () => {
    const players = parseCsvPlayers("Name;Titel\nA;WGM\nB;WIM\nC;CM\n", mapping);
    expect(players.map((p) => p.title)).toEqual(["WGM", "WIM", "CM"]);
  });

  it("a row with more cells than headers ignores the extra cells", () => {
    const [p] = parseCsvPlayers("Name;DWZ\nA, B;1500;extra;more\n", mapping);
    expect(p).toMatchObject({ name: "A, B", ratingNational: 1500 });
  });

  it("an escaped quote in a nickname survives: Hans \"Hansi\" Müller", () => {
    const [p] = parseCsvPlayers('Name;DWZ\n"Müller, Hans ""Hansi""";1500\n', mapping);
    expect(p.name).toBe('Müller, Hans "Hansi"');
  });

  it("very long names (200 chars) are not cut", () => {
    const long = "A".repeat(200);
    const [p] = parseCsvPlayers(`Name;DWZ\n${long};1\n`, mapping);
    expect(p.name).toHaveLength(200);
  });

  it("RTL names (Arabic) are kept byte for byte", () => {
    const [p] = parseCsvPlayers("Name;DWZ\nمحمد, علي;1600\n", mapping);
    expect(p.name).toBe("محمد, علي");
  });

  it("500 players: all imported, order kept", () => {
    const rows = Array.from({ length: 500 }, (_, i) => `P${String(i).padStart(3, "0")};${1000 + i}`);
    const players = parseCsvPlayers(`Name;DWZ\n${rows.join("\n")}`, mapping);
    expect(players).toHaveLength(500);
    expect(players[0]).toMatchObject({ name: "P000", ratingNational: 1000 });
    expect(players[499]).toMatchObject({ name: "P499", ratingNational: 1499 });
  });

  it("a name-only list without any rating column gives every player 0 / 0", () => {
    const players = parseCsvPlayers("Name\nA\nB\n", { Name: "name" });
    expect(players.map((p) => [p.ratingNational, p.ratingInternational])).toEqual([[0, 0], [0, 0]]);
  });

  it("a mapping that skips the name column imports nobody (name is required)", () => {
    expect(parseCsvPlayers("Name;DWZ\nA;1500\n", { Name: "skip", DWZ: "ratingNational" })).toEqual([]);
  });
});

describe("previewCsv", () => {
  it("tab-separated export: headers and the first rows split on tabs", () => {
    const { headers, preview } = previewCsv("Name\tElo\tFed\nCarlsen, Magnus\t2830\tNOR\n");
    expect(headers).toEqual(["Name", "Elo", "Fed"]);
    expect(preview).toEqual([["Carlsen, Magnus", "2830", "NOR"]]);
  });

  it("header only: no preview rows, headers still shown", () => {
    expect(previewCsv("Name;Elo\n")).toEqual({ headers: ["Name", "Elo"], preview: [] });
  });
});

describe("guessPlayerField — headers an arbiter's spreadsheet actually has", () => {
  it.each([
    ["  ELO  ", "ratingInternational"],
    ["FIDE ID", "fideId"],
    ["Fed", "federation"],
    ["DOB", "birthDate"],
    ["K-Factor", "kFactor"],
    ["Kl.", "klassenstufe"],
  ])("%j → %s", (header, field) => {
    expect(guessPlayerField(header)).toBe(field);
  });
});

describe("csv-line — separators an arbiter meets", () => {
  it("a semicolon file whose names contain commas is detected as semicolon", () => {
    expect(detectDelimiter('"Name, Vorname";DWZ;Verein')).toBe(";");
  });

  it("an empty quoted field between delimiters is an empty cell", () => {
    expect(parseQuotedCsvLine('a;"";c', ";")).toEqual(["a", "", "c"]);
  });

  it("a trailing delimiter gives one trailing empty cell", () => {
    expect(parseQuotedCsvLine("a;b;", ";")).toEqual(["a", "b", ""]);
  });
});

describe("parseNationalList — a federation's custom rating list", () => {
  const mapping = {
    Name: "name",
    Rating: "rating",
    ID: "nationalId",
    FIDE: "fideId",
    Title: "title",
    Fed: "federation",
    Born: "birthDate",
    K: "kFactor",
  } as const;
  const HEAD = "Name;Rating;ID;FIDE;Title;Fed;Born;K";

  it("national id keeps leading zeros (it is matched as text against the player's id)", () => {
    const { entries } = parseNationalList(`${HEAD}\nA;1500;00012345;;;;;\n`, mapping);
    expect(entries[0].nationalId).toBe("00012345");
  });

  it("'2.105' is 2105 (regression: was 2)", () => {
    const { entries } = parseNationalList(`${HEAD}\nA;2.105;1;;;;;\n`, mapping);
    expect(entries[0].rating).toBe(2105);
  });

  it("an unrated row (blank rating) is kept with rating 0", () => {
    const { entries } = parseNationalList(`${HEAD}\nA;;1;;;;;\n`, mapping);
    expect(entries[0].rating).toBe(0);
  });

  it("blank optional cells are null, not empty strings", () => {
    const { entries } = parseNationalList(`${HEAD}\nA;1500;1;;;;;\n`, mapping);
    expect(entries[0]).toMatchObject({ fideId: null, title: null, federation: null, birthDate: null, kFactor: null });
  });

  it("every mapped field lands in its slot", () => {
    const { entries } = parseNationalList(`${HEAD}\n"Kovač, Ivan";2301;SLO-7;14600006;FM;SLO;1975;20\n`, mapping);
    expect(entries[0]).toMatchObject({
      name: "Kovač, Ivan",
      rating: 2301,
      nationalId: "SLO-7",
      fideId: "14600006",
      title: "FM",
      federation: "SLO",
      birthDate: "1975",
      kFactor: 20,
    });
  });

  it("rows without a name are dropped; the others keep file order", () => {
    const { entries } = parseNationalList(`${HEAD}\nB;1;;;;;;\n;2;;;;;;\nA;3;;;;;;\n`, mapping);
    expect(entries.map((e) => e.name)).toEqual(["B", "A"]);
  });

  it("a header-only file is refused with an explanation", () => {
    expect(() => parseNationalList(`${HEAD}\n`, mapping)).toThrow(/header row and one data row/);
  });

  it("previewNationalFile on an empty file is refused", () => {
    expect(() => previewNationalFile("\n\n")).toThrow(/empty/);
  });
});

describe("parseBsb281 — fixed width (8 member no. | 31 name | 4 rating | 3 country)", () => {
  function bsb(member: string, name: string, rating: string, country: string): string {
    return member.padEnd(8) + name.padEnd(31) + rating.padStart(4) + country.padEnd(3);
  }

  it("a full line: member number keeps leading zeros, rating and country read from their columns", () => {
    const { entries } = parseBsb281(bsb("00012345", "Hans Müller", "1850", "GER"));
    expect(entries).toEqual([
      expect.objectContaining({ nationalId: "00012345", name: "Hans Müller", rating: 1850, federation: "GER", fideId: null }),
    ]);
  });

  it("a line exactly 46 characters long is read; 45 is skipped", () => {
    const ok = bsb("1", "A B", "1500", "GER");
    expect(ok).toHaveLength(46);
    expect(parseBsb281(ok).entries).toHaveLength(1);
    expect(parseBsb281(ok.slice(0, 45))).toMatchObject({ entries: [], recordsSkipped: 1 });
  });

  it.each([
    ["0000", 0],
    ["    ", 0],
    ["ABCD", 0],
    [" 999", 999],
    ["2800", 2800],
  ])("rating cell %j → %i (0 = unrated)", (r, expected) => {
    expect(parseBsb281(bsb("1", "A B", r, "GER")).entries[0].rating).toBe(expected);
  });

  it("blank name → skipped and counted", () => {
    expect(parseBsb281(bsb("1", "", "1500", "GER"))).toMatchObject({ entries: [], recordsSkipped: 1, recordsProcessed: 1 });
  });

  it("blank member number → no national id (cannot be matched later)", () => {
    expect(parseBsb281(bsb("", "A B", "1500", "GER")).entries[0].nationalId).toBeNull();
  });

  it("CRLF file with a trailing newline: no phantom last record", () => {
    const content = [bsb("1", "A", "1500", "GER"), bsb("2", "B", "1600", "AUT")].join("\r\n") + "\r\n";
    expect(parseBsb281(content)).toMatchObject({ recordsProcessed: 2, recordsSkipped: 0 });
  });

  it("an interior blank line is a skipped record", () => {
    const content = [bsb("1", "A", "1500", "GER"), "", bsb("2", "B", "1600", "AUT")].join("\n");
    expect(parseBsb281(content)).toMatchObject({ recordsProcessed: 3, recordsSkipped: 1 });
  });

  it("an empty file has nothing to process", () => {
    expect(parseBsb281("")).toEqual({ entries: [], recordsSkipped: 0, recordsProcessed: 0 });
  });

  it("previewBsb281 counts every line, even the ones too short for its sample", () => {
    const content = [bsb("1", "A", "1500", "GER"), bsb("2", "B", "1600", "AUT")].join("\n");
    expect(previewBsb281(content).totalRecords).toBe(2);
  });
});

describe("guessPlayerField — German and common English headers (case-insensitive)", () => {
  it.each([
    ["DWZ", "ratingNational"],
    ["dwz", "ratingNational"],
    ["ELO", "ratingInternational"],
    ["Elo", "ratingInternational"],
    ["FIDE-Elo", "ratingInternational"],
    ["Verein", "club"],
    ["VEREIN", "club"],
    ["Titel", "title"],
    ["Geschlecht", "sex"],
    ["Geburtsjahr", "birthDate"],
    ["Geburtsdatum", "birthDate"],
    ["Jahrgang", "birthDate"],
    ["Geb.", "birthDate"],
    ["Nachname", "name"],
    ["Vorname", "name"],
    ["Spieler", "name"],
    ["Spielername", "name"],
    ["Teilnehmer", "name"],
    ["FIDE-ID", "fideId"],
    ["FIDE-Nr.", "fideId"],
    ["Land", "federation"],
    ["Country", "federation"],
    ["K-Faktor", "kFactor"],
    ["First name", "name"],
    ["Last Name", "name"],
    ["Surname", "name"],
    ["Year of birth", "birthDate"],
    ["Date of Birth", "birthDate"],
    [" verein ", "club"],
  ])("%j → %s", (header, field) => {
    expect(guessPlayerField(header)).toBe(field);
  });

  it.each(["Verband", "ZPS", "Mannschaft", "Punkte", "Comment", "Rang"])("%j stays unmapped (the arbiter picks it)", (header) => {
    expect(guessPlayerField(header)).toBe("skip");
  });
});

describe("parseCsvPlayers — a German club list with separate last and first names", () => {
  const csv = "Nachname;Vorname;DWZ;ELO;Verein;Titel;Geschlecht;Geburtsjahr\nMüller;Hans;1720;1805;SK Muster;FM;M;1980\nSchmidt;Anna;1550;;SV Beispiel;;W;2008\n";
  const mapping = Object.fromEntries(previewCsv(csv).headers.map((h) => [h, guessPlayerField(h)]));

  it("joins Nachname + Vorname as 'Last, First'", () => {
    expect(parseCsvPlayers(csv, mapping).map((p) => p.name)).toEqual(["Müller, Hans", "Schmidt, Anna"]);
  });

  it("puts DWZ on the national and ELO on the international rating", () => {
    const [hans, anna] = parseCsvPlayers(csv, mapping);
    expect([hans.ratingNational, hans.ratingInternational]).toEqual([1720, 1805]);
    expect([anna.ratingNational, anna.ratingInternational]).toEqual([1550, 0]);
  });

  it("fills club, title, sex and birth year", () => {
    const [hans] = parseCsvPlayers(csv, mapping);
    expect(hans).toMatchObject({ club: "SK Muster", title: "FM", sex: "M", birthDate: "1980" });
  });

  it("first name before last name in the file: still 'Last, First'", () => {
    const flipped = "Vorname;Nachname\nHans;Müller\n";
    const m = { Vorname: guessPlayerField("Vorname"), Nachname: guessPlayerField("Nachname") };
    expect(parseCsvPlayers(flipped, m)[0].name).toBe("Müller, Hans");
  });

  it("an empty first name leaves the last name alone (no trailing comma)", () => {
    const m = { Nachname: "name", Vorname: "name" } as const;
    expect(parseCsvPlayers("Nachname;Vorname\nMüller;\n", m)[0].name).toBe("Müller");
  });

  it("a single name column is taken as it is", () => {
    expect(parseCsvPlayers("Spieler;DWZ\nMüller, Hans;1700\n", { Spieler: "name", DWZ: "ratingNational" })[0].name).toBe("Müller, Hans");
  });

  it("a row with only a first name is still imported (the name is not empty)", () => {
    const m = { Nachname: "name", Vorname: "name" } as const;
    expect(parseCsvPlayers("Nachname;Vorname\n;Hans\n", m)[0].name).toBe("Hans");
  });
});

import { describe, test, expect } from "vitest";
import {
  parseQuotedCsvLine,
  parseSpieler,
  parseVereine,
} from "../dwz-parser";

describe("parseQuotedCsvLine", () => {
  test("parses simple CSV line", () => {
    expect(parseQuotedCsvLine("a,b,c")).toEqual(["a", "b", "c"]);
  });

  test("parses quoted field with comma inside", () => {
    expect(parseQuotedCsvLine('10029745,10614,1081,P,"Carlsen,Magnus",M')).toEqual([
      "10029745", "10614", "1081", "P", "Carlsen,Magnus", "M",
    ]);
  });

  test("handles escaped quotes inside quoted field", () => {
    expect(parseQuotedCsvLine('"He said ""hello""",b')).toEqual([
      'He said "hello"', "b",
    ]);
  });

  test("handles empty fields", () => {
    expect(parseQuotedCsvLine("a,,c,")).toEqual(["a", "", "c", ""]);
  });

  test("handles single field", () => {
    expect(parseQuotedCsvLine("abc")).toEqual(["abc"]);
  });

  test("handles quoted field with no content", () => {
    expect(parseQuotedCsvLine('"",b')).toEqual(["", "b"]);
  });

  test("handles empty line", () => {
    expect(parseQuotedCsvLine("")).toEqual([""]);
  });

  test("handles line with only commas", () => {
    expect(parseQuotedCsvLine(",,")).toEqual(["", "", ""]);
  });

  test("preserves whitespace inside quotes", () => {
    expect(parseQuotedCsvLine('" hello , world "')).toEqual([" hello , world "]);
  });

  test("handles multiple quoted fields", () => {
    expect(parseQuotedCsvLine('"a,b","c,d"')).toEqual(["a,b", "c,d"]);
  });

  test("handles mixed quoted and unquoted fields", () => {
    expect(parseQuotedCsvLine('plain,"quoted,field",another')).toEqual([
      "plain", "quoted,field", "another",
    ]);
  });
});

describe("parseVereine", () => {
  test("parses club data from CSV", () => {
    const content = [
      "ZPS,LV,Verband,Vereinname",
      '10614,1,106,"SK Turm Emsdetten"',
      '10102,1,101,"Hamburger SK von 1830 eV"',
    ].join("\n");

    const map = parseVereine(content);
    expect(map.size).toBe(2);
    expect(map.get("10614")).toBe("SK Turm Emsdetten");
    expect(map.get("10102")).toBe("Hamburger SK von 1830 eV");
  });

  test("skips empty lines", () => {
    const content = [
      "ZPS,LV,Verband,Vereinname",
      "",
      '10614,1,106,"SK Turm Emsdetten"',
      "",
    ].join("\n");

    const map = parseVereine(content);
    expect(map.size).toBe(1);
  });

  test("handles unquoted club names", () => {
    const content = [
      "ZPS,LV,Verband,Vereinname",
      "10614,1,106,SK Turm",
    ].join("\n");

    const map = parseVereine(content);
    expect(map.get("10614")).toBe("SK Turm");
  });

  test("handles club names with commas (quoted)", () => {
    const content = [
      "ZPS,LV,Verband,Vereinname",
      '10614,1,106,"SK Turm, Abt. Schach"',
    ].join("\n");

    const map = parseVereine(content);
    expect(map.get("10614")).toBe("SK Turm, Abt. Schach");
  });

  test("skips rows with missing ZPS", () => {
    const content = [
      "ZPS,LV,Verband,Vereinname",
      ',1,106,"Some Club"',
    ].join("\n");

    const map = parseVereine(content);
    expect(map.size).toBe(0);
  });

  test("handles header-only file", () => {
    const map = parseVereine("ZPS,LV,Verband,Vereinname");
    expect(map.size).toBe(0);
  });

  test("handles rows with fewer than 4 columns", () => {
    const content = [
      "ZPS,LV,Verband,Vereinname",
      "10614,1,106",
    ].join("\n");

    const map = parseVereine(content);
    expect(map.size).toBe(0);
  });
});

describe("parseSpieler", () => {
  const header =
    "ID,VKZ,Mgl-Nr,Status,Spielername,Geschlecht,Spielberechtigung,Geburtsjahr,Letzte-Auswertung,DWZ,Index,FIDE-Elo,FIDE-Titel,FIDE-ID,FIDE-Land";

  const clubMap = new Map([
    ["10614", "SK Turm Emsdetten"],
    ["10102", "Hamburger SK"],
  ]);

  test("parses a complete player row", () => {
    const content = [
      header,
      '10029745,10614,1081,P,"Carlsen,Magnus",M,E,1990,202517,2841,105,2840,GM,1503014,NOR',
    ].join("\n");

    const result = parseSpieler(content, clubMap);
    expect(result.entries).toHaveLength(1);

    const entry = result.entries[0];
    expect(entry.name).toBe("Carlsen,Magnus");
    expect(entry.rating).toBe(2841);
    expect(entry.dwzIndex).toBe(105);
    expect(entry.pkz).toBe("10029745");
    expect(entry.nationalId).toBe("10614-1081");
    expect(entry.club).toBe("SK Turm Emsdetten");
    expect(entry.fideId).toBe("1503014");
    expect(entry.title).toBe("GM");
    expect(entry.federation).toBe("NOR");
    expect(entry.sex).toBe("M");
    expect(entry.birthDate).toBe("1990");
    expect(result.validityPeriod).toBe("202517");
  });

  test("maps gender correctly (M, W, D)", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
      '2,10614,2,A,"Doe,Jane",W,D,1990,202517,1500,10,0,,,',
      '3,10614,3,A,"Doe,Alex",D,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].sex).toBe("M");
    expect(result.entries[1].sex).toBe("F");
    expect(result.entries[2].sex).toBe("D");
  });

  test("handles missing DWZ (empty field)", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,,0,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].rating).toBe(0);
  });

  test("handles missing FIDE ID (0 or empty)", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,0,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].fideId).toBeNull();
    expect(result.entries[0].federation).toBeNull();
  });

  test("derives validityPeriod from max Letzte-Auswertung", () => {
    const content = [
      header,
      '1,10614,1,A,"A,B",M,D,1990,202515,1500,10,0,,,',
      '2,10614,2,A,"C,D",M,D,1990,202517,1500,10,0,,,',
      '3,10614,3,A,"E,F",M,D,1990,202516,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.validityPeriod).toBe("202517");
  });

  test("reads the active/passive membership flag from the Status column", () => {
    // Column 3 ("Status") carries A = active playing club, P = passive. The
    // empty Spielberechtigung column (6) is a red herring — A/P lives here.
    const content = [
      header,
      '1,10614,1,A,"Active,Anna",W,,1990,202517,1500,10,0,,,',
      '2,10102,2,P,"Passive,Paul",M,,1990,202517,1500,10,0,,,',
      '3,99999,3,,"Unknown,Uwe",M,,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, clubMap);
    expect(result.entries[0].membershipActive).toBe(true);
    expect(result.entries[1].membershipActive).toBe(false);
    // Empty Status → unknown, not forced to active or passive.
    expect(result.entries[2].membershipActive).toBeNull();
  });

  test("resolves club name from clubMap", () => {
    const content = [
      header,
      '1,10102,5,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
      '2,99999,1,A,"Doe,Jane",M,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, clubMap);
    expect(result.entries[0].club).toBe("Hamburger SK");
    expect(result.entries[1].club).toBeNull();
  });

  test("skips rows without a name", () => {
    const content = [
      header,
      "1,10614,1,A,,M,D,1990,202517,1500,10,0,,,",
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries).toHaveLength(0);
  });

  test("handles multiple players", () => {
    const content = [
      header,
      '10029745,10614,1081,P,"Carlsen,Magnus",M,E,1990,202517,2841,105,2840,GM,1503014,NOR',
      '10571147,10102,1185,A,"Abdusattorov,Nodirbek",M,A,2004,202609,2821,22,2771,GM,14204118,UZB',
    ].join("\n");

    const result = parseSpieler(content, clubMap);
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0].name).toBe("Carlsen,Magnus");
    expect(result.entries[1].name).toBe("Abdusattorov,Nodirbek");
  });

  test("handles Windows-style line endings", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\r\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries).toHaveLength(1);
  });

  test("returns null validityPeriod when all Letzte-Auswertung are empty", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.validityPeriod).toBeNull();
  });

  test("throws on file with only header", () => {
    expect(() => parseSpieler(header, new Map())).toThrow("at least a header row and one data row");
  });

  test("constructs nationalId from VKZ and Mgl-Nr", () => {
    const content = [
      header,
      '1,C0101,1014,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].nationalId).toBe("C0101-1014");
  });

  test("preserves DWZ index of 0 (valid for first-time rated players)", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1200,0,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].dwzIndex).toBe(0);
  });

  test("handles missing VKZ (no nationalId or club)", () => {
    const content = [
      header,
      '1,,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, clubMap);
    expect(result.entries[0].nationalId).toBeNull();
    expect(result.entries[0].club).toBeNull();
  });

  test("handles missing Mgl-Nr (no nationalId)", () => {
    const content = [
      header,
      '1,10614,,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, clubMap);
    expect(result.entries[0].nationalId).toBeNull();
    expect(result.entries[0].club).toBe("SK Turm Emsdetten");
  });

  test("handles name with umlauts", () => {
    const content = [
      header,
      '1,10614,1,A,"Müller,Günther",M,D,1985,202517,1800,20,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].name).toBe("Müller,Günther");
  });

  test("handles all FIDE title variants", () => {
    const titles = ["GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"];
    const lines = titles.map((t, i) =>
      `${i},10614,${i},A,"P${i},N${i}",M,D,1990,202517,1500,10,0,${t},1234${i},GER`
    );
    const content = [header, ...lines].join("\n");

    const result = parseSpieler(content, new Map());
    titles.forEach((t, i) => {
      expect(result.entries[i].title).toBe(t);
    });
  });

  test("skips rows with too few fields", () => {
    const content = [
      header,
      "1,10614,1,A",
      '2,10614,2,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].name).toBe("Doe,John");
  });

  test("handles player with no DWZ index field (trailing fields missing)", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1500',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].rating).toBe(1500);
    expect(result.entries[0].dwzIndex).toBeNull();
  });

  test("handles lowercase gender in CSV", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",m,D,1990,202517,1500,10,0,,,',
      '2,10614,2,A,"Doe,Jane",w,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].sex).toBe("M");
    expect(result.entries[1].sex).toBe("F");
  });

  test("sets kFactor to null always", () => {
    const content = [
      header,
      '1,10614,1,A,"Doe,John",M,D,1990,202517,1500,10,0,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].kFactor).toBeNull();
  });

  test("handles empty content after header", () => {
    const content = [header, "", "  ", ""].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries).toHaveLength(0);
    expect(result.validityPeriod).toBeNull();
  });
});

describe("parseSpieler — split Vorname/Nachname columns (DSB v3 export)", () => {
  // The 2026-06 Wertungsportal export appends two authoritative name columns
  // on the right: 15 = Vorname (forename), 16 = Nachname (surname). When
  // present, the parser builds `name` as "Nachname,Vorname" from these instead
  // of trusting the comma boundary of the combined column 4.
  const header17 =
    'ID,ZPS,Mitgliedsnummer,Status,"Name,Vorname",Geschlecht,Spielberechtigung,' +
    "Geburtsjahr,Letzte Auswertung,DWZ,Index,FIDE-Elozahl,FIDE-Titel,FIDE-ID,FIDE-Land,Vorname,Nachname";

  test("builds name from the authoritative split columns (combined field ignored)", () => {
    // Combined column 4 is deliberately garbled; the split columns are clean.
    const content = [
      header17,
      '1,10614,1,A,"GARBLED,JUNK",M,,1990,202517,1500,10,,,,,Anna,Schmidt',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].name).toBe("Schmidt,Anna");
  });

  test("disambiguates a multi-comma combined field via the split columns", () => {
    // First-comma split of "Müller,Anna,Maria" would wrongly yield the forename
    // "Anna,Maria"; the authoritative columns resolve it.
    const content = [
      header17,
      '1,10614,1,A,"Müller,Anna,Maria",W,,1990,202517,1500,10,,,,,Anna Maria,Müller',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].name).toBe("Müller,Anna Maria");
  });

  test("falls back to the combined field when the split columns are empty", () => {
    const content = [
      header17,
      '1,10614,1,A,"Carlsen,Magnus",M,,1990,202517,2841,10,,,,,,',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].name).toBe("Carlsen,Magnus");
  });

  test("falls back to the combined field when only one split column is filled", () => {
    const content = [
      header17,
      '1,10614,1,A,"Carlsen,Magnus",M,,1990,202517,2841,10,,,,,Magnus,',
      '2,10614,2,A,"Polgar,Judit",W,,1976,202517,2700,10,,,,,,Polgar',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].name).toBe("Carlsen,Magnus");
    expect(result.entries[1].name).toBe("Polgar,Judit");
  });

  test("preserves umlauts coming from the split columns", () => {
    const content = [
      header17,
      '1,10614,1,A,"X,Y",M,,1985,202517,1800,20,,,,,Günther,Müller',
    ].join("\n");

    const result = parseSpieler(content, new Map());
    expect(result.entries[0].name).toBe("Müller,Günther");
  });

  test("leaves all other fields untouched when using the split columns", () => {
    const content = [
      header17,
      '99,C0101,1014,A,"Doe,John",M,,1990,202517,1500,10,0,GM,1503014,NOR,John,Doe',
    ].join("\n");

    const result = parseSpieler(content, new Map([["C0101", "Some Club"]]));
    const e = result.entries[0];
    expect(e.name).toBe("Doe,John");
    expect(e.nationalId).toBe("C0101-1014");
    expect(e.rating).toBe(1500);
    expect(e.fideId).toBe("1503014");
    expect(e.title).toBe("GM");
    expect(e.federation).toBe("NOR");
    expect(e.membershipActive).toBe(true);
  });
});

import { describe, it, expect } from "vitest";
import { CSV_BOM, escapeCsvField, toCsv } from "../csv";

describe("escapeCsvField", () => {
  it("passes plain strings through untouched", () => {
    expect(escapeCsvField("Mustermann")).toBe("Mustermann");
  });

  it("keeps umlauts and other non-ASCII unescaped", () => {
    expect(escapeCsvField("Müller-Lüdenscheidt")).toBe("Müller-Lüdenscheidt");
    expect(escapeCsvField("Šachový svaz")).toBe("Šachový svaz");
  });

  it("maps null and undefined to the empty string", () => {
    expect(escapeCsvField(null)).toBe("");
    expect(escapeCsvField(undefined)).toBe("");
  });

  it("stringifies numbers and booleans", () => {
    expect(escapeCsvField(2145)).toBe("2145");
    expect(escapeCsvField(0)).toBe("0");
    expect(escapeCsvField(true)).toBe("true");
    expect(escapeCsvField(false)).toBe("false");
  });

  it("quotes fields containing commas", () => {
    expect(escapeCsvField("Mustermann, Max")).toBe('"Mustermann, Max"');
  });

  it("quotes and doubles embedded double quotes", () => {
    expect(escapeCsvField('SK "Turm" e.V.')).toBe('"SK ""Turm"" e.V."');
  });

  it("quotes a field that is a single double quote", () => {
    expect(escapeCsvField('"')).toBe('""""');
  });

  it("quotes fields containing LF, CR, and CRLF", () => {
    expect(escapeCsvField("a\nb")).toBe('"a\nb"');
    expect(escapeCsvField("a\rb")).toBe('"a\rb"');
    expect(escapeCsvField("a\r\nb")).toBe('"a\r\nb"');
  });

  it("does not quote fields that merely contain semicolons or spaces", () => {
    expect(escapeCsvField("a;b c")).toBe("a;b c");
  });

  it("keeps the empty string unquoted", () => {
    expect(escapeCsvField("")).toBe("");
  });
});

describe("toCsv", () => {
  it("returns the empty string for no rows", () => {
    expect(toCsv([])).toBe("");
  });

  it("joins fields with commas and rows with CRLF, ending in CRLF", () => {
    expect(
      toCsv([
        ["rank", "name"],
        [1, "Mustermann"],
      ]),
    ).toBe("rank,name\r\n1,Mustermann\r\n");
  });

  it("escapes fields per RFC 4180 inside rows", () => {
    expect(toCsv([["Mustermann, Max", 'SK "Turm"', null]])).toBe(
      '"Mustermann, Max","SK ""Turm""",\r\n',
    );
  });

  it("keeps a multi-line field inside one logical row", () => {
    const csv = toCsv([
      ["note"],
      ["line1\nline2"],
    ]);
    expect(csv).toBe('note\r\n"line1\nline2"\r\n');
  });

  it("serializes a single empty row as a bare line break", () => {
    expect(toCsv([[]])).toBe("\r\n");
  });

  it("does not inject a BOM by itself", () => {
    expect(toCsv([["a"]]).startsWith(CSV_BOM)).toBe(false);
  });
});

describe("CSV_BOM", () => {
  it("is the UTF-8 byte-order mark", () => {
    expect(CSV_BOM).toBe("\u{FEFF}");
    expect(CSV_BOM.length).toBe(1);
  });
});

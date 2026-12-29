import { describe, it, expect } from "vitest";
import { parseQuotedCsvLine, detectDelimiter } from "../csv-line";

/**
 * Direct unit tests for the shared quote-aware CSV line splitter.
 * (csv-parser.test.ts covers it only indirectly through parseCsvPlayers.)
 */
describe("parseQuotedCsvLine — basic splitting", () => {
  it("splits a plain comma line", () => {
    expect(parseQuotedCsvLine("a,b,c")).toEqual(["a", "b", "c"]);
  });

  it("returns a single empty field for the empty string", () => {
    expect(parseQuotedCsvLine("")).toEqual([""]);
  });

  it("keeps empty fields (leading, middle, trailing delimiter)", () => {
    expect(parseQuotedCsvLine(",a")).toEqual(["", "a"]);
    expect(parseQuotedCsvLine("a,,b")).toEqual(["a", "", "b"]);
    expect(parseQuotedCsvLine("a,b,")).toEqual(["a", "b", ""]);
    expect(parseQuotedCsvLine(",")).toEqual(["", ""]);
  });

  it("supports semicolon and tab delimiters", () => {
    expect(parseQuotedCsvLine("a;b;c", ";")).toEqual(["a", "b", "c"]);
    expect(parseQuotedCsvLine("a\tb\tc", "\t")).toEqual(["a", "b", "c"]);
  });

  it("does not split on the default comma when a different delimiter is given", () => {
    expect(parseQuotedCsvLine("Doe, John;1900", ";")).toEqual(["Doe, John", "1900"]);
  });

  it("preserves surrounding whitespace (trimming is the caller's job)", () => {
    expect(parseQuotedCsvLine(" a , b ")).toEqual([" a ", " b "]);
  });
});

describe("parseQuotedCsvLine — quoting and escaping", () => {
  it("keeps a quoted field containing the delimiter intact and strips the quotes", () => {
    expect(parseQuotedCsvLine('"Doe, John",1900')).toEqual(["Doe, John", "1900"]);
  });

  it("unescapes RFC 4180 doubled quotes inside a quoted field", () => {
    expect(parseQuotedCsvLine('"O""Neill",1500')).toEqual(['O"Neill', "1500"]);
  });

  it("handles an escaped quote immediately before the closing quote", () => {
    expect(parseQuotedCsvLine('"a""",b')).toEqual(['a"', "b"]);
  });

  it("handles a field that is only an escaped quote", () => {
    expect(parseQuotedCsvLine('""""')).toEqual(['"']);
  });

  it("parses an empty quoted field as empty string", () => {
    expect(parseQuotedCsvLine('"",a')).toEqual(["", "a"]);
  });

  it("handles delimiter both inside and after quoted fields on the same line", () => {
    expect(parseQuotedCsvLine('"a,b",c,"d,e"')).toEqual(["a,b", "c", "d,e"]);
  });

  it("keeps escaped quotes and delimiters mixed inside one quoted field", () => {
    // "a""b"",c"  →  a"b",c   (both "" escapes resolved, comma kept)
    expect(parseQuotedCsvLine('"a""b"",c"')).toEqual(['a"b",c']);
  });

  it("concatenates text after a closing quote into the same field (lenient)", () => {
    expect(parseQuotedCsvLine('"a"x,b')).toEqual(["ax", "b"]);
    expect(parseQuotedCsvLine('"a" b,c')).toEqual(["a b", "c"]);
  });

  it("strips quotes appearing mid-field in unquoted context (lenient toggle)", () => {
    expect(parseQuotedCsvLine('Doe "John" X,123')).toEqual(["Doe John X", "123"]);
  });

  it("treats an unterminated quote as running to end of line", () => {
    expect(parseQuotedCsvLine('"Doe, John')).toEqual(["Doe, John"]);
    expect(parseQuotedCsvLine('a,"b,c')).toEqual(["a", "b,c"]);
  });

  it("does not treat the quote character as data when it opens a field after a delimiter", () => {
    expect(parseQuotedCsvLine('a,"b",c')).toEqual(["a", "b", "c"]);
  });
});

describe("detectDelimiter", () => {
  it("defaults to comma when no candidate delimiter occurs at all", () => {
    expect(detectDelimiter("single-column-header")).toBe(",");
    expect(detectDelimiter("")).toBe(",");
  });

  it("picks the most frequent delimiter", () => {
    expect(detectDelimiter("a,b;c;d;e")).toBe(";");
    expect(detectDelimiter("a\tb\tc,d")).toBe("\t");
  });

  it("breaks ties in candidate order comma > semicolon > tab (strict >)", () => {
    expect(detectDelimiter("a,b;c")).toBe(",");
    expect(detectDelimiter("a;b\tc")).toBe(";");
  });

  it("ignores delimiters inside quoted fields", () => {
    expect(detectDelimiter('"a,b,c";d')).toBe(";");
    expect(detectDelimiter('"a;b";c;d')).toBe(";");
  });

  it("ignores delimiters after an unterminated quote (falls back to comma)", () => {
    expect(detectDelimiter('"a,b,c')).toBe(",");
  });

  it("stays quote-aware across RFC 4180 escaped quotes", () => {
    // The "" inside the quoted field must not close the quote, so the
    // embedded commas stay invisible and the semicolon wins.
    expect(detectDelimiter('"a""b,c,d";e')).toBe(";");
  });

  it("counts delimiters between multiple quoted fields correctly", () => {
    expect(detectDelimiter('"Doe, John";"Smith, Jane";1900')).toBe(";");
  });
});

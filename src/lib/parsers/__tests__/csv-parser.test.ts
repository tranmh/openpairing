import { describe, test, expect } from "vitest";
import { detectDelimiter, previewCsv, parseCsvPlayers } from "../csv-parser";

describe("BUG A: CSV player import ignores quoted fields", () => {
  describe("parseCsvPlayers", () => {
    const mapping = {
      Name: "name",
      Rating: "ratingNational",
      Club: "club",
    } as const;

    test("quoted field containing the delimiter is kept as one column", () => {
      const content = 'Name,Rating,Club\n"Doe, John",1900,SC Bern';
      const players = parseCsvPlayers(content, mapping);
      expect(players).toHaveLength(1);
      expect(players[0].name).toBe("Doe, John");
      expect(players[0].ratingNational).toBe(1900);
      expect(players[0].club).toBe("SC Bern");
    });

    test("quoted field with escaped double-quote (RFC 4180 \"\")", () => {
      const content = 'Name,Rating,Club\n"O""Neill, Sean",1500,"SC ""Rook""s"';
      const players = parseCsvPlayers(content, mapping);
      expect(players).toHaveLength(1);
      expect(players[0].name).toBe('O"Neill, Sean');
      expect(players[0].ratingNational).toBe(1500);
      expect(players[0].club).toBe('SC "Rook"s');
    });

    test("unquoted rows are unaffected (control)", () => {
      const content = "Name,Rating,Club\nJohn Doe,1900,SC Bern";
      const players = parseCsvPlayers(content, mapping);
      expect(players).toHaveLength(1);
      expect(players[0].name).toBe("John Doe");
      expect(players[0].ratingNational).toBe(1900);
      expect(players[0].club).toBe("SC Bern");
    });

    test("semicolon-delimited row with a quoted comma-name still parses", () => {
      const content = 'Name;Rating;Club\n"Mueller, Hans";2100;SF Musterstadt';
      const players = parseCsvPlayers(content, mapping);
      expect(players).toHaveLength(1);
      expect(players[0].name).toBe("Mueller, Hans");
      expect(players[0].ratingNational).toBe(2100);
      expect(players[0].club).toBe("SF Musterstadt");
    });

    test("multiple quoted comma-names in successive rows", () => {
      const content =
        'Name,Rating,Club\n"Doe, John",1900,SC Bern\n"Smith, Jane",1800,SC Zurich';
      const players = parseCsvPlayers(content, mapping);
      expect(players).toHaveLength(2);
      expect(players[0].name).toBe("Doe, John");
      expect(players[1].name).toBe("Smith, Jane");
      expect(players[1].ratingNational).toBe(1800);
      expect(players[1].club).toBe("SC Zurich");
    });
  });

  describe("previewCsv", () => {
    test("quoted field containing the delimiter is kept as one column", () => {
      const content = 'Name,Rating,Club\n"Doe, John",1900,SC Bern';
      const { headers, preview } = previewCsv(content);
      expect(headers).toEqual(["Name", "Rating", "Club"]);
      expect(preview).toEqual([["Doe, John", "1900", "SC Bern"]]);
    });

    test("quoted field with escaped double-quote", () => {
      const content = 'Name,Rating,Club\n"O""Neill, Sean",1500,SC Bern';
      const { preview } = previewCsv(content);
      expect(preview).toEqual([['O"Neill, Sean', "1500", "SC Bern"]]);
    });

    test("unquoted rows are unaffected (control)", () => {
      const content = "Name,Rating,Club\nJohn Doe,1900,SC Bern";
      const { preview } = previewCsv(content);
      expect(preview).toEqual([["John Doe", "1900", "SC Bern"]]);
    });

    test("semicolon-delimited row with quoted comma-name previews correctly", () => {
      const content = 'Name;Rating;Club\n"Mueller, Hans";2100;SF Musterstadt';
      const { headers, preview } = previewCsv(content);
      expect(headers).toEqual(["Name", "Rating", "Club"]);
      expect(preview).toEqual([["Mueller, Hans", "2100", "SF Musterstadt"]]);
    });
  });

  describe("detectDelimiter (quote-aware)", () => {
    test("does not let commas inside a quoted field outvote a real semicolon delimiter", () => {
      const line = '"Mueller, Hans";2100;SF Musterstadt';
      expect(detectDelimiter(line)).toBe(";");
    });

    test("still detects comma when it is the real delimiter", () => {
      const line = '"Doe, John",1900,SC Bern';
      expect(detectDelimiter(line)).toBe(",");
    });

    test("still detects tab when it is the real delimiter", () => {
      const line = '"Doe, John"\t1900\tSC Bern';
      expect(detectDelimiter(line)).toBe("\t");
    });

    test("plain unquoted comma header still detected as comma", () => {
      expect(detectDelimiter("Name,Rating,Club")).toBe(",");
    });

    test("plain unquoted semicolon header still detected as semicolon", () => {
      expect(detectDelimiter("Name;Rating;Club")).toBe(";");
    });
  });
});

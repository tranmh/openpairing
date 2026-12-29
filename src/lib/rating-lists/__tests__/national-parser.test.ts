import { describe, test, expect } from "vitest";
import { parseNationalList, previewNationalFile } from "../national-parser";
import type { ColumnMapping } from "@/lib/validations/rating-list";

describe("BUG B: NATIONAL rating-list upload ignores quoted CSV fields", () => {
  describe("parseNationalList", () => {
    const mapping: ColumnMapping = {
      Name: "name",
      DWZ: "rating",
      Verein: "club",
    };

    test("quoted field containing the delimiter is kept as one column", () => {
      const content = 'Name,DWZ,Verein\n"Mueller, Hans",2100,SF Musterstadt';
      const { entries } = parseNationalList(content, mapping);
      expect(entries).toHaveLength(1);
      expect(entries[0].name).toBe("Mueller, Hans");
      expect(entries[0].rating).toBe(2100);
      expect(entries[0].club).toBe("SF Musterstadt");
    });

    test('quoted field with escaped double-quote (RFC 4180 "")', () => {
      const content = 'Name,DWZ,Verein\n"O""Neill, Sean",1500,"SC ""Rook""s"';
      const { entries } = parseNationalList(content, mapping);
      expect(entries).toHaveLength(1);
      expect(entries[0].name).toBe('O"Neill, Sean');
      expect(entries[0].rating).toBe(1500);
      expect(entries[0].club).toBe('SC "Rook"s');
    });

    test("unquoted rows are unaffected (control)", () => {
      const content = "Name,DWZ,Verein\nHans Mueller,2100,SF Musterstadt";
      const { entries } = parseNationalList(content, mapping);
      expect(entries).toHaveLength(1);
      expect(entries[0].name).toBe("Hans Mueller");
      expect(entries[0].rating).toBe(2100);
      expect(entries[0].club).toBe("SF Musterstadt");
    });

    test("semicolon-delimited row with a quoted comma-name still parses", () => {
      const content = 'Name;DWZ;Verein\n"Mueller, Hans";2100;SF Musterstadt';
      const { entries } = parseNationalList(content, mapping);
      expect(entries).toHaveLength(1);
      expect(entries[0].name).toBe("Mueller, Hans");
      expect(entries[0].rating).toBe(2100);
      expect(entries[0].club).toBe("SF Musterstadt");
    });

    test("multiple quoted comma-names in successive rows", () => {
      const content =
        'Name,DWZ,Verein\n"Mueller, Hans",2100,SF Musterstadt\n"Doe, Jane",1800,SC Zurich';
      const { entries } = parseNationalList(content, mapping);
      expect(entries).toHaveLength(2);
      expect(entries[0].name).toBe("Mueller, Hans");
      expect(entries[1].name).toBe("Doe, Jane");
      expect(entries[1].rating).toBe(1800);
      expect(entries[1].club).toBe("SC Zurich");
    });
  });

  describe("previewNationalFile", () => {
    test("quoted field containing the delimiter is kept as one column", () => {
      const content = 'Name,DWZ,Verein\n"Mueller, Hans",2100,SF Musterstadt';
      const { headers, preview } = previewNationalFile(content);
      expect(headers).toEqual(["Name", "DWZ", "Verein"]);
      expect(preview).toEqual([["Mueller, Hans", "2100", "SF Musterstadt"]]);
    });

    test("quoted field with escaped double-quote", () => {
      const content = 'Name,DWZ,Verein\n"O""Neill, Sean",1500,SF Musterstadt';
      const { preview } = previewNationalFile(content);
      expect(preview).toEqual([['O"Neill, Sean', "1500", "SF Musterstadt"]]);
    });

    test("unquoted rows are unaffected (control)", () => {
      const content = "Name,DWZ,Verein\nHans Mueller,2100,SF Musterstadt";
      const { preview } = previewNationalFile(content);
      expect(preview).toEqual([["Hans Mueller", "2100", "SF Musterstadt"]]);
    });

    test("semicolon-delimited row with quoted comma-name previews correctly", () => {
      const content = 'Name;DWZ;Verein\n"Mueller, Hans";2100;SF Musterstadt';
      const { headers, preview } = previewNationalFile(content);
      expect(headers).toEqual(["Name", "DWZ", "Verein"]);
      expect(preview).toEqual([["Mueller, Hans", "2100", "SF Musterstadt"]]);
    });
  });

  describe("delimiter auto-detection (quote-aware)", () => {
    test("does not let commas inside a quoted field outvote a real semicolon delimiter", () => {
      const content = '"Mueller, Hans";2100;SF Musterstadt';
      const { headers } = previewNationalFile(`Name;DWZ;Verein\n${content}`);
      expect(headers).toEqual(["Name", "DWZ", "Verein"]);
    });
  });
});

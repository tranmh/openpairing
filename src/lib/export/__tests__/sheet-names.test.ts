// src/lib/export/__tests__/sheet-names.test.ts
import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { SafeSheetWorkbook, legalSheetName } from "@/lib/export/sheet-names";

describe("legalSheetName", () => {
  it("returns a legal, free name unchanged (single exports stay byte-identical)", () => {
    for (const name of [
      "Standings R1",
      "Pairings Round 12",
      "1 - Alpha, Ada",
      "Name  with   inner spaces ",
      "x".repeat(31),
      "O'Brien",
    ]) {
      expect(legalSheetName(name, [])).toBe(name);
    }
  });

  it("cuts an over-long name at 31 characters, like ExcelJS does", () => {
    expect(legalSheetName("y".repeat(40), [])).toBe("y".repeat(31));
  });

  it("suffixes a duplicate with (2), (3), … case-insensitively", () => {
    expect(legalSheetName("Standings R1", ["Standings R1"])).toBe("Standings R1 (2)");
    expect(legalSheetName("standings r1", ["Standings R1", "STANDINGS R1 (2)"])).toBe(
      "standings r1 (3)",
    );
  });

  it("keeps the suffix inside the 31-character limit", () => {
    const long = "z".repeat(31);
    const name = legalSheetName(long, [long]);
    expect(name).toBe(`${"z".repeat(27)} (2)`);
    expect(name.length).toBe(31);
  });

  it("replaces the characters Excel forbids", () => {
    expect(legalSheetName("1 - O'Brien: Sean/Seán [GM]*?\\", [])).toBe(
      "1 - O'Brien  Sean Seán  GM", // trailing blanks trimmed after replacing
    );
  });

  it("drops a leading or trailing apostrophe, also one left on the 31-char cut", () => {
    expect(legalSheetName("'Quoted'", [])).toBe("Quoted");
    expect(legalSheetName(`2 - ${"A".repeat(26)}'s-Gravenhage`, [])).toBe(`2 - ${"A".repeat(26)}`);
  });

  it("treats History as taken (Excel reserves it, any case)", () => {
    expect(legalSheetName("History", [])).toBe("History (2)");
    expect(legalSheetName("history", [])).toBe("history (2)");
  });

  it("cuts on code-point boundaries: never leaves half a surrogate pair", () => {
    const emoji = "😀"; // two UTF-16 code units
    const cut = legalSheetName("x".repeat(30) + emoji, []);
    expect(cut).toBe("x".repeat(30));
    expect(cut.isWellFormed()).toBe(true);

    // The " (n)" suffix cut as well.
    const near = `${"x".repeat(26)}${emoji}yy`; // 30 code units, legal as is
    expect(legalSheetName(near, [])).toBe(near);
    const suffixed = legalSheetName(near, [near]);
    expect(suffixed).toBe(`${"x".repeat(26)} (2)`);
    expect(suffixed.isWellFormed()).toBe(true);
  });

  it("writes a lone surrogate the way the file will hold it (U+FFFD) before checking", () => {
    expect(legalSheetName("ok\uD800", [])).toBe("ok�");
    expect(legalSheetName("ok\uD800", ["ok�"])).toBe("ok� (2)");
  });

  it("normalises control characters as the written file will: tab/CR/LF become blanks, the rest go", () => {
    expect(legalSheetName("\u0001bad", [])).toBe("bad");
    expect(legalSheetName("\u0001bad", ["bad"])).toBe("bad (2)");
    expect(legalSheetName("del\u007f", [])).toBe("del");
    expect(legalSheetName("Tab\tname", [])).toBe("Tab name");
    expect(legalSheetName("Tab\tname", ["Tab name"])).toBe("Tab name (2)");
    expect(legalSheetName("line\r\nbreak", [])).toBe("line  break");
    expect(legalSheetName("\u0007\t", [])).toBe("Sheet");
  });

  it("falls back to Sheet for a name that is empty after cleaning", () => {
    expect(legalSheetName("[]:*?/\\", [])).toBe("Sheet");
    expect(legalSheetName("''", ["Sheet"])).toBe("Sheet (2)");
    expect(legalSheetName("", [])).toBe("Sheet");
  });
});

describe("SafeSheetWorkbook", () => {
  it("never throws on a duplicate or illegal name and keeps every sheet", () => {
    const wb = new SafeSheetWorkbook();
    for (const name of ["Standings R1", "Standings R1", "STANDINGS R1", "a/b", "History", "'x'"]) {
      wb.addWorksheet(name);
    }
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Standings R1",
      "Standings R1 (2)",
      "STANDINGS R1 (3)",
      "a b",
      "History (2)",
      "x",
    ]);
  });

  it("round trip: the written file holds exactly the checked names, unique and well-formed", async () => {
    const emoji = "😀";
    const raw = [
      "x".repeat(30) + emoji,
      "x".repeat(30),
      "\u0001bad",
      "bad",
      "Tab\tname",
      "Tab name",
      "line\nbreak",
      "line break",
      "del\u007f",
      "del",
      "ok\uD800",
      "ok�",
      `${"y".repeat(26)}${emoji}zz`,
      `${"y".repeat(26)}${emoji}zz`,
    ];
    const wb = new SafeSheetWorkbook();
    for (const name of raw) wb.addWorksheet(name);
    const inMemory = wb.worksheets.map((s) => s.name);

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await wb.xlsx.writeBuffer());
    const written = loaded.worksheets.map((s) => s.name);

    expect(written).toEqual(inMemory);
    expect(new Set(written.map((n) => n.toLowerCase())).size).toBe(raw.length);
    for (const name of written) {
      expect(name.isWellFormed(), JSON.stringify(name)).toBe(true);
      expect(name.length).toBeLessThanOrEqual(31);
      expect(name, JSON.stringify(name)).not.toMatch(/[\u0000-\u001f\u007f]/);
    }
  });

  it("passes options through", () => {
    const wb = new SafeSheetWorkbook();
    const sheet = wb.addWorksheet("Tab", { properties: { tabColor: { argb: "FF00FF00" } } });
    expect(sheet.properties.tabColor).toEqual({ argb: "FF00FF00" });
  });
});

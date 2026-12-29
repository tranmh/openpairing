import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBsb281, previewBsb281 } from "../bsb281";

const REAL_FILE = join(__dirname, "fixtures/real/portal64godwz/players.bsb");
const CRAFTED_DIR = join(__dirname, "fixtures/crafted");

describe("parseBsb281", () => {
  it("parses the real portal64godwz fixture (3 fixed-width rows)", () => {
    const content = readFileSync(REAL_FILE, "utf-8");
    const result = parseBsb281(content);

    expect(result.recordsSkipped).toBe(0);
    expect(result.entries).toHaveLength(3);

    expect(result.entries[0]).toEqual({
      name: "Player One",
      title: null,
      rating: 1500,
      fideId: null,
      nationalId: "12345678",
      birthDate: null,
      federation: "GER",
      sex: null,
      club: null,
      kFactor: null,
    });
    expect(result.entries[1].nationalId).toBe("87654321");
    expect(result.entries[1].rating).toBe(1600);
    expect(result.entries[1].federation).toBe("USA");
    expect(result.entries[2].name).toBe("Player Three");
    expect(result.entries[2].rating).toBe(1400);
  });

  it("splits the first whitespace-separated token as firstName, remainder as lastName (per Go's strings.Fields)", () => {
    const content = readFileSync(REAL_FILE, "utf-8");
    const result = parseBsb281(content);
    // "Player One" -> firstName "Player", lastName "One" in the Go model;
    // ParsedRatingEntry keeps the full display name instead (name splitting
    // for storage happens downstream in batch-insert, same as every other
    // ParsedRatingEntry producer).
    expect(result.entries[0].name).toBe("Player One");
  });

  it("skips lines shorter than 46 characters, counted not fatal", () => {
    const content = readFileSync(join(CRAFTED_DIR, "bsb281-short-lines.txt"), "utf-8");
    const result = parseBsb281(content);

    expect(result.recordsSkipped).toBe(1);
    expect(result.entries).toHaveLength(2);
    expect(result.entries.map((e) => e.nationalId)).toEqual(["12345678", "87654321"]);
  });

  it("skips a 46-char line whose name field is blank, counted not fatal", () => {
    const content = readFileSync(join(CRAFTED_DIR, "bsb281-empty-name.txt"), "utf-8");
    const result = parseBsb281(content);

    expect(result.recordsSkipped).toBe(1);
    expect(result.entries).toHaveLength(2);
    expect(result.entries.every((e) => e.name !== "")).toBe(true);
  });

  it("treats a rating of 0000 as no rating (Go: `rating > 0` gate), not an error", () => {
    const content = readFileSync(join(CRAFTED_DIR, "bsb281-zero-rating.txt"), "utf-8");
    const result = parseBsb281(content);

    expect(result.recordsSkipped).toBe(0);
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0].rating).toBe(0);
    expect(result.entries[0].nationalId).toBe("12345678");
  });

  it("recordsProcessed counts both created entries and skips", () => {
    const content = readFileSync(join(CRAFTED_DIR, "bsb281-short-lines.txt"), "utf-8");
    const result = parseBsb281(content);
    expect(result.recordsProcessed).toBe(result.entries.length + result.recordsSkipped);
    expect(result.recordsProcessed).toBe(3);
  });

  it("handles empty input without throwing", () => {
    const result = parseBsb281("");
    expect(result.entries).toHaveLength(0);
    expect(result.recordsSkipped).toBe(0);
  });

  it("a single trailing newline does not create a phantom skipped line", () => {
    const content = readFileSync(REAL_FILE, "utf-8");
    const withTrailingNewline = content + "\n";
    const result = parseBsb281(withTrailingNewline);
    expect(result.recordsSkipped).toBe(0);
    expect(result.entries).toHaveLength(3);
  });
});

describe("previewBsb281", () => {
  it("matches the legacy previewBSB281 contract on the real fixture (TotalRecords=3, headers)", () => {
    const content = readFileSync(REAL_FILE, "utf-8");
    const preview = previewBsb281(content);

    expect(preview.totalRecords).toBe(3);
    expect(preview.headers).toEqual(["membership_num", "name", "rating"]);
    expect(preview.metadata.format).toBe("BSB281");
    expect(preview.errors).toEqual([]);
  });

  it("totalRecords counts every physical line even when short lines are present", () => {
    const content = readFileSync(join(CRAFTED_DIR, "bsb281-short-lines.txt"), "utf-8");
    const preview = previewBsb281(content);
    expect(preview.totalRecords).toBe(3);
  });
});

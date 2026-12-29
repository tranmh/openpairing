import type { ColumnMapping } from "@/lib/validations/rating-list";
import type { ParsedRatingEntry } from "./fide-parser";
import { parseQuotedCsvLine, detectDelimiter, parseRatingCell } from "@/lib/parsers/csv-line";

export interface NationalParseResult {
  entries: ParsedRatingEntry[];
  headers: string[];
}

export function parseNationalList(
  content: string,
  mapping: ColumnMapping
): NationalParseResult {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) {
    throw new Error("File must have at least a header row and one data row");
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseQuotedCsvLine(lines[0], delimiter).map((h) => h.trim());

  const entries: ParsedRatingEntry[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseQuotedCsvLine(lines[i], delimiter).map((v) => v.trim());
    if (values.length === 0 || (values.length === 1 && values[0] === "")) continue;

    const entry: ParsedRatingEntry = {
      name: "",
      title: null,
      rating: 0,
      fideId: null,
      nationalId: null,
      birthDate: null,
      federation: null,
      sex: null,
      club: null,
      kFactor: null,
    };

    for (const [fileColumn, field] of Object.entries(mapping)) {
      if (field === "skip") continue;
      const colIndex = headers.indexOf(fileColumn);
      if (colIndex === -1 || colIndex >= values.length) continue;

      const value = values[colIndex].trim();
      if (!value) continue;

      switch (field) {
        case "name":
          entry.name = value;
          break;
        case "rating":
          entry.rating = parseRatingCell(value);
          break;
        case "nationalId":
          entry.nationalId = value;
          break;
        case "fideId":
          entry.fideId = value;
          break;
        case "title":
          entry.title = value;
          break;
        case "federation":
          entry.federation = value;
          break;
        case "club":
          entry.club = value;
          break;
        case "birthDate":
          entry.birthDate = value;
          break;
        case "sex":
          entry.sex = value;
          break;
        case "kFactor":
          entry.kFactor = parseInt(value, 10) || null;
          break;
      }
    }

    if (!entry.name) continue;
    entries.push(entry);
  }

  return { entries, headers };
}

export function previewNationalFile(content: string): {
  headers: string[];
  preview: string[][];
} {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) {
    throw new Error("File is empty");
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = parseQuotedCsvLine(lines[0], delimiter).map((h) => h.trim());

  const preview: string[][] = [];
  for (let i = 1; i < Math.min(lines.length, 4); i++) {
    preview.push(parseQuotedCsvLine(lines[i], delimiter).map((v) => v.trim()));
  }

  return { headers, preview };
}

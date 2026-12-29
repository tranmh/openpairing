// src/lib/export/sheet-names.ts
//
// Safety net for worksheet names in the Excel export route
// (docs/plans/maintainability-refactoring.md, Issue 3 follow-up 1).
//
// ExcelJS throws on a duplicate name (case-insensitive), an empty name, any of
// `\ / ? * [ ] :`, a leading or trailing apostrophe and "History", and cuts a
// name over 31 characters (which can then collide). On write it drops control
// characters, XML reads tab/CR/LF back as blanks and UTF-8 turns a lone
// surrogate into U+FFFD, so two names can also collide only in the file. A
// throw inside a builder is the route's 500. The builders name their sheets
// themselves (fixed English
// names, player and stage names, translated titles), so the route hands them a
// `SafeSheetWorkbook`, which makes every name legal and unique as it is added.
import ExcelJS from "exceljs";

const MAX_LENGTH = 31;
const ILLEGAL = /[\\/?*[\]:]/;
const ILLEGAL_ALL = /[\\/?*[\]:]/g;
/** Excel reserves this name in any case; ExcelJS only rejects "History". */
const RESERVED = "history";
const FALLBACK = "Sheet";

/**
 * What the written file turns into something else: ExcelJS drops C0 controls
 * other than tab/LF/CR and DEL on write, and XML attribute normalisation reads
 * tab/LF/CR back as blanks.
 */
const DROPPED_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const BLANKED_CONTROLS = /[\t\n\r]/g;

const stripApostrophes = (name: string) => name.replace(/^'+|'+$/g, "");

/**
 * The first `max` UTF-16 code units (Excel's and ExcelJS's unit), without
 * leaving the high half of a surrogate pair at the end.
 */
function cutCodeUnits(name: string, max: number): string {
  const head = name.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/**
 * The name as the written file will hold it: a lone surrogate becomes U+FFFD
 * (UTF-8 encoding), controls are dropped or blanked. Uniqueness is checked on
 * this form, so two names never collide only after writing.
 */
function asWritten(raw: string): string {
  return raw
    .toWellFormed()
    .replace(DROPPED_CONTROLS, "")
    .replace(BLANKED_CONTROLS, " ");
}

/** Legal (not yet unique) name. A legal name of ≤31 chars comes back unchanged. */
function cleanSheetName(raw: string): string {
  let name = asWritten(raw);
  if (ILLEGAL.test(name)) name = name.replace(ILLEGAL_ALL, " ").trim();
  // Cut like ExcelJS does (but on a code-point boundary), then drop an
  // apostrophe the cut may have exposed.
  name = stripApostrophes(cutCodeUnits(stripApostrophes(name), MAX_LENGTH));
  return name.trim().length > 0 ? name : FALLBACK;
}

/**
 * A worksheet name that Excel accepts and that is not in `taken`
 * (case-insensitive). A legal, free name is returned unchanged, so a workbook
 * whose names were already fine stays byte-identical. A duplicate gets
 * " (2)", " (3)", … within the 31-character limit.
 */
export function legalSheetName(raw: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((name) => asWritten(name).toLowerCase()));
  used.add(RESERVED);
  const base = cleanSheetName(raw);
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    const head = stripApostrophes(cutCodeUnits(base, MAX_LENGTH - suffix.length));
    name = (head.trim().length > 0 ? head : FALLBACK) + suffix;
  }
  return name;
}

/**
 * A workbook whose `addWorksheet` never throws over a name: every name goes
 * through `legalSheetName` against the sheets already in the workbook.
 */
export class SafeSheetWorkbook extends ExcelJS.Workbook {
  override addWorksheet(
    name?: string,
    options?: Partial<ExcelJS.AddWorksheetOptions>,
  ): ExcelJS.Worksheet {
    const safeName =
      name === undefined
        ? undefined
        : legalSheetName(name, this.worksheets.map((sheet) => sheet.name));
    return super.addWorksheet(safeName, options);
  }
}

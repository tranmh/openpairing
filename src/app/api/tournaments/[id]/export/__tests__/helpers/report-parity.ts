// src/app/api/tournaments/[id]/export/__tests__/helpers/report-parity.ts
//
// Readers for the HTML ↔ Excel report parity test (`excel-html-parity.test.tsx`):
// a minimal parser for the static markup `prerender` produces, and a workbook
// reader that turns every sheet into rows of display strings. Nothing here
// knows about report types; the projections live in the test.

import ExcelJS from "exceljs";

// ─── HTML ───────────────────────────────────────────────────────────────────

export interface HNode {
  tag: string;
  attrs: Record<string, string>;
  children: (HNode | string)[];
}

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr",
]);

function decode(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Parse React static markup into a tree. Comments are dropped. */
export function parseHtml(html: string): HNode {
  const root: HNode = { tag: "#root", attrs: {}, children: [] };
  const stack: HNode[] = [root];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      // Close the nearest open element with this tag.
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === m[1].toLowerCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs: Record<string, string> = {};
      for (const a of (m[3] ?? "").matchAll(/([^\s=>/]+)(?:="([^"]*)")?/g)) {
        attrs[a[1]] = decode(a[2] ?? "");
      }
      const node: HNode = { tag, attrs, children: [] };
      top.children.push(node);
      if (!m[4] && !VOID.has(tag)) stack.push(node);
      continue;
    }
    if (m[5]) top.children.push(decode(m[5]));
  }
  return root;
}

/** Text content, whitespace collapsed and trimmed. */
export function textOf(node: HNode | string): string {
  const raw = (function collect(n: HNode | string): string {
    if (typeof n === "string") return n;
    return n.children.map(collect).join("");
  })(node);
  return raw.replace(/\s+/g, " ").trim();
}

/** Every descendant (depth first, document order) matching `pred`. */
export function findAll(node: HNode, pred: (n: HNode) => boolean): HNode[] {
  const out: HNode[] = [];
  const walk = (n: HNode) => {
    for (const c of n.children) {
      if (typeof c === "string") continue;
      if (pred(c)) out.push(c);
      walk(c);
    }
  };
  walk(node);
  return out;
}

export const byTag = (tag: string) => (n: HNode) => n.tag === tag;

/** Element children only. */
export function elements(node: HNode): HNode[] {
  return node.children.filter((c): c is HNode => typeof c !== "string");
}

/** A table as rows of cell texts (`th` and `td`), header rows included. */
export function tableRows(table: HNode): string[][] {
  return findAll(table, byTag("tr")).map((tr) =>
    elements(tr)
      .filter((c) => c.tag === "td" || c.tag === "th")
      .map((c) => textOf(c)),
  );
}

/**
 * The report part of a rendered reports page: the tree without the stubbed page
 * chrome (`data-stub` elements: TournamentHero, ReportToolbar).
 */
export function reportRegion(html: string): HNode {
  const root = parseHtml(html);
  const strip = (n: HNode): HNode => ({
    ...n,
    children: n.children
      .filter((c) => typeof c === "string" || !("data-stub" in c.attrs))
      .map((c) => (typeof c === "string" ? c : strip(c))),
  });
  return strip(root);
}

// ─── Excel ──────────────────────────────────────────────────────────────────

export interface SheetRows {
  name: string;
  /** rows[r][c], 0-based; every cell as its display string ("" when empty). */
  rows: string[][];
}

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "number") {
    const fmt = cell.numFmt;
    if (fmt === "0.00") return v.toFixed(2);
    if (fmt === "0.0") return v.toFixed(1);
    return String(v);
  }
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    if ("result" in v) return String(v.result ?? "");
  }
  return String(v);
}

export async function readWorkbook(buffer: ArrayBuffer): Promise<SheetRows[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb.worksheets.map((ws) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, r) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        // A merged range repeats its master's value in every cell: keep it once.
        cells[c - 1] = cell.isMerged && cell.master !== cell ? "" : cellText(cell);
      });
      rows[r - 1] = Array.from(cells, (c) => (c ?? "").trim());
    });
    return { name: ws.name, rows: Array.from(rows, (r) => r ?? []) };
  });
}

/** Trailing empty cells removed. */
export function trimRow(row: string[]): string[] {
  const out = [...row];
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/** The ancestors of `target` from the root down to its parent, or [] if absent. */
export function ancestorsOf(root: HNode, target: HNode): HNode[] {
  const path: HNode[] = [];
  const walk = (n: HNode): boolean => {
    for (const c of n.children) {
      if (typeof c === "string") continue;
      if (c === target) return true;
      path.push(c);
      if (walk(c)) return true;
      path.pop();
    }
    return false;
  };
  return walk(root) ? [root, ...path] : [];
}

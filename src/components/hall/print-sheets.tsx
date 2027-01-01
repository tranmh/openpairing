"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { paginate, type SheetPart } from "@/lib/hall/paginate";

export interface PrintColumn {
  label: string;
  /** Millimetres; without it the column shares the rest of the width. */
  width?: number;
  align?: "start" | "center" | "end";
  bold?: boolean;
  /** An empty box to write a result into. */
  box?: boolean;
}
export interface PrintTableData {
  title: string | null;
  columns: PrintColumn[];
  rows: string[][];
}
export type Paper = "portrait" | "landscape";

const SIZE: Record<Paper, { width: number; height: number }> = { portrait: { width: 210, height: 297 }, landscape: { width: 297, height: 210 } };
/** Millimetres: the paper's margin, the space of the page head and foot, between two tables. */
const MARGIN = 12;
const HEAD = 17;
const FOOT = 7;
const GAP = 6;

/** Rules of the printed sheets; they win over the app's `@media print` table styles. */
function css(paper: Paper): string {
  const { width, height } = SIZE[paper];
  return `
@page { size: A4 ${paper}; margin: 0; }
.hall-sheet { box-sizing: border-box; width: ${width}mm; height: ${height - 0.5}mm; padding: ${MARGIN}mm; display: flex; flex-direction: column; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; overflow: hidden; }
.hall-sheet .hall-head { height: ${HEAD}mm; flex: none; }
.hall-sheet .hall-head h1 { font-size: 16pt; font-weight: 700; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hall-sheet .hall-head p { font-size: 13pt; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hall-sheet .hall-body { flex: 1; min-height: 0; }
.hall-sheet .hall-foot { height: ${FOOT}mm; flex: none; display: flex; align-items: flex-end; justify-content: space-between; font-size: 9pt; }
.hall-sheet h2 { font-size: 13pt; font-weight: 700; line-height: 1.2; padding-bottom: 1.5mm; margin: 0; }
.hall-sheet table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: 12pt; line-height: 1.2; font-variant-numeric: tabular-nums; }
.hall-sheet table.hall-dense { font-size: 10.5pt; }
.hall-sheet table th, .hall-sheet table td { border: 0; border-bottom: 0.25mm solid #888; padding: 1.5mm 1.2mm; vertical-align: middle; overflow-wrap: anywhere; background: none !important; color: #000; }
.hall-sheet table th { font-size: 9pt; font-weight: 700; border-bottom: 0.5mm solid #000; vertical-align: bottom; hyphens: auto; }
.hall-sheet .hall-box { display: block; height: 6mm; border: 0.35mm solid #000; }
@media screen {
  .hall-sheet { margin: 0 auto 6mm; box-shadow: 0 1px 6px rgb(0 0 0 / 0.3); }
  .hall-measure { position: absolute; inset-inline-start: -9999px; top: 0; visibility: hidden; }
}
@media print {
  .hall-measure { display: none; }
  .hall-sheet { break-after: page; }
  .hall-sheet:last-child { break-after: auto; }
}`;
}

function Table({ table, from, to, dense }: { table: PrintTableData; from: number; to: number; dense: boolean }) {
  return (
    <div data-hall-table>
      {table.title && <h2>{table.title}</h2>}
      <table className={dense ? "hall-dense" : undefined}>
        <colgroup>
          {table.columns.map((c, i) => (
            <col key={i} style={c.width ? { width: `${c.width}mm` } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={i} scope="col" style={{ textAlign: c.align ?? "start" }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.slice(from, to).map((row, r) => (
            <tr key={from + r}>
              {table.columns.map((c, i) => (
                <td key={i} style={{ textAlign: c.align ?? "start", fontWeight: c.bold ? 700 : undefined }}>
                  {c.box && !row[i] ? <span className="hall-box" /> : row[i]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Tables on A4 sheets: every sheet with the page head and foot, the table
 * head repeated and no row cut. The rows are measured once at the paper's
 * width, off screen, and dealt out to the sheets (`paginate`), so the
 * preview is what is printed.
 */
export function PrintSheets({
  title,
  subtitle,
  printedAt,
  pageLabel,
  tables,
  paper,
  dense = false,
}: {
  title: string;
  subtitle: string;
  printedAt: string;
  pageLabel: (page: number, total: number) => string;
  tables: PrintTableData[];
  paper: Paper;
  dense?: boolean;
}) {
  const measure = useRef<HTMLDivElement>(null);
  const [sheets, setSheets] = useState<SheetPart[][] | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    void document.fonts?.ready.then(() => setFontsReady(true));
  }, []);
  useLayoutEffect(() => {
    const body = measure.current?.querySelector(".hall-body");
    if (!body) return;
    const height = (el: Element | null | undefined) => el?.getBoundingClientRect().height ?? 0;
    const measured = Array.from(body.querySelectorAll("[data-hall-table]"), (el) => ({
      titleHeight: height(el.querySelector("h2")),
      headHeight: height(el.querySelector("thead")),
      rowHeights: Array.from(el.querySelectorAll("tbody tr"), height),
    }));
    const mm = height(measure.current?.querySelector("[data-hall-mm]")) / 100;
    // Half a millimetre of slack for the rounding of a printer's dots.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the sheets depend on the measured rows
    setSheets(paginate(measured, height(body) - 0.5 * mm, GAP * mm));
  }, [tables, paper, dense, fontsReady]);

  return (
    <>
      <style>{css(paper)}</style>
      <div ref={measure} className="hall-measure" aria-hidden="true">
        <div data-hall-mm style={{ height: "100mm", width: 1, position: "absolute" }} />
        <div className="hall-sheet">
          <div className="hall-head" />
          <div className="hall-body">
            {tables.map((table, i) => (
              <Table key={i} table={table} from={0} to={table.rows.length} dense={dense} />
            ))}
          </div>
          <div className="hall-foot" />
        </div>
      </div>
      <div data-testid="print-sheets" data-ready={sheets ? "true" : undefined}>
        {(sheets ?? []).map((parts, page) => (
          <section key={page} className="hall-sheet">
            <header className="hall-head">
              <h1>{title}</h1>
              <p>{subtitle}</p>
            </header>
            <div className="hall-body">
              {parts.map((part, i) =>
                // The rows can be one render ahead of their measurement.
                tables[part.table] ? (
                  <div key={i} style={i > 0 ? { marginTop: `${GAP}mm` } : undefined}>
                    <Table table={tables[part.table]} from={part.from} to={part.to} dense={dense} />
                  </div>
                ) : null,
              )}
            </div>
            <footer className="hall-foot">
              <span suppressHydrationWarning>{printedAt}</span>
              <span>{pageLabel(page + 1, sheets!.length)}</span>
            </footer>
          </section>
        ))}
      </div>
    </>
  );
}
